// Ручные кабельные связи должны переживать экспорт/импорт (восстановление сессии
// при переключении пространств), а авторасчёт — не помечаться как ручной.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addPoint,
  buildCables,
  createElectricalState,
  exportElectricalData,
  importElectricalData,
  nextCableId,
} from '../src/ifc/electrical.mjs';

function stateWithCable(manual) {
  const state = createElectricalState({ modelName: 'fixture.ifc', schema: 'IFC4' });
  const a = addPoint(state, { type: 'socket', position: { x: 0, y: 0, z: 0 }, heightFromFloorMm: 300 });
  const b = addPoint(state, { type: 'switch', position: { x: 2000, y: 0, z: 0 }, heightFromFloorMm: 300 });
  const cable = {
    id: 'CAB-0001',
    fromId: a.id,
    toId: b.id,
    type: 'power',
    interStorey: false,
    throughSlab: false,
    riserMm: 0,
    lengthMm: 2000,
    slackPercent: 10,
    withSlackMm: 2200,
    waypoints: [
      { x: 0, y: 0, z: 300 },
      { x: 0, y: 0, z: 2300 },
      { x: 2000, y: 0, z: 2300 },
      { x: 2000, y: 0, z: 300 },
    ],
  };
  if (manual) cable.manual = true;
  state.cables.push(cable);
  return { state, ids: [a.id, b.id] };
}

test('manual cable survives electrical JSON roundtrip (space switch restore)', () => {
  const { state, ids } = stateWithCable(true);
  const exported = exportElectricalData(state);
  assert.equal(exported.cables.length, 1);
  assert.equal(exported.cables[0].manual, true);

  const imported = importElectricalData(exported);
  assert.equal(imported.points.length, 2);
  assert.equal(imported.cables.length, 1);
  assert.equal(imported.cables[0].manual, true);
  assert.deepEqual([imported.cables[0].fromId, imported.cables[0].toId], ids);
  // Импорт пересчитывает длину по waypoints — проверяем, что маршрут сохранён.
  assert.ok(imported.cables[0].lengthMm > 0);
  assert.equal(imported.cables[0].waypoints.length, 4);
});

test('auto-routed cable is not marked manual and stays non-manual after roundtrip', () => {
  const { state } = stateWithCable(false);
  const exported = exportElectricalData(state);
  assert.equal(exported.cables[0].manual, false);
  const imported = importElectricalData(exported);
  assert.equal(imported.cables[0].manual, false);
});

test('foreign electrical JSON without manual flag is treated as auto', () => {
  const { state } = stateWithCable(true);
  const exported = exportElectricalData(state);
  delete exported.cables[0].manual;
  const imported = importElectricalData(exported);
  assert.equal(imported.cables[0].manual, false);
});

function routableState() {
  const state = createElectricalState({ modelName: 'fixture.ifc', schema: 'IFC4' });
  const panel = addPoint(state, { type: 'panel', position: { x: 0, y: 0, z: 0 }, heightFromFloorMm: 1500 });
  const socket = addPoint(state, { type: 'socket', position: { x: 3000, y: 0, z: 0 }, heightFromFloorMm: 300 });
  return { state, panel, socket };
}

function manualCable(id, fromId, toId) {
  return {
    id,
    fromId,
    toId,
    type: 'power',
    interStorey: false,
    throughSlab: false,
    riserMm: 0,
    lengthMm: 3000,
    slackPercent: 10,
    withSlackMm: 3300,
    waypoints: [],
    manual: true,
  };
}

test('nextCableId продолжает максимальный номер и не зависит от префикса', () => {
  assert.equal(nextCableId([]), 'CBL-0001');
  assert.equal(nextCableId([{ id: 'CBL-0001' }, { id: 'CBL-0010' }]), 'CBL-0011');
  assert.equal(nextCableId([{ id: 'CAB-0003' }, { id: 'x' }]), 'CBL-0001');
});

test('buildCables сохраняет ручные кабели и не создаёт дубликат пары', () => {
  const { state, panel, socket } = routableState();
  const manual = manualCable('CBL-0001', socket.id, panel.id);
  state.cables = [manual];

  const cables = buildCables(state);

  assert.equal(cables.length, 1);
  assert.equal(cables[0], manual, 'ручной кабель должен сохраниться как есть');
  assert.equal(cables[0].manual, true);
});

test('авто-нумерация не конфликтует с ручными ID и идемпотентна', () => {
  const { state, panel, socket } = routableState();
  const socket2 = addPoint(state, { type: 'socket', position: { x: 6000, y: 0, z: 0 }, heightFromFloorMm: 300 });
  state.cables = [manualCable('CBL-0002', panel.id, socket.id)];

  const first = buildCables(state);
  const ids = first.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length, 'ID кабелей должны быть уникальны');
  assert.equal(first.filter((c) => c.manual).length, 1);
  const autos = first.filter((c) => !c.manual);
  assert.deepEqual(autos.map((c) => c.id), ['CBL-0003']);
  assert.ok(autos.every((c) => c.fromId === socket2.id || c.toId === socket2.id));

  const second = buildCables(state);
  assert.deepEqual(second.map((c) => c.id), ids, 'повторный расчёт не должен менять ID');
});

test('авто-кабели без ручных связей нумеруются с CBL-0001 и пересчитываются стабильно', () => {
  const { state } = routableState();
  const first = buildCables(state).map((c) => c.id);
  assert.deepEqual(first, ['CBL-0001']);
  const second = buildCables(state).map((c) => c.id);
  assert.deepEqual(second, first);
});
