import { test } from 'node:test';
import assert from 'node:assert/strict';
import { categoryFromTypeName, TYPE, CATEGORIES } from '../src/ifc-types.mjs';
import {
  packElectricalAsDinprojEntries, readElectricalFromDinprojEntries,
  DINPROJ_ELECTRICAL_PATH, DINPROJ_MANIFEST_PATH,
} from '../src/dinproj-compat.mjs';
import { createElectricalState, addPoint, buildCables, exportElectricalData } from '../src/electrical.mjs';

test('categoryFromTypeName распознаёт подтипы', () => {
  assert.equal(categoryFromTypeName('IFCWALLSTANDARDCASE'), 'wall');
  assert.equal(categoryFromTypeName('IFCSLABSTANDARDCASE'), 'slab');
  assert.equal(categoryFromTypeName('IFCWINDOW'), 'window');
  assert.equal(categoryFromTypeName('IFCDOORSTANDARDCASE'), 'door');
  assert.equal(categoryFromTypeName('IFCSPACE'), 'space');
  assert.equal(categoryFromTypeName('IFCROOF'), 'roof');
  assert.equal(categoryFromTypeName('IFCFURNISHINGELEMENT'), null);
});

test('категории покрывают базовые типы', () => {
  assert.ok(CATEGORIES.some((c) => c.baseType === TYPE.IFCWALL));
  assert.ok(CATEGORIES.some((c) => c.baseType === TYPE.IFCSPACE));
});

function sampleElectrical() {
  const s = createElectricalState({ modelName: 'house.ifc', schema: 'IFC4' });
  addPoint(s, { type: 'panel', position: { x: 0, y: 0, z: 1600 } });
  addPoint(s, { type: 'socket', position: { x: 2000, y: 200, z: 300 } });
  buildCables(s);
  return JSON.parse(JSON.stringify(exportElectricalData(s)));
}

test('DINPROJ: электро-данные ложатся в electrical/ с manifest', () => {
  const data = sampleElectrical();
  const entries = packElectricalAsDinprojEntries(data);
  assert.ok(entries[DINPROJ_MANIFEST_PATH]);
  assert.ok(entries[DINPROJ_ELECTRICAL_PATH]);
  assert.equal(entries[DINPROJ_MANIFEST_PATH].format, 'din-studio-dinproj');
  assert.equal(entries[DINPROJ_MANIFEST_PATH].electrical.file, DINPROJ_ELECTRICAL_PATH);
  assert.equal(entries[DINPROJ_MANIFEST_PATH].electrical.units, 'mm');
});

test('DINPROJ: чтение обратно восстанавливает точки', () => {
  const data = sampleElectrical();
  const entries = packElectricalAsDinprojEntries(data);
  const restored = readElectricalFromDinprojEntries(entries);
  assert.deepEqual(restored.points.map((p) => p.id), data.points.map((p) => p.id));
});

test('DINPROJ: отклоняет чужой контейнер', () => {
  assert.throws(() => readElectricalFromDinprojEntries({ 'manifest.json': { format: 'other' } }));
});
