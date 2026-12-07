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
