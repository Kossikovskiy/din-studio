import argparse
import base64
import json
import math
import re
import xml.etree.ElementTree as ET
from pathlib import Path


SVG = 'http://www.w3.org/2000/svg'
XLINK = 'http://www.w3.org/1999/xlink'
XML = 'http://www.w3.org/XML/1998/namespace'
SVG_ELEMENTS = set('svg g defs style path rect circle ellipse line polyline polygon text tspan title desc use image mask clipPath marker linearGradient radialGradient stop pattern switch'.split())
LOCAL_URL = re.compile(r'url\(\s*[\'"]?#[-\w:.]+[\'"]?\s*\)', re.I)
CSS_RULE = re.compile(r'\.[\w-]+\s*\{[^{}]*\}')
RASTER = re.compile(r'data:image/(?:png|jpeg|gif|webp);base64,[a-z0-9+/=]+', re.I)
WIRES = {48, 167}
FERRULES = {49, 50, 168, 169}
MOUNTING = {36, 72, 117, 128, 186, 187, 224}
PROTECTION = {31, 77, 79, 80, 83, 85, 192, 194, 197, 198, 220}
TERMINALS = {16, 43, 63, 165, 166, 171, 179, 183, 218, 225}


def safe_css(value):
    remaining = LOCAL_URL.sub('', value).lower()
    return not any(fragment in remaining for fragment in ('url', '@', '\\', 'javascript:', 'expression', '://'))


def sanitize_svg(path):
    tree = ET.parse(path)
    root = tree.getroot()
    assert root.tag == f'{{{SVG}}}svg'

    def clean(node):
        prefix, tag = node.tag.rsplit('}', 1) if '}' in node.tag else ('', node.tag)
        if prefix != '{' + SVG or tag not in SVG_ELEMENTS | {'a'}:
            return None
        if node.get('id', '').startswith('xlinkMenu'):
            return None
        result = ET.Element(f'{{{SVG}}}{tag if tag != "a" else "g"}')
        for key, value in node.attrib.items():
            if key.lower().startswith('on') or (key.startswith('{') and key not in (f'{{{XML}}}space', f'{{{XLINK}}}href')):
                continue
            if key in ('href', f'{{{XLINK}}}href'):
                if tag == 'a':
                    continue
                compact = ''.join(value.split())
                if not (compact.startswith('#') or (tag == 'image' and RASTER.fullmatch(compact))):
                    continue
                value = compact
            elif not safe_css(value) and key != 'xmlns':
                continue
            result.set(key, value)
        if tag == 'style':
            result.text = '\n'.join(rule for rule in CSS_RULE.findall(node.text or '') if safe_css(rule))
        else:
            result.text = node.text
        result.tail = node.tail
        for child in node:
            child_result = clean(child)
            if child_result is not None:
                result.append(child_result)
        return result

    return clean(root)


def category(master):
    if master in WIRES or master in FERRULES:
        return 'Проводка'
    if master in PROTECTION:
        return 'Защита'
    if master in TERMINALS:
        return 'Клеммы и шины'
    if master is None or master in MOUNTING:
        return 'Монтаж'
    if master in (209, 210):
        return 'Питание'
    return 'Автоматика'


def coordinates(shape, px, py):
    x = (px - shape['locX']) * (-1 if shape['flipX'] else 1)
    y = (py - shape['locY']) * (-1 if shape['flipY'] else 1)
    sine, cosine = math.sin(shape['angle']), math.cos(shape['angle'])
    return shape['pinX'] + x * cosine - y * sine, shape['pinY'] + x * sine + y * cosine


