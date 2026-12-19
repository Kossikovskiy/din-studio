#!/usr/bin/env node
// Генератор небольшого валидного IFC4-дома для PoC.
//
// Зачем свой генератор:
//  - гарантированно чистая лицензия (модель создаётся нами, отдаётся в CC0);
//  - детерминированная, маленькая и офлайн-воспроизводимая фикстура для тестов;
//  - полный набор нужных сущностей: 2 этажа, наружные/внутренние стены,
//    перекрытия (плиты), окна, двери, помещения (IfcSpace), крыша.
//
// Модель в миллиметрах (IFCSIUNIT LENGTHUNIT .MILLI. .METRE.), ось Z — вверх.
// Отверстия в стенах делаются штатно: IfcOpeningElement + IfcRelVoidsElement,
// окно/дверь вставляется в проём через IfcRelFillsElement (boolean-вычитание
// выполняет геометрическое ядро web-ifc).
//
// Запуск: node tools/gen-house-ifc.mjs   -> fixtures/house.ifc

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const outFile = path.resolve(here, '../fixtures/house.ifc');

// ---------------------------------------------------------------------------
// STEP / SPF builder
// ---------------------------------------------------------------------------
const CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$';
let guidCounter = 1;
function guid() {
  // Детерминированный 22-символьный идентификатор из допустимого набора IFC.
  let n = guidCounter++;
  let s = '';
  do { s = CHARS[n % 64] + s; n = Math.floor(n / 64); } while (n > 0);
  return s.padEnd(22, '0');
}

const lines = [];
let idc = 0;
const ref = (id) => `#${id}`;
function add(type, body) {
  const id = ++idc;
  lines.push(`#${id}=${type}(${body});`);
  return id;
}
const S = (v) => (v == null ? '$' : `'${String(v).replace(/'/g, "''")}'`); // string
const R = (v) => (v == null ? '$' : (typeof v === 'number' ? num(v) : v)); // raw/num
function num(v) {
  if (Number.isInteger(v)) return `${v}.`;
  return String(v);
}
function list(items) { return `(${items.join(',')})`; }

// --- shared geometry helpers -------------------------------------------------
let dirZ, dirX, dir2X, ap2dOrigin;

function initShared() {
  dirX = add('IFCDIRECTION', list([num(1), num(0), num(0)]));
  dirZ = add('IFCDIRECTION', list([num(0), num(0), num(1)]));
  dir2X = add('IFCDIRECTION', list([num(1), num(0)]));
  const pt2 = add('IFCCARTESIANPOINT', list([num(0), num(0)]));
  ap2dOrigin = add('IFCAXIS2PLACEMENT2D', `${ref(pt2)},${ref(dir2X)}`);
}

// axis placement 3D в мировых координатах (Z вверх, X — refDirection)
function placement3D(x, y, z) {
  const pt = add('IFCCARTESIANPOINT', list([num(x), num(y), num(z)]));
  return add('IFCAXIS2PLACEMENT3D', `${ref(pt)},${ref(dirZ)},${ref(dirX)}`);
}

// тело-«коробка»: профиль XDim×YDim, выдавленный вверх на height от zBase.
// Центр прямоугольника — (cx,cy). Возвращает id IfcProductDefinitionShape.
function boxBody(cx, cy, zBase, xdim, ydim, height) {
  const profile = add('IFCRECTANGLEPROFILEDEF', `.AREA.,$,${ref(ap2dOrigin)},${num(xdim)},${num(ydim)}`);
  const solidPos = placement3D(cx, cy, zBase);
  const solid = add('IFCEXTRUDEDAREASOLID', `${ref(profile)},${ref(solidPos)},${ref(dirZ)},${num(height)}`);
  const rep = add('IFCSHAPEREPRESENTATION', `${ref(ctxModel)},'Body','SweptSolid',${list([ref(solid)])}`);
  return add('IFCPRODUCTDEFINITIONSHAPE', `$,$,${list([ref(rep)])}`);
}

// ---------------------------------------------------------------------------
// Header + проёмы/элементы
// ---------------------------------------------------------------------------
let ownerHistory, ctxModel, projectId, siteId, buildingId;

