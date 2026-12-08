import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createElectricalState, addPoint, nextId, removePoint, updatePoint,
  buildCables, computeSpecification, exportElectricalData, importElectricalData,
  POINT_TYPES,
} from '../src/electrical.mjs';

function makeState() {
  return createElectricalState({ modelName: 'house.ifc', schema: 'IFC4' });
}

test('стабильные последовательные ID по типам', () => {
  const s = makeState();
  const a = addPoint(s, { type: 'socket', position: { x: 1000, y: 200, z: 300 } });
  const b = addPoint(s, { type: 'socket', position: { x: 2000, y: 200, z: 300 } });
  const c = addPoint(s, { type: 'switch', position: { x: 1500, y: 200, z: 900 } });
  assert.equal(a.id, 'SOCK-0001');
  assert.equal(b.id, 'SOCK-0002');
  assert.equal(c.id, 'SW-0001');
});

test('дубликат ID запрещён', () => {
  const s = makeState();
  addPoint(s, { id: 'SOCK-0001', type: 'socket', position: { x: 0, y: 0, z: 300 } });
  assert.throws(() => addPoint(s, { id: 'SOCK-0001', type: 'socket', position: { x: 1, y: 1, z: 1 } }));
});

test('некорректные координаты отклоняются', () => {
  const s = makeState();
  assert.throws(() => addPoint(s, { type: 'socket', position: { x: NaN, y: 0, z: 0 } }));
});

test('вложенная привязка к стене сохраняется', () => {
  const s = makeState();
  const p = addPoint(s, {
    type: 'socket', position: { x: 2000, y: 200, z: 300 }, elementId: 42, elementGlobalId: 'ABC',
    elementCategory: 'wall', heightFromFloorMm: 300,
    wall: { axis: 'x', alongMm: 2000, offsetMm: 100, distanceToCornerAMm: 2000, distanceToCornerBMm: 6000, nearestCorner: 'A', nearestCornerDistanceMm: 2000 },
  });
  assert.equal(p.wall.nearestCorner, 'A');
  assert.equal(p.elementId, 42);
});

test('buildCables подключает точки к щиту и коробке', () => {
  const s = makeState();
  const panel = addPoint(s, { type: 'panel', position: { x: 500, y: 500, z: 1600 } });
  const jb = addPoint(s, { type: 'junction', position: { x: 4000, y: 3000, z: 2300 } });
  addPoint(s, { type: 'socket', position: { x: 4200, y: 3000, z: 300 } });
  addPoint(s, { type: 'light', position: { x: 3800, y: 2800, z: 2500 } });
  const cables = buildCables(s, { cableHeightMm: 2300, slackPercent: 10 });
  assert.equal(cables.length, 3); // jb->panel, socket->jb, light->jb
  for (const c of cables) {
    assert.ok(c.lengthMm > 0);
    assert.ok(c.withSlackMm >= c.lengthMm);
    assert.equal(c.waypoints.length, 5);
    assert.ok(c.id.startsWith('CBL-'));
  }
  // socket и light подключены к коробке
  const socketCable = cables.find((c) => c.toId === jb.id || c.fromId === jb.id);
  assert.ok(socketCable);
});

test('спецификация считает точки и длины', () => {
  const s = makeState();
  addPoint(s, { type: 'panel', position: { x: 0, y: 0, z: 1600 } });
  addPoint(s, { type: 'socket', position: { x: 2000, y: 200, z: 300 } });
  addPoint(s, { type: 'socket', position: { x: 3000, y: 200, z: 300 } });
  addPoint(s, { type: 'switch', position: { x: 1500, y: 200, z: 900 } });
  buildCables(s);
  const spec = computeSpecification(s);
  assert.equal(spec.totals.points, 4);
  const sock = spec.points.find((p) => p.type === 'socket');
  assert.equal(sock.count, 2);
  assert.equal(spec.totals.cables, 3);
  assert.ok(spec.totals.cableLengthMm > 0);
});

test('экспорт/импорт сохраняет точки и ID', () => {
  const s = makeState();
  addPoint(s, { type: 'panel', position: { x: 0, y: 0, z: 1600 } });
  addPoint(s, { type: 'socket', position: { x: 2000, y: 200, z: 300 } });
  addPoint(s, { type: 'light', position: { x: 4000, y: 3000, z: 2500 } });
  buildCables(s);
  const json = JSON.parse(JSON.stringify(exportElectricalData(s)));
  const restored = importElectricalData(json);
  assert.deepEqual(restored.points.map((p) => p.id), s.points.map((p) => p.id));
  assert.deepEqual(restored.points.map((p) => p.position), s.points.map((p) => p.position));
  assert.equal(restored.cables.length, s.cables.length);
  // счётчики восстановлены — новый id продолжает нумерацию
  const nid = nextId(restored, 'socket');
  assert.equal(nid, 'SOCK-0002');
});