def figure_data(item, shape, svg):
    category_name = category(item['master'])
    is_graphic = category_name in ('Монтаж', 'Проводка')
    _, _, svg_width, svg_height = map(float, svg.get('viewBox').split())
    box = shape['outline']
    if is_graphic or min(box['right'] - box['left'], box['top'] - box['bottom']) < .04:
        box = shape['visible']
    width = max((box['right'] - box['left']) * 25.4, 0)
    height = max((box['top'] - box['bottom']) * 25.4, 0)
    ink_width, ink_height = svg_width * 25.4 / 72, svg_height * 25.4 / 72
    if is_graphic or width < 1 or height < 1:
        width, height = ink_width, ink_height
        artwork = {'x': 0, 'y': 0, 'width': width, 'height': height}
    else:
        visible = shape['visible']
        artwork = {
            'x': (visible['left'] - box['left']) * 25.4 - (ink_width - (visible['right'] - visible['left']) * 25.4) / 2,
            'y': (box['top'] - visible['top']) * 25.4 - (ink_height - (visible['top'] - visible['bottom']) * 25.4) / 2,
            'width': ink_width,
            'height': ink_height,
        }
    contacts = []
    seen = set()
    for port in item['ports'] if not is_graphic else ():
        if port['index'] >= len(shape['ports']):
            continue
        values = shape['ports'][port['index']]
        px, py = coordinates(shape, values['x'], values['y'])
        x, y = round((px - box['left']) * 25.4, 3), round((box['top'] - py) * 25.4, 3)
        label = (port['label'] or port['key']).strip()
        if (x, y) in seen:
            continue
        seen.add((x, y))
        contacts.append({'x': x, 'y': y, 'side': 'top' if y < height / 2 else 'bottom', 'name': label})

    name = shape['name'] or item['name']
    if item['master'] in FERRULES:
        edge = 'начало' if item['master'] in (49, 168) else 'конец'
        name = f'{name} · {edge}'
    elif item['master'] == 117:
        poles = item['data'].get('Polus')
        name = f'Гребёнка{f" {poles}" if poles else ""} · {round(width)} мм'
    elif item['master'] == 72:
        name = f'{name} · высокая'
    return {
        'id': f'visio-{item["page"]}-{item["id"]}',
        'name': name,
        'code': shape['article'] or shape['model'],
        'category': category_name,
        'width': round(width, 3),
        'height': round(height, 3),
        'prefix': 'QF' if category_name == 'Защита' else 'X' if category_name == 'Клеммы и шины' else 'A',
        'graphic': is_graphic,
        'contacts': contacts,
        'artwork': {key: round(value, 3) for key, value in artwork.items()},
    }


def read_svg(path):
    return ET.tostring(sanitize_svg(path), encoding='utf-8')


def main(args):
    plan = json.loads(args.plan.read_text(encoding='utf-8'))
    raw = json.loads((args.raw / 'shapes.json').read_text(encoding='utf-8-sig'))
    by_id = {(shape['page'], shape['id']): shape for shape in raw}
    ET.register_namespace('', SVG)
    ET.register_namespace('xlink', XLINK)
    args.catalog.parent.mkdir(parents=True, exist_ok=True)
    catalog = []
    for item in plan['figures']:
        shape = by_id[item['page'], item['id']]
        svg = sanitize_svg(args.raw / shape['image'])
        serialized = ET.tostring(svg, encoding='utf-8')
        model = figure_data(item, shape, svg)
        model['artwork']['image'] = 'data:image/svg+xml;base64,' + base64.b64encode(serialized).decode('ascii')
        catalog.append(model)
    payload = {'models': catalog, 'page': plan['pages'][0]}
    args.catalog.write_text(json.dumps(payload, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    args.drawing.write_bytes(read_svg(args.raw / 'page-1.svg'))
    print(f'{len(catalog)} figures and {sum(len(model["contacts"]) for model in catalog)} contacts')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='Package sanitized Visio SVG exports for the editor.')
    parser.add_argument('plan', type=Path)
    parser.add_argument('raw', type=Path)
    parser.add_argument('catalog', type=Path)
    parser.add_argument('drawing', type=Path)
    main(parser.parse_args())