function buildSkeleton() {
  const person = add('IFCPERSON', `$,$,'PoC',$,$,$,$,$`);
  const org = add('IFCORGANIZATION', `$,'DIN Studio PoC',$,$,$`);
  const pao = add('IFCPERSONANDORGANIZATION', `${ref(person)},${ref(org)},$`);
  const app = add('IFCAPPLICATION', `${ref(org)},'0.1.0','DIN Studio IFC PoC','din-ifc-viewer-poc'`);
  ownerHistory = add('IFCOWNERHISTORY', `${ref(pao)},${ref(app)},$,.ADDED.,${num(1399297334)},${ref(pao)},${ref(app)},${num(1399297334)}`);

  const lengthUnit = add('IFCSIUNIT', `*,.LENGTHUNIT.,.MILLI.,.METRE.`);
  const areaUnit = add('IFCSIUNIT', `*,.AREAUNIT.,$,.SQUARE_METRE.`);
  const volUnit = add('IFCSIUNIT', `*,.VOLUMEUNIT.,$,.CUBIC_METRE.`);
  const angleUnit = add('IFCSIUNIT', `*,.PLANEANGLEUNIT.,$,.RADIAN.`);
  const units = add('IFCUNITASSIGNMENT', list([ref(lengthUnit), ref(areaUnit), ref(volUnit), ref(angleUnit)]));

  const worldPt = add('IFCCARTESIANPOINT', list([num(0), num(0), num(0)]));
  const worldPlace = add('IFCAXIS2PLACEMENT3D', `${ref(worldPt)},${ref(dirZ)},${ref(dirX)}`);
  ctxModel = add('IFCGEOMETRICREPRESENTATIONCONTEXT', `$,'Model',3,1.E-05,${ref(worldPlace)},$`);

  projectId = add('IFCPROJECT', `${S(guid())},${ref(ownerHistory)},'PoC House',$,$,$,$,${list([ref(ctxModel)])},${ref(units)}`);

  const sitePlace = placement3D(0, 0, -200);
  siteId = add('IFCSITE', `${S(guid())},${ref(ownerHistory)},'Plot',$,$,${ref(sitePlace)},$,$,.ELEMENT.,$,$,$,$,$`);
  const bldPlace = placement3D(0, 0, 0);
  buildingId = add('IFCBUILDING', `${S(guid())},${ref(ownerHistory)},'House',$,$,${ref(bldPlace)},$,$,.ELEMENT.,$,$,$`);
}

// Создать этаж, вернуть {id, elevation}
function addStorey(name, elevation) {
  const place = placement3D(0, 0, elevation);
  const id = add('IFCBUILDINGSTOREY', `${S(guid())},${ref(ownerHistory)},${S(name)},$,$,${ref(place)},$,$,.ELEMENT.,${num(elevation)}`);
  return { id, elevation };
}

// Создать простой элемент с геометрией, привязанный к этажу (contained)
function element(type, name, defShape, extraArgs) {
  const place = placement3D(0, 0, 0); // геометрия уже в мировых координатах
  const id = add(type, `${S(guid())},${ref(ownerHistory)},${S(name)},$,$,${ref(place)},${ref(defShape)},$,${extraArgs}`);
  return id;
}

// ---------------------------------------------------------------------------
// Сборка модели (прямые id, чтобы проёмы ссылались на конкретные стены)
// ---------------------------------------------------------------------------
const H = 2800;  // высота стены этажа
const EXT = 200; // толщина наружных стен
const INT = 120; // толщина внутренней стены
const W = 8000, D = 6000;

