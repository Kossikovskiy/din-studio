// Минимальный builder SPF/STEP (ISO-10303-21) для генерации тестовых IFC.
// Используется только инструментами PoC (gen-house-ifc.mjs, gen-audit-ifc.mjs).
//
// Особенности:
//  - все числа — «длины» в единицах модели (мм или м); масштаб задаётся снаружи;
//  - направления (IfcDirection) пишутся без масштабирования;
//  - поддерживаются вложенные IfcLocalPlacement (относительные СК) и повороты.

const CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$';

export class StepBuilder {
  constructor() {
    this.lines = [];
    this.idc = 0;
    this.guidCounter = 1;
  }

  // Детерминированный 22-символьный GUID (допустимый алфавит IFC).
  guid() {
    let n = this.guidCounter++;
    let s = '';
    do { s = CHARS[n % 64] + s; n = Math.floor(n / 64); } while (n > 0);
    return s.padEnd(22, '0');
  }

  add(type, body) {
    const id = ++this.idc;
    this.lines.push(`#${id}=${type}(${body});`);
    return id;
  }

  static str(v) {
    return v == null ? '$' : `'${String(v).replace(/'/g, "''")}'`;
  }

  // Число-длина: форматируем без экспоненты, максимум 6 знаков.
  static num(v) {
    if (v == null) return '$';
    if (!Number.isFinite(v)) return '$';
    const r = Math.round(v * 1e6) / 1e6;
    let s = r.toFixed(6).replace(/0+$/, '');
    if (s.endsWith('.')) s += '0';
    return s;
  }

  static list(items) { return `(${items.join(',')})`; }

  // Общие направления (без масштаба).
  dir3(x, y, z) { return this.add('IFCDIRECTION', StepBuilder.list([StepBuilder.num(x), StepBuilder.num(y), StepBuilder.num(z)])); }
  dir2(x, y) { return this.add('IFCDIRECTION', StepBuilder.list([StepBuilder.num(x), StepBuilder.num(y)])); }

  // IfcAxis2Placement3D: точка + ось Z + направление X (позволяет поворот).
  axisPlacement3D(x, y, z, { zAxis = [0, 0, 1], xDir = [1, 0, 0] } = {}) {
    const pt = this.add('IFCCARTESIANPOINT', StepBuilder.list([StepBuilder.num(x), StepBuilder.num(y), StepBuilder.num(z)]));
    const ax = this.dir3(...zAxis);
    const rd = this.dir3(...xDir);
    return this.add('IFCAXIS2PLACEMENT3D', `#${pt},#${ax},#${rd}`);
  }

  // IfcLocalPlacement (относительная СК). parentId — вышестоящий PlacementRelTo.
  localPlacement(parentId, x, y, z, opts = {}) {
    const rel = this.axisPlacement3D(x, y, z, opts);
    const parent = parentId ? `#${parentId}` : '$';
    return this.add('IFCLOCALPLACEMENT', `${parent},#${rel}`);
  }

  // Тело-«коробка»: прямоугольник width×thickness, выдавленный на height.
  // Позиция и поворот angleDeg задаются ТОЛЬКО через 3D-позицию выдавливания;
  // 2D-профиль остаётся не повёрнутым (иначе поворот применяется дважды).
  boxBody({ x = 0, y = 0, z = 0, width, thickness, height, angleDeg = 0 }) {
    const a = (angleDeg * Math.PI) / 180;
    const xDir = [Math.cos(a), Math.sin(a), 0];
    const origin2d = this.add('IFCCARTESIANPOINT', StepBuilder.list([StepBuilder.num(0), StepBuilder.num(0)]));
    const refDir2d = this.dir2(1, 0);
    const ap2d = this.add('IFCAXIS2PLACEMENT2D', `#${origin2d},#${refDir2d}`);
    const profile = this.add('IFCRECTANGLEPROFILEDEF', `.AREA.,$,#${ap2d},${StepBuilder.num(width)},${StepBuilder.num(thickness)}`);
    const pos = this.axisPlacement3D(x, y, z, { xDir });
    const axis = this.dir3(0, 0, 1);
    const solid = this.add('IFCEXTRUDEDAREASOLID', `#${profile},#${pos},#${axis},${StepBuilder.num(height)}`);
    const ctx = this.ctxModel;
    const rep = this.add('IFCSHAPEREPRESENTATION', `#${ctx},'Body','SweptSolid',${StepBuilder.list(['#' + solid])}`);
    return this.add('IFCPRODUCTDEFINITIONSHAPE', `$,$,${StepBuilder.list(['#' + rep])}`);
  }

