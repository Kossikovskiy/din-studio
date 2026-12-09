import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CATEGORIES, TYPE, SURFACE_CATEGORIES, categoryFromTypeName, categoryMeta,
} from '../src/ifc/ifc-types.mjs';

test('IFC4 каркасные элементы распознаются как категории модели', () => {
  const cases = {
    IFCCOVERING: 'covering',
    IFCCOVERINGTYPE: 'covering',
    IFCMEMBER: 'member',
    IFCPLATE: 'plate',
    IFCBUILDINGELEMENTPROXY: 'proxy',
    IFCCURTAINWALL: 'curtainwall',
    IFCRAILING: 'railing',
    IFCSTAIRFLIGHT: 'stair',
    IFCFOOTING: 'footing',
    IFCRAMP: 'ramp',
    IFCRAMPFLIGHT: 'ramp',
    IFCSHADINGDEVICE: 'shading',
    IFCFURNISHINGELEMENT: 'furniture',
    IFCELEMENTASSEMBLY: 'assembly',
  };
  for (const [name, expected] of Object.entries(cases)) {
    assert.equal(categoryFromTypeName(name), expected, name);
  }
});

test('стены/перекрытия/крыша не регрессируют', () => {
  assert.equal(categoryFromTypeName('IFCWALLSTANDARDCASE'), 'wall');
  assert.equal(categoryFromTypeName('IFCSLAB'), 'slab');
  assert.equal(categoryFromTypeName('IFCROOF'), 'roof');
  assert.equal(categoryFromTypeName('IFCSPACE'), 'space');
  assert.equal(categoryFromTypeName('IFCUNKNOWN'), null);
});

test('у каждой категории есть ключ, подпись и числовой baseType', () => {
  const keys = new Set();
  for (const c of CATEGORIES) {
    assert.ok(c.key && !keys.has(c.key), `duplicate/missing key: ${c.key}`);
    keys.add(c.key);
    assert.ok(c.label.length > 0);
    assert.ok(Number.isFinite(c.baseType));
    assert.match(c.color.toString(16), /^[0-9a-f]{6}$/);
  }
  assert.ok(keys.has('covering'));
  assert.ok(keys.has('member'));
  assert.ok(keys.has('plate'));
  assert.ok(keys.has('proxy'));
});

test('для всех типов каркаса определены коды web-ifc', () => {
  const required = [
    'IFCCOVERING', 'IFCMEMBER', 'IFCPLATE', 'IFCRAILING', 'IFCCURTAINWALL',
    'IFCFOOTING', 'IFCRAMP', 'IFCSHADINGDEVICE', 'IFCFURNISHINGELEMENT',
    'IFCELEMENTASSEMBLY', 'IFCBUILDINGELEMENTPROXY', 'IFCSTAIRFLIGHT',
  ];
  for (const name of required) assert.ok(Number.isFinite(TYPE[name]), name);
});

test('поверхности для электроточек включают каркасные оболочки', () => {
  for (const key of ['wall', 'slab', 'roof', 'covering', 'member', 'plate', 'curtainwall', 'proxy']) {
    assert.ok(SURFACE_CATEGORIES.has(key), key);
  }
  for (const key of SURFACE_CATEGORIES) assert.ok(categoryMeta(key), key);
});
