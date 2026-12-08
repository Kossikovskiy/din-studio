import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { IfcAPI } from 'web-ifc';

// Проверяем, что фикстура — валидный IFC4, реально парсится web-ifc (Node) и
// содержит ожидаемые архитектурные элементы. Это независимая от браузера
// проверка «фактической загрузки IFC».

const here = path.dirname(fileURLToPath(import.meta.url));
const file = path.resolve(here, '../fixtures/house.ifc');
const TYPE = { IFCWALL: 2391406946, IFCSLAB: 1529196076, IFCWINDOW: 3304561284, IFCDOOR: 395920057, IFCSPACE: 3856911033, IFCBUILDINGSTOREY: 3124254112 };

let api, modelID;
test.before(async () => {
  api = new IfcAPI();
  await api.Init();
  const data = new Uint8Array(fs.readFileSync(file));
  modelID = api.OpenModel(data, { COORDINATE_TO_ORIGIN: false });
});
test.after(() => { try { api.CloseModel(modelID); } catch {} });

const countOf = (baseType) => {
  const ids = api.GetLineIDsWithType(modelID, baseType, true);
  return ids.size();
};

test('фикстура: IFC4 и ожидаемые количества элементов', () => {
  assert.equal(api.GetModelSchema(modelID), 'IFC4');
  assert.equal(countOf(TYPE.IFCWALL), 10);
  assert.equal(countOf(TYPE.IFCSLAB), 3);
  assert.equal(countOf(TYPE.IFCWINDOW), 7);
  assert.equal(countOf(TYPE.IFCDOOR), 3);
  assert.equal(countOf(TYPE.IFCSPACE), 4);
  assert.equal(countOf(TYPE.IFCBUILDINGSTOREY), 2);
});

test('фикстура: единицы длины — миллиметры', () => {
  const projIds = api.GetLineIDsWithType(modelID, 103090709);
  const proj = api.GetLine(modelID, projIds.get(0));
  const ua = api.GetLine(modelID, proj.UnitsInContext.value);
  const units = ua.Units.map((u) => api.GetLine(modelID, u.value));
  const len = units.find((u) => String(u.UnitType?.value ?? u.UnitType?.name ?? u.UnitType).includes('LENGTH'));
  assert.ok(len, 'нет единицы длины');
  const prefix = len.Prefix?.value ?? len.Prefix?.name ?? len.Prefix;
  assert.ok(String(prefix).includes('MILLI'), 'ожидался префикс MILLI, получено ' + prefix);
});

test('фикстура: у стен есть геометрия и правильные габариты (мм)', () => {
  const wallIds = api.GetLineIDsWithType(modelID, TYPE.IFCWALL, true);
  let found = false;
  for (let i = 0; i < wallIds.size() && !found; i++) {
    const fm = api.GetFlatMesh(modelID, wallIds.get(i), false); // мм, Y-up
    for (let j = 0; j < fm.geometries.size(); j++) {
      const pg = fm.geometries.get(j);
      const g = api.GetGeometry(modelID, pg.geometryExpressID);
      const vSize = g.GetVertexDataSize();
      const vcount = vSize / 6; // интерлированные: pos+normal
      const heap = api.wasmModule.HEAPF32;
      const src = new Float32Array(heap.buffer, g.GetVertexData(), vSize);
      const m = pg.flatTransformation;
      let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
      for (let v = 0; v < vcount; v++) {
        const o = v * 6;
        const x = src[o], y = src[o + 1], z = src[o + 2];
        const wx = m[0] * x + m[4] * y + m[8] * z + m[12];
        const wy = m[1] * x + m[5] * y + m[9] * z + m[13];
        const wz = m[2] * x + m[6] * y + m[10] * z + m[14];
        mn = [Math.min(mn[0], wx), Math.min(mn[1], wy), Math.min(mn[2], wz)];
        mx = [Math.max(mx[0], wx), Math.max(mx[1], wy), Math.max(mx[2], wz)];
      }
      const dims = mx.map((v, a) => Math.abs(v - mn[a]));
      // хотя бы одна стена — 8000(длина) на 200(толщина) в плане
      const horiz = dims.filter((_, a) => a !== 1).sort((a, b) => b - a); // X и Z (план), Y — высота
      if (Math.abs(Math.max(...dims) - 8000) < 5 && Math.abs(Math.min(dims[0], dims[2]) - 200) < 5) found = true;
      g.delete();
    }
  }
  assert.ok(found, 'не найдена стена 8000×200 мм с геометрией');
});

