// Ручные кабельные связи должны переживать экспорт/импорт (восстановление сессии
// при переключении пространств), а авторасчёт — не помечаться как ручной.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addPoint,
  createElectricalState,
  exportElectricalData,
  importElectricalData,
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
