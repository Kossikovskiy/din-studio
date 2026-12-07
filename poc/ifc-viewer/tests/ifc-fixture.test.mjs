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