test('импорт отклоняет неверные единицы и формат', () => {
  assert.throws(() => importElectricalData({ format: 'x', units: 'mm', points: [] }));
  assert.throws(() => importElectricalData({ format: 'din-studio-electrical', units: 'm', points: [] }));
});

test('удаление точки удаляет связанные кабели', () => {
  const s = makeState();
  const p1 = addPoint(s, { type: 'panel', position: { x: 0, y: 0, z: 1600 } });
  addPoint(s, { type: 'socket', position: { x: 2000, y: 200, z: 300 } });
  buildCables(s);
  assert.ok(s.cables.length >= 1);
  removePoint(s, p1.id);
  assert.ok(s.cables.every((c) => c.fromId !== p1.id && c.toId !== p1.id));
});

test('POINT_TYPES содержит все нужные типы', () => {
  for (const k of ['socket', 'switch', 'light', 'junction', 'panel']) assert.ok(POINT_TYPES[k]);
});

// ---------------------------------------------------------------------------
// Регрессия по ревью: недоверенный electrical.json, лимиты, межэтажная
// трассировка и пересчёт длин из геометрии (длины из файла не принимаются).
// ---------------------------------------------------------------------------
import { LIMITS } from '../src/sanitize.mjs';

function validExport(extra = {}) {
  const s = makeState();
  addPoint(s, { type: 'panel', position: { x: 0, y: 0, z: 1600 } });
  addPoint(s, { type: 'socket', position: { x: 2000, y: 200, z: 300 } });
  buildCables(s);
  return { ...JSON.parse(JSON.stringify(exportElectricalData(s))), ...extra };
}

test('импорт отклоняет некорректные координаты', () => {
  const base = validExport();
  for (const bad of [{ x: NaN, y: 0, z: 0 }, { x: Infinity, y: 0, z: 0 }, { x: '1', y: 0, z: 0 }, { x: 1e12, y: 0, z: 0 }]) {
    const data = JSON.parse(JSON.stringify(base));
    data.points[0].position = bad;
    assert.throws(() => importElectricalData(data), (e) => e.code === 'BAD_COORD', JSON.stringify(bad));
  }
});

test('импорт отклоняет подозрительные ID', () => {
  const data = validExport();
  data.points[0].id = '<img src=x onerror=alert(1)>';
  assert.throws(() => importElectricalData(data), (e) => e.code === 'BAD_POINT_ID');
});

test('импорт отклоняет кабель со ссылкой на несуществующую точку', () => {
  const data = validExport();
  data.cables[0].toId = 'SOCK-9999';
  assert.throws(() => importElectricalData(data), (e) => e.code === 'BAD_CABLE_REF');
});

test('импорт отклоняет кабель с битой трассой', () => {
  const one = validExport();
  one.cables[0].waypoints = [{ x: 0, y: 0, z: 0 }];
  assert.throws(() => importElectricalData(one), (e) => e.code === 'BAD_CABLE_PATH');
  const two = validExport();
  two.cables[0].waypoints[1] = { x: NaN, y: 0, z: 0 };
  assert.throws(() => importElectricalData(two), (e) => e.code === 'BAD_CABLE_PATH');
});

test('длины кабеля пересчитываются из трассы, а не берутся из файла', () => {
  const data = validExport();
  // Подделываем длину: файл утверждает 1 мм, реальная трасса длиннее.
  data.cables[0].lengthMm = 1;
  data.cables[0].withSlackMm = 1;
  const st = importElectricalData(data);
  assert.ok(st.cables[0].lengthMm > 1, 'длина должна быть пересчитана');
  assert.ok(Math.abs(st.cables[0].lengthMm - data.cables[0].waypoints.reduce((acc, w, i, arr) => (
    i === 0 ? 0 : acc + Math.hypot(w.x - arr[i - 1].x, w.y - arr[i - 1].y, w.z - arr[i - 1].z)
  ), 0)) < 2);
});

test('импорт ограничивает количество точек', () => {
  const data = validExport();
  data.points = new Array(LIMITS.maxPoints + 1).fill(null).map((_, i) => ({
    id: `SOCK-${String(i + 1).padStart(4, '0')}`, type: 'socket', position: { x: i, y: 0, z: 300 },
  }));
  assert.throws(() => importElectricalData(data), (e) => e.code === 'TOO_MANY_POINTS');
});

