import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Viewer, meshAlpha } from '../src/ifc/viewer.mjs';

// Регрессии REV-0001: прозрачность элементов, освобождение BatchedMesh и
// навигация WASD/QE только при зажатой ПКМ.

function triMesh(category, productId, opacity) {
  return {
    category,
    productId,
    opacity,
    positions: new Float32Array([0, 0, 0, 1000, 0, 0, 0, 1000, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    indices: new Uint32Array([0, 1, 2]),
  };
}

function stubViewer() {
  const v = Object.create(Viewer.prototype);
  v.modelGroup = new THREE.Group();
  v.modelBounds = new THREE.Box3();
  v.modelCenter = new THREE.Vector3();
  v._productIndex = new Map();
  v._productCategory = new Map();
  v._modelMaterials = [];
  v._batches = [];
  v._elById = null;
  v._hoverProductId = null;
  v.selectedProductId = null;
  v.fitView = () => {};
  v.applyStoreyFilter = () => {};
  return v;
}

test('meshAlpha: помещения 0.16, IFC-прозрачность не ниже 0.55, остальное непрозрачно', () => {
  assert.equal(meshAlpha('space', 1), 0.16);
  assert.equal(meshAlpha('space', 0.4), 0.16);
  assert.equal(meshAlpha('window', 0.2), 0.55);
  assert.equal(meshAlpha('window', 0.8), 0.8);
  assert.equal(meshAlpha('wall', 1), 1);
  assert.equal(meshAlpha('wall', undefined), 1);
  assert.equal(meshAlpha('wall', Number.NaN), 1);
});

test('setModel сохраняет прозрачность отдельных элементов через группы батчей', () => {
  const v = stubViewer();
  v.setModel({
    meshes: [
      triMesh('wall', 1, 1),
      triMesh('window', 2, 0.3),
      triMesh('space', 3, 1),
    ],
    elements: [],
  });

  assert.equal(v.modelGroup.children.length, 3);
  const byAlpha = new Map(v._batches.map((b) => [b.material.opacity, b.material]));
  const opaque = byAlpha.get(1);
  const semi = byAlpha.get(0.55);
  const space = byAlpha.get(0.16);
  assert.ok(opaque && semi && space, 'ожидались три группы прозрачности');
  assert.equal(opaque.transparent, false);
  assert.equal(opaque.depthWrite, true);
  assert.equal(semi.transparent, true);
  assert.equal(space.transparent, true);
  // Прозрачные батчи не должны писать глубину: иначе порядок батчей
  // (по центроиду) решает, какая прозрачная категория видна, и часть
  // геометрии исчезает. Регрессия REV-0001 №16.
  assert.equal(semi.depthWrite, false);
  assert.equal(space.depthWrite, false);
  assert.ok(v._batches.filter((b) => b.material.transparent).every((b) => b.material.depthWrite === false));
  assert.equal(v._productCategory.get(1), 'wall');
  assert.equal(v._productCategory.get(2), 'window');
  assert.equal(v._productCategory.get(3), 'space');
});

test('clearModel освобождает GPU-ресурсы BatchedMesh и сбрасывает ссылки', () => {
  const v = stubViewer();
  const mat = new THREE.MeshStandardMaterial();
  let materialDisposed = false;
  const originalDispose = mat.dispose.bind(mat);
  mat.dispose = () => { materialDisposed = true; originalDispose(); };

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3));
  geometry.setIndex(new THREE.BufferAttribute(new Uint32Array([0, 1, 2]), 1));
  const batch = new THREE.BatchedMesh(2, 12, 12, mat);
  const geomId = batch.addGeometry(geometry);
  const instId = batch.addInstance(geomId);
  batch.setMatrixAt(instId, new THREE.Matrix4());
  batch.setColorAt(instId, new THREE.Color(1, 1, 1));
  v.modelGroup.add(batch);
  v._batches = [batch];
  v._modelMaterials = [mat];
  v._elById = new Map([[1, { id: 1 }]]);
  v._productCategory.set(1, 'wall');
  v._hoverProductId = 1;
  v.model = { meshes: [] };

  v.clearModel();

  assert.equal(v.modelGroup.children.length, 0);
  assert.equal(batch._matricesTexture, null, 'матричная текстура должна быть освобождена');
  assert.equal(batch._indirectTexture, null, 'indirect-текстура должна быть освобождена');
  assert.equal(batch._colorsTexture, null, 'текстура цветов должна быть освобождена');
  assert.equal(materialDisposed, true);
  assert.equal(v._modelMaterials.length, 0);
  assert.equal(v._hoverProductId, null);
  assert.equal(v._elById, null);
  assert.equal(v._productCategory.size, 0);
  assert.equal(v.model, null);
});

test('WASD/QE игнорируются без ПКМ и при системных модификаторах', () => {
  const listeners = {};
  const originalWindow = globalThis.window;
  globalThis.window = { addEventListener: (type, fn) => { listeners[type] = fn; } };
  try {
    const v = Object.create(Viewer.prototype);
    v._nav = { forward: 0, right: 0, up: 0, boost: false };
    v._rightDown = false;
    v._resetNav = () => { v._nav.forward = 0; v._nav.right = 0; v._nav.up = 0; v._nav.boost = false; };
    v._initKeyboard();

    let prevented = 0;
    const event = (code, extra = {}) => ({
      code,
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      target: { tagName: 'BODY' },
      preventDefault() { prevented += 1; },
      ...extra,
    });

    listeners.keydown(event('KeyW'));
    assert.equal(v._nav.forward, 0, 'без ПКМ W не двигает камеру');
    assert.equal(prevented, 0);

    v._rightDown = true;
    listeners.keydown(event('KeyW'));
    assert.equal(v._nav.forward, 1);
    assert.equal(prevented, 1);

    v._nav.forward = 0;
    listeners.keydown(event('KeyS', { ctrlKey: true }));
    assert.equal(v._nav.forward, 0, 'Ctrl+S не должен включать движение');
    assert.equal(prevented, 1, 'Ctrl+S не должен подавляться навигацией');

    listeners.keydown(event('KeyE', { altKey: true }));
    assert.equal(v._nav.up, 0, 'Alt+E не должен включать движение');

    v._nav.forward = 1;
    v.releaseNavigation();
    assert.equal(v._rightDown, false);
    assert.equal(v._nav.forward, 0, 'после отпускания ПКМ накопленное движение сбрасывается');
  } finally {
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
  }
});

test('_applyNav не двигает камеру без зажатой ПКМ', () => {
  const v = Object.create(Viewer.prototype);
  v._rightDown = false;
  v._nav = { forward: 1, right: 1, up: 1, boost: false };
  v.camera = { position: { distanceTo() { throw new Error('камера сдвинулась без ПКМ'); } } };
  v.controls = { target: { distanceTo() { throw new Error('цель сдвинулась без ПКМ'); } } };
  assert.doesNotThrow(() => v._applyNav(0.016));
});