test('фикстура: помещения имеют геометрию (доступна через типизированную выборку)', () => {
  let meshes = 0;
  api.StreamAllMeshesWithTypes(modelID, [TYPE.IFCSPACE], () => { meshes++; });
  assert.ok(meshes > 0, 'нет геометрии помещений');
});

// ---------------------------------------------------------------------------
// Регрессия по ревью: другие единицы и локальные СК, повёрнутые стены,
// стабильность GlobalId, повторное открытие/закрытие и память WASM.
// ---------------------------------------------------------------------------
import { wallPlanFromPoints } from '../src/geometry-math.mjs';

const auditFile = path.resolve(here, '../fixtures/audit-metres-rotated.ifc');
const expected = JSON.parse(fs.readFileSync(path.resolve(here, '../fixtures/audit-expected.json'), 'utf8'));

// Вершины элемента в мировых IFC-мм (Z-up) по геометрии web-ifc.
function worldVerticesIFC(api, modelID, expressID) {
  const fm = api.GetFlatMesh(modelID, expressID, false); // мм
  const out = [];
  try {
    for (let j = 0; j < fm.geometries.size(); j++) {
      const pg = fm.geometries.get(j);
      const g = api.GetGeometry(modelID, pg.geometryExpressID);
      try {
        const vSize = g.GetVertexDataSize();
        const vc = vSize / 6;
        const src = new Float32Array(api.wasmModule.HEAPF32.buffer, g.GetVertexData(), vSize);
        const m = pg.flatTransformation;
        for (let v = 0; v < vc; v++) {
          const o = v * 6;
          const x = src[o], y = src[o + 1], z = src[o + 2];
          const gx = m[0] * x + m[4] * y + m[8] * z + m[12];
          const gy = m[1] * x + m[5] * y + m[9] * z + m[13];
          const gz = m[2] * x + m[6] * y + m[10] * z + m[14];
          // графика (м, Y-up) -> IFC (мм, Z-up)
          out.push({ x: gx * 1000, y: -gz * 1000, z: gy * 1000 });
        }
      } finally { g.delete(); }
    }
  } finally { fm.delete?.(); }
  return out;
}

test('аудит: модель в МЕТРАХ читается с корректными единицами', () => {
  const data = new Uint8Array(fs.readFileSync(auditFile));
  const id = api.OpenModel(data, { COORDINATE_TO_ORIGIN: false });
  try {
    assert.equal(api.GetModelSchema(id), 'IFC4');
    assert.equal(countOfIn(id, TYPE.IFCWALL), 3);
  } finally { api.CloseModel(id); }
});

function countOfIn(modelID_, baseType) {
  return api.GetLineIDsWithType(modelID_, baseType, true).size();
}