test('импорт ограничивает количество кабелей', () => {
  const data = validExport();
  data.cables = new Array(LIMITS.maxCables + 1).fill(null).map((_, i) => ({ ...data.cables[0], id: `CBL-${i}` }));
  assert.throws(() => importElectricalData(data), (e) => e.code === 'TOO_MANY_CABLES');
});

test('HTML в подписи сохраняется как текст (не исполняется)', () => {
  const data = validExport();
  data.points[0].label = '<img src=x onerror=window.__xss=1>';
  const st = importElectricalData(data);
  assert.equal(st.points[0].label, '<img src=x onerror=window.__xss=1>');
  // при экспорте строка остаётся данными, а не разметкой
  const out = exportElectricalData(st);
  assert.equal(out.points[0].label, '<img src=x onerror=window.__xss=1>');
});

test('некорректный GlobalId не сохраняется как ссылка', () => {
  const data = validExport();
  data.points[0].elementGlobalId = '<script>alert(1)</script>';
  const st = importElectricalData(data);
  assert.equal(st.points[0].elementGlobalId, null);
});

test('межэтажная трасса: стояк и пометка throughSlab', () => {
  const s = makeState();
  const panel = addPoint(s, { type: 'panel', position: { x: 1000, y: 1000, z: 1600 }, storeyId: 1 });
  const up = addPoint(s, { type: 'socket', position: { x: 4000, y: 3000, z: 3300 }, storeyId: 2 });
  const cables = buildCables(s, { cableHeightMm: 2300, slackPercent: 0, storeyElevations: { 1: 0, 2: 3000 } });
  assert.equal(cables.length, 1);
  const c = cables[0];
  assert.equal(c.interStorey, true);
  assert.equal(c.throughSlab, true);
  assert.equal(c.riserMm, 3000);
  // От розетки 2-го этажа (z=3300) вверх до 3000+2300=5300 = 2000,
  // по плану hypot(3000,2000) ≈ 3605.6, стояк 5300→2300 = 3000,
  // вниз до щита 2300→1600 = 700. Итого ≈ 9305.6.
  assert.equal(c.lengthMm, Math.round(2000 + Math.hypot(3000, 2000) + 3000 + 700));
  assert.equal(c.fromId, up.id);
  assert.equal(c.toId, panel.id);
});

test('трасса на этаже считается от пола этажа', () => {
  const s = makeState();
  addPoint(s, { type: 'panel', position: { x: 0, y: 0, z: 3300 }, storeyId: 2 });
  addPoint(s, { type: 'socket', position: { x: 2000, y: 0, z: 3300 }, storeyId: 2 });
  const cables = buildCables(s, { cableHeightMm: 2300, storeyElevations: { 2: 3000 } });
  assert.equal(cables[0].interStorey, false);
  // кабель на отметке 3000+2300=5300, а не 2300
  assert.equal(cables[0].waypoints[1].z, 5300);
});

test('неизвестная отметка этажа: участок пропускается с причиной', () => {
  const s = makeState();
  addPoint(s, { type: 'panel', position: { x: 0, y: 0, z: 1600 }, storeyId: 99 });
  addPoint(s, { type: 'socket', position: { x: 2000, y: 0, z: 300 }, storeyId: 99 });
  const cables = buildCables(s, { cableHeightMm: 2300, storeyElevations: { 1: 0 } });
  assert.equal(cables.length, 0);
  assert.equal(s.routing.skipped.length, 1);
  assert.equal(s.routing.skipped[0].reason, 'UNKNOWN_STOREY_ELEVATION');
  const spec = computeSpecification(s);
  assert.equal(spec.totals.skippedCables, 1);
});

test('спецификация разделяет межэтажные участки', () => {
  const s = makeState();
  addPoint(s, { type: 'panel', position: { x: 0, y: 0, z: 1600 }, storeyId: 1 });
  addPoint(s, { type: 'socket', position: { x: 2000, y: 0, z: 300 }, storeyId: 1 });
  addPoint(s, { type: 'socket', position: { x: 2000, y: 0, z: 3300 }, storeyId: 2 });
  buildCables(s, { cableHeightMm: 2300, storeyElevations: { 1: 0, 2: 3000 } });
  const spec = computeSpecification(s);
  assert.equal(spec.totals.cables, 2);
  assert.equal(spec.totals.interStoreyCables, 1);
  assert.ok(spec.totals.interStoreyLengthMm > 0);
});