  // Скелет проекта: person/org/units/context/project/site/building/storeys.
  buildSkeleton({
    projectName = 'PoC Project',
    lengthUnit = 'MILLIMETRE', // MILLIMETRE | METRE
    siteAt = [0, 0, 0],
    buildingAt = [0, 0, 0],
    buildingRotationDeg = 0,
    storeys = [{ name: 'Level 1', elevation: 0 }],
  } = {}) {
    const person = this.add('IFCPERSON', `$,$,'PoC',$,$,$,$,$`);
    const org = this.add('IFCORGANIZATION', `$,'DIN Studio PoC',$,$,$`);
    const pao = this.add('IFCPERSONANDORGANIZATION', `#${person},#${org},$`);
    const app = this.add('IFCAPPLICATION', `#${org},'0.1.0','DIN Studio IFC PoC','din-ifc-viewer-poc'`);
    this.ownerHistory = this.add('IFCOWNERHISTORY',
      `#${pao},#${app},$,.ADDED.,1399297334,#${pao},#${app},1399297334`);

    let length;
    if (lengthUnit === 'METRE') {
      length = this.add('IFCSIUNIT', `*,.LENGTHUNIT.,$,.METRE.`);
    } else if (lengthUnit === 'CENTIMETRE') {
      length = this.add('IFCSIUNIT', `*,.LENGTHUNIT.,.CENTI.,.METRE.`);
    } else {
      length = this.add('IFCSIUNIT', `*,.LENGTHUNIT.,.MILLI.,.METRE.`);
    }
    const angle = this.add('IFCSIUNIT', `*,.PLANEANGLEUNIT.,$,.RADIAN.`);
    const units = this.add('IFCUNITASSIGNMENT', StepBuilder.list([`#${length}`, `#${angle}`]));

    const origin = this.add('IFCCARTESIANPOINT', StepBuilder.list([
      StepBuilder.num(0), StepBuilder.num(0), StepBuilder.num(0)]));
    const world = this.axisPlacement3D(0, 0, 0);
    this.ctxModel = this.add('IFCGEOMETRICREPRESENTATIONCONTEXT', `$,'Model',3,1.E-05,#${world},$`);
    void origin;

    this.projectId = this.add('IFCPROJECT',
      `'${this.guid()}',#${this.ownerHistory},'${projectName}',$,$,$,$,${StepBuilder.list(['#' + this.ctxModel])},#${units}`);

    // Локальные СК: проект -> площадка -> здание -> этажи.
    this.sitePlacement = this.localPlacement(null, siteAt[0], siteAt[1], siteAt[2]);
    this.siteId = this.add('IFCSITE',
      `'${this.guid()}',#${this.ownerHistory},'Plot',$,$,#${this.sitePlacement},$,$,.ELEMENT.,$,$,$,$,$`);

    const a = (buildingRotationDeg * Math.PI) / 180;
    this.buildingPlacement = this.localPlacement(this.sitePlacement, buildingAt[0], buildingAt[1], buildingAt[2], {
      xDir: [Math.cos(a), Math.sin(a), 0],
    });
    this.buildingId = this.add('IFCBUILDING',
      `'${this.guid()}',#${this.ownerHistory},'House',$,$,#${this.buildingPlacement},$,$,.ELEMENT.,$,$,$`);

    this.storeys = storeys.map((s, i) => {
      const placement = this.localPlacement(this.buildingPlacement, 0, 0, s.elevation);
      const id = this.add('IFCBUILDINGSTOREY',
        `'${this.guid()}',#${this.ownerHistory},'${s.name}',$,$,#${placement},$,$,.ELEMENT.,${StepBuilder.num(s.elevation)}`);
      return { id, name: s.name, elevation: s.elevation, placement, index: i };
    });

    // Агрегация.
    this.add('IFCRELAGGREGATES', `'${this.guid()}',#${this.ownerHistory},$,$,#${this.projectId},${StepBuilder.list(['#' + this.siteId])}`);
    this.add('IFCRELAGGREGATES', `'${this.guid()}',#${this.ownerHistory},$,$,#${this.siteId},${StepBuilder.list(['#' + this.buildingId])}`);
    this.add('IFCRELAGGREGATES',
      `'${this.guid()}',#${this.ownerHistory},$,$,#${this.buildingId},${StepBuilder.list(this.storeys.map((s) => '#' + s.id))}`);
    return this;
  }

  // Элемент с локальной СК относительно этажа и локальной геометрией.
  element(storeyIndex, type, name, defShape, extraArgs, {
    localAt = [0, 0, 0], localRotationDeg = null,
  } = {}) {
    const storey = this.storeys[storeyIndex];
    const opts = localRotationDeg == null ? {} : {
      xDir: [Math.cos((localRotationDeg * Math.PI) / 180), Math.sin((localRotationDeg * Math.PI) / 180), 0],
    };
    const placement = this.localPlacement(storey.placement, localAt[0], localAt[1], localAt[2], opts);
    return this.add(type,
      `'${this.guid()}',#${this.ownerHistory},'${String(name).replace(/'/g, "''")}',$,$,#${placement},#${defShape},$,${extraArgs}`);
  }

  // Привязать элементы к этажам через IfcRelContainedInSpatialStructure.
  contain(byStorey) {
    for (const [storeyIndex, ids] of byStorey) {
      if (!ids.length) continue;
      this.add('IFCRELCONTAINEDINSPATIALSTRUCTURE',
        `'${this.guid()}',#${this.ownerHistory},$,$,${StepBuilder.list(ids.map((i) => '#' + i))},#${this.storeys[storeyIndex].id}`);
    }
  }

  toIfc(fileName = 'model.ifc', schema = 'IFC4') {
    const header = [
      'ISO-10303-21;',
      'HEADER;',
      "FILE_DESCRIPTION(('ViewDefinition [CoordinationView]'),'2;1');",
      `FILE_NAME('${fileName}','2026-01-01T00:00:00',('DIN Studio PoC'),('DIN Studio'),'step-builder.mjs','DIN Studio IFC PoC','');`,
      `FILE_SCHEMA(('${schema}'));`,
      'ENDSEC;',
      'DATA;',
    ].join('\n');
    return header + '\n' + this.lines.join('\n') + '\nENDSEC;\nEND-ISO-10303-21;\n';
  }
}
