import argparse
import collections
import json
import posixpath
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path


VARIANT_FIELDS = {
    'Article', 'CatalogSKU', 'Name', 'Model', 'Nominal', 'Curve', 'Polus',
    'Leakage', 'Type', 'OutputVoltage', 'OutputCurrent', 'Length',
}
GROUP_NAMES = {
    7726: 'Рама S9 с DIN-рейками',
    11130: 'Блок шин 3L+PEN 4×7',
    10998: 'Блок шин 3L+4PEN 4×15',
    11394: 'Клеммный блок в сборе',
}
WIRE_MASTERS = {'48', '167'}


def shape_data(shape):
    if shape is None:
        return {}
    return {
        row.get('N'): value.get('V', '')
        for row in shape.findall('./{*}Section[@N="Property"]/{*}Row')
        if row.get('Del') != '1' and row.get('N') in VARIANT_FIELDS
        if (value := row.find('./{*}Cell[@N="Value"]')) is not None
    }


def connection_rows(shape):
    return shape.findall('./{*}Section[@N="Connection"]/{*}Row') if shape is not None else []


def port_labels(shape):
    if shape is None:
        return {}
    return {
        row.get('N'): value.get('V', '')
        for row in shape.findall('./{*}Section[@N="Property"]/{*}Row')
        if (row.get('N') or '').startswith('TVC')
        if (value := row.find('./{*}Cell[@N="Value"]')) is not None
    }


def read_plan(source):
    with zipfile.ZipFile(source) as archive:
        def xml(path):
            return ET.fromstring(archive.read(path))

        def relations(path):
            folder, name = posixpath.split(path)
            rels = xml(f'{folder}/_rels/{name}.rels')
            return {
                rel.get('Id'): posixpath.normpath(posixpath.join(folder, rel.get('Target')))
                for rel in rels if rel.get('TargetMode') != 'External'
            }

        masters_file = 'visio/masters/masters.xml'
        master_rels = relations(masters_file)
        masters = {}
        for master in xml(masters_file):
            rel = master.find('./{*}Rel')
            entry = master_rels[next(iter(rel.attrib.values()))]
            masters[master.get('ID')] = (
                master.get('Name'),
                xml(entry).find('./{*}Shapes/{*}Shape'),
            )

        pages_file = 'visio/pages/pages.xml'
        page_rels = relations(pages_file)
        plan = []
        statistics = []
        for page_index, page in enumerate(xml(pages_file), 1):
            rel = page.find('./{*}Rel')
            contents = xml(page_rels[next(iter(rel.attrib.values()))])
            roots = contents.findall('./{*}Shapes/{*}Shape')
            shapes = contents.findall('.//{*}Shape')
            root_ids = {shape.get('ID') for shape in roots}
            wires = {shape.get('ID') for shape in shapes if shape.get('Master') in WIRE_MASTERS}
            by_id = {shape.get('ID'): shape for shape in shapes}
            wired = collections.defaultdict(set)
            for connection in contents.findall('./{*}Connects/{*}Connect'):
                target = by_id.get(connection.get('ToSheet'))
                if target is not None and connection.get('FromSheet') in wires:
                    wired[target.get('Master') or target.get('ID')].add(connection.get('ToCell'))
            groups = collections.defaultdict(list)
            guide_count = 0
            for shape in shapes:
                shape_id = int(shape.get('ID'))
                master_id = shape.get('Master')
                if shape.get('ID') not in root_ids and (not master_id or shape.get('MasterShape')):
                    continue
                if shape.get('Type') == 'Guide':
                    guide_count += 1
                    continue
                master_name, master_shape = masters.get(master_id, (None, None))
                data = shape_data(master_shape) | shape_data(shape)
                if master_id in WIRE_MASTERS:
                    data = {field: value for field, value in data.items() if field != 'Length'}
                names = port_labels(master_shape) | port_labels(shape)
                rows = {}
                for rows_source in (master_shape, shape):
                    for index, row in enumerate(connection_rows(rows_source)):
                        row_index = int(row.get('IX', index))
                        name = row.get('N')
                        if row.get('Del') != '1' and (name or row_index not in rows):
                            rows[row_index] = name
                key = (master_id or f'shape-{shape_id}', tuple(sorted(data.items())))
                groups[key].append({
                    'page': page_index,
                    'id': shape_id,
                    'master': int(master_id) if master_id else None,
                    'name': GROUP_NAMES.get(shape_id) or master_name or shape.get('Name') or f'Фигура {shape_id}',
                    'data': data,
                    'ports': [
                        {'index': index, 'key': name or f'X{index + 1}', 'label': names.get(name, '')}
                        for index, name in sorted(rows.items())
                        if (name or '').startswith('TVC')
                        or f'Connections.X{index + 1}' in wired[master_id or str(shape_id)]
                        or (name and f'Connections.{name}.X' in wired[master_id or str(shape_id)])
                        or (master_id == '43' and index in (2, 3))
                    ],
                })
            for occurrences in groups.values():
                plan.append({**occurrences[0], 'occurrences': [shape['id'] for shape in occurrences]})
            page_inch = {
                cell.get('N'): float(cell.get('V')) for cell in page.findall('./{*}PageSheet/{*}Cell')
                if cell.get('N') in ('PageWidth', 'PageHeight')
            }
            statistics.append({
                'name': page.get('Name'), 'rootShapes': len(roots), 'shapes': len(shapes),
                'guides': guide_count, 'masterTypes': len({item['master'] for item in plan if item['master']}),
                'width': round(page_inch['PageWidth'] * 25.4, 1),
                'height': round(page_inch['PageHeight'] * 25.4, 1),
            })
        return {'figures': plan, 'pages': statistics}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='Find Visio figures and variants actually used on the pages.')
    parser.add_argument('source', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    plan = read_plan(args.source)
    args.output.parent.mkdir(exist_ok=True, parents=True)
    args.output.write_text(json.dumps(plan, ensure_ascii=False, indent=2), encoding='utf-8')
    print(f"{len(plan['figures'])} figure candidates")