function buildScene() {
  const gStorey = addStorey('Ground floor', 0);
  const fStorey = addStorey('First floor', 3000);

  add('IFCRELAGGREGATES', `${S(guid())},${ref(ownerHistory)},$,$,${ref(projectId)},${list([ref(siteId)])}`);
  add('IFCRELAGGREGATES', `${S(guid())},${ref(ownerHistory)},$,$,${ref(siteId)},${list([ref(buildingId)])}`);
  add('IFCRELAGGREGATES', `${S(guid())},${ref(ownerHistory)},$,$,${ref(buildingId)},${list([ref(gStorey.id), ref(fStorey.id)])}`);

  const g = [];
  const f = [];

  // плиты
  g.push(element('IFCSLAB', 'Foundation slab', boxBody(W / 2, D / 2, -200, W, D, 200), `.FLOOR.`));
  g.push(element('IFCSLAB', 'Floor slab level 1', boxBody(W / 2, D / 2, H, W, D, 200), `.FLOOR.`));
  f.push(element('IFCSLAB', 'Roof slab', boxBody(W / 2, D / 2, 5800, W, D, 200), `.ROOF.`));

  // наружные стены
  const wallL1 = {};
  const wallL2 = {};
  const extDefs = [
    ['S', 'South wall', W / 2, 100, W, EXT],
    ['N', 'North wall', W / 2, D - 100, W, EXT],
  ];
  for (const [k, nm, cx, cy, lx, ly] of extDefs) {
    wallL1[k] = element('IFCWALLSTANDARDCASE', nm + ' L1', boxBody(cx, cy, 0, lx, ly, H), `.STANDARD.`);
    wallL2[k] = element('IFCWALLSTANDARDCASE', nm + ' L2', boxBody(cx, cy, 3000, lx, ly, H), `.STANDARD.`);
  }
  wallL1.W = element('IFCWALLSTANDARDCASE', 'West wall L1', boxBody(100, D / 2, 0, EXT, D, H), `.STANDARD.`);
  wallL2.W = element('IFCWALLSTANDARDCASE', 'West wall L2', boxBody(100, D / 2, 3000, EXT, D, H), `.STANDARD.`);
  wallL1.E = element('IFCWALLSTANDARDCASE', 'East wall L1', boxBody(W - 100, D / 2, 0, EXT, D, H), `.STANDARD.`);
  wallL2.E = element('IFCWALLSTANDARDCASE', 'East wall L2', boxBody(W - 100, D / 2, 3000, EXT, D, H), `.STANDARD.`);
  const partL1 = element('IFCWALLSTANDARDCASE', 'Partition L1', boxBody(W / 2, D / 2, 0, INT, D, H), `.PARTITIONING.`);
  const partL2 = element('IFCWALLSTANDARDCASE', 'Partition L2', boxBody(W / 2, D / 2, 3000, W, INT, H), `.PARTITIONING.`);
  g.push(...Object.values(wallL1), partL1);
  f.push(...Object.values(wallL2), partL2);

  // помещения
  g.push(element('IFCSPACE', 'Room L1 West', boxBody((200 + (W / 2 - INT / 2)) / 2, D / 2, 0, (W / 2 - INT / 2) - 200, D - 400, H - 50), `.ELEMENT.,.INTERNAL.,$`));
  g.push(element('IFCSPACE', 'Room L1 East', boxBody(((W / 2 + INT / 2) + (W - 200)) / 2, D / 2, 0, (W - 200) - (W / 2 + INT / 2), D - 400, H - 50), `.ELEMENT.,.INTERNAL.,$`));
  f.push(element('IFCSPACE', 'Room L2 South', boxBody(W / 2, (200 + (D / 2 - INT / 2)) / 2, 3000, W - 400, (D / 2 - INT / 2) - 200, H - 50), `.ELEMENT.,.INTERNAL.,$`));
  f.push(element('IFCSPACE', 'Room L2 North', boxBody(W / 2, ((D / 2 + INT / 2) + (D - 200)) / 2, 3000, W - 400, (D - 200) - (D / 2 + INT / 2), H - 50), `.ELEMENT.,.INTERNAL.,$`));

  // окна/двери: сквозной проём (вырез длиной thickness+200) + тонкая панель
  // (стекло/полотно ~60 мм) в плоскости стены. axis: 'x' — стена вдоль X, 'y' — вдоль Y.
  function openingSet(hostWallId, kind, name, axis, cx, cy, zBase, width, height, thickness) {
    const through = thickness + 200;
    const oX = axis === 'x' ? width : through;
    const oY = axis === 'x' ? through : width;
    const pX = axis === 'x' ? width : 60;
    const pY = axis === 'x' ? 60 : width;
    const openBody = boxBody(cx, cy, zBase, oX, oY, height);
    const opening = element('IFCOPENINGELEMENT', name + ' opening', openBody, `.OPENING.`);
    add('IFCRELVOIDSELEMENT', `${S(guid())},${ref(ownerHistory)},$,$,${ref(hostWallId)},${ref(opening)}`);
    const panelBody = boxBody(cx, cy, zBase, pX, pY, height);
    let elemId;
    if (kind === 'window') elemId = element('IFCWINDOW', name, panelBody, `$,${num(width)},${num(height)},.WINDOW.,.SINGLE_PANEL.,$`);
    else elemId = element('IFCDOOR', name, panelBody, `$,${num(width)},${num(height)},.DOOR.,.SINGLE_SWING_LEFT.,$`);
    add('IFCRELFILLSELEMENT', `${S(guid())},${ref(ownerHistory)},$,$,${ref(opening)},${ref(elemId)}`);
    return elemId;
  }

  // Этаж 1
  g.push(openingSet(wallL1.S, 'window', 'Window S1 L1', 'x', 2200, 100, 900, 1500, 1400, EXT));
  g.push(openingSet(wallL1.S, 'window', 'Window S2 L1', 'x', 5800, 100, 900, 1500, 1400, EXT));
  g.push(openingSet(wallL1.S, 'door', 'Entry door L1', 'x', 4000, 100, 0, 1100, 2100, EXT));
  g.push(openingSet(wallL1.N, 'window', 'Window N1 L1', 'x', 4000, D - 100, 900, 2400, 1400, EXT));
  g.push(openingSet(wallL1.W, 'window', 'Window W1 L1', 'y', 100, 2000, 900, 1500, 1400, EXT));
  g.push(openingSet(partL1, 'door', 'Inner door L1', 'y', W / 2, 4600, 0, 900, 2100, INT));

  // Этаж 2 (подоконник 3900 = 3000 + 900)
  f.push(openingSet(wallL2.S, 'window', 'Window S1 L2', 'x', 2000, 100, 3900, 1800, 1400, EXT));
  f.push(openingSet(wallL2.S, 'window', 'Window S2 L2', 'x', 6000, 100, 3900, 1800, 1400, EXT));
  f.push(openingSet(wallL2.E, 'window', 'Window E1 L2', 'y', W - 100, 3000, 3900, 1800, 1400, EXT));
  f.push(openingSet(partL2, 'door', 'Inner door L2', 'x', 6000, D / 2, 3000, 900, 2100, INT));

  // привязка к этажам
  add('IFCRELCONTAINEDINSPATIALSTRUCTURE', `${S(guid())},${ref(ownerHistory)},$,$,${list(g.map(ref))},${ref(gStorey.id)}`);
  add('IFCRELCONTAINEDINSPATIALSTRUCTURE', `${S(guid())},${ref(ownerHistory)},$,$,${list(f.map(ref))},${ref(fStorey.id)}`);
}