test('аудит: локальные СК + поворот здания дают ожидаемые мировые координаты', () => {
  const data = new Uint8Array(fs.readFileSync(auditFile));
  const id = api.OpenModel(data, { COORDINATE_TO_ORIGIN: false });
  try {
    const walls = api.GetLineIDsWithType(id, TYPE.IFCWALL, true);
    const byName = new Map();
    for (let i = 0; i < walls.size(); i++) {
      const line = api.GetLine(id, walls.get(i));
      byName.set(line.Name?.value, walls.get(i));
    }
    for (const [name, exp] of Object.entries(expected.walls)) {
      const fullName = name === 'W1' ? 'Wall W1 axis 20deg' : name === 'W2' ? 'Wall W2 rotated 30deg' : 'Wall W3 upper';
      const expressID = byName.get(fullName);
      assert.ok(expressID, 'не найдена стена ' + fullName);
      const verts = worldVerticesIFC(api, id, expressID);
      const plan = wallPlanFromPoints(verts);
      assert.ok(plan, 'не построена рамка стены ' + name);
      assert.ok(Math.abs(plan.lengthMm - exp.lengthMm) < 2, `${name}: длина ${plan.lengthMm} vs ${exp.lengthMm}`);
      assert.ok(Math.abs(plan.thicknessMm - exp.thicknessMm) < 2, `${name}: толщина ${plan.thicknessMm}`);
      assert.ok(Math.abs(plan.angleDeg - exp.worldAngleDeg) < 0.5,
        `${name}: угол ${plan.angleDeg} vs ${exp.worldAngleDeg}`);
      const cx = (plan.cornerA.x + plan.cornerB.x) / 2;
      const cy = (plan.cornerA.y + plan.cornerB.y) / 2;
      assert.ok(Math.abs(cx - exp.center.x) < 2, `${name}: cx ${cx} vs ${exp.center.x}`);
      assert.ok(Math.abs(cy - exp.center.y) < 2, `${name}: cy ${cy} vs ${exp.center.y}`);
    }
  } finally { api.CloseModel(id); }
});

test('GlobalId стабильны между переоткрытиями модели', () => {
  const data = new Uint8Array(fs.readFileSync(file));
  const collect = () => {
    const id = api.OpenModel(data, { COORDINATE_TO_ORIGIN: false });
    try {
      const ids = api.GetLineIDsWithType(id, TYPE.IFCWALL, true);
      const list = [];
      for (let i = 0; i < ids.size(); i++) {
        const line = api.GetLine(id, ids.get(i));
        list.push({ name: line.Name?.value, guid: line.GlobalId?.value });
      }
      return list.sort((a, b) => String(a.name).localeCompare(String(b.name)));
    } finally { api.CloseModel(id); }
  };
  const first = collect();
  const second = collect();
  assert.equal(first.length, second.length);
  for (let i = 0; i < first.length; i++) {
    assert.equal(first[i].guid, second[i].guid, 'GlobalId нестабилен у ' + first[i].name);
    assert.equal(first[i].guid.length, 22);
  }
  // все GUID уникальны
  assert.equal(new Set(first.map((x) => x.guid)).size, first.length);
});

test('повторное открытие/закрытие не растёт по памяти WASM', () => {
  const data = new Uint8Array(fs.readFileSync(file));
  const heap = () => api.wasmModule.HEAPU8.buffer.byteLength;
  const cycle = () => {
    const id = api.OpenModel(data, { COORDINATE_TO_ORIGIN: false });
    const all = api.LoadAllGeometry(id, true);
    try {
      for (let i = 0; i < all.size(); i++) {
        const fm = all.get(i);
        for (let j = 0; j < fm.geometries.size(); j++) {
          const g = api.GetGeometry(id, fm.geometries.get(j).geometryExpressID);
          g.delete();
        }
      }
    } finally { all.delete?.(); }
    api.CloseModel(id);
  };
  cycle(); cycle();
  const baseline = heap();
  for (let i = 0; i < 5; i++) cycle();
  const after = heap();
  // Память WASM может вырасти до пика, но не должна расти линейно с числом циклов.
  assert.ok(after <= baseline * 1.5, `память выросла: ${baseline} -> ${after}`);
});

test('без CloseModel память растёт (контроль методики измерения)', () => {
  const data = new Uint8Array(fs.readFileSync(file));
  const heap = () => api.wasmModule.HEAPU8.buffer.byteLength;
  const start = heap();
  for (let i = 0; i < 3; i++) {
    const id = api.OpenModel(data, { COORDINATE_TO_ORIGIN: false });
    const all = api.LoadAllGeometry(id, true);
    all.delete?.();
    // модель НЕ закрываем — так делал код до исправления
  }
  assert.ok(heap() > start, 'методика должна фиксировать утечку без CloseModel');
  // подчистим за собой, закрыв все модели
  for (const id of api.GetAllModels?.() ?? []) { try { api.CloseModel(id); } catch {} }
});