// ---------------------------------------------------------------------------
function main() {
  initShared();
  buildSkeleton();
  buildScene();

  const header = [
    'ISO-10303-21;',
    'HEADER;',
    "FILE_DESCRIPTION(('ViewDefinition [CoordinationView]'),'2;1');",
    "FILE_NAME('house.ifc','2026-01-01T00:00:00',('DIN Studio PoC'),('DIN Studio'),'gen-house-ifc.mjs','DIN Studio IFC PoC','');",
    "FILE_SCHEMA(('IFC4'));",
    'ENDSEC;',
    'DATA;',
  ].join('\n');
  const footer = 'ENDSEC;\nEND-ISO-10303-21;\n';
  const out = header + '\n' + lines.join('\n') + '\n' + footer;
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, out, 'utf8');
  console.log(`written ${outFile} (${lines.length} entities, ${out.length} bytes)`);

  // Также эмитим base64-модуль, чтобы демо-сборка была автономной (без отдельного
  // файла .ifc и без fetch file://).
  const dataModule = path.resolve(here, '../src/house-ifc-data.mjs');
  const b64 = Buffer.from(out, 'utf8').toString('base64');
  fs.writeFileSync(dataModule,
    '// АВТОСГЕНЕРАЦИЯ (tools/gen-house-ifc.mjs). Не редактировать вручную.\n' +
    '// Встроенная тестовая модель IFC4 (CC0, создана для PoC DIN Studio).\n' +
    `export const HOUSE_IFC_BASE64 = '${b64}';\n`,
    'utf8');
  console.log(`written ${dataModule} (base64 ${b64.length} chars)`);
}

main();
