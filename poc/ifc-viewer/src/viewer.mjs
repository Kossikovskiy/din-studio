// 3D-просмотрщик архитектурной модели и электротехнического слоя (Three.js).
// Работает в графическом пространстве web-ifc: метры, Y-up.
// ifcToGraphics()/graphicsToIfc() связывают его с «инженерными» IFC-мм.

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { ifcToGraphics, graphicsToIfc } from './geometry-math.mjs';
import { categoryMeta } from './ifc-types.mjs';

const CAT_COLOR = new THREE.Color();

function colorFor(category) {
  const meta = categoryMeta(category);
  return meta ? meta.color : 0x9aa0a6;
}

export class Viewer {
  constructor(container) {
    this.container = container;
    this.pointPickables = [];
    this.elementMeshes = new Map(); // productId -> THREE.Mesh[]
    this.pointMarkers = new Map();  // pointId -> Object3D
    this.selectedProductId = null;
    this.selectedPointId = null;
    this.activeStoreyId = undefined; // undefined = показать всё
    this.categoryVisible = { space: false }; // помещения по умолчанию скрыты (не заслоняют)
    this.points = [];

    this._initScene();
    this._initCameras();
    this._initControls();
    this._loop();
    this._bindResize();
  }

  _initScene() {
    const w = this.container.clientWidth || 800;
    const h = this.container.clientHeight || 600;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h);
    this.renderer.setClearColor(0x1b1f24, 1);
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(0x1b1f24, 60, 220);

    const hemi = new THREE.HemisphereLight(0xffffff, 0x40464d, 1.05);
    this.scene.add(hemi);
    const dir = new THREE.DirectionalLight(0xffffff, 1.7);
    dir.position.set(30, 60, 20);
    this.scene.add(dir);
    const dir2 = new THREE.DirectionalLight(0xdfe8ff, 0.5);
    dir2.position.set(-40, 30, -30);
    this.scene.add(dir2);

    this.grid = new THREE.GridHelper(120, 60, 0x3a4149, 0x2a2f35);
    this.grid.position.y = -0.25;
    this.scene.add(this.grid);

    this.modelGroup = new THREE.Group();
    this.scene.add(this.modelGroup);
    this.elecGroup = new THREE.Group();
    this.scene.add(this.elecGroup);
    this.cableGroup = new THREE.Group();
    this.scene.add(this.cableGroup);

    this.raycaster = new THREE.Raycaster();
    this.modelBounds = new THREE.Box3();
    this.modelCenter = new THREE.Vector3();
    this.modelSize = 10;
  }

  _initCameras() {
    const w = this.container.clientWidth || 800;
    const h = this.container.clientHeight || 600;
    this.aspect = w / h;
    this.perspCamera = new THREE.PerspectiveCamera(55, this.aspect, 0.05, 4000);
    const size = 12;
    this.orthoCamera = new THREE.OrthographicCamera(-size * this.aspect, size * this.aspect, size, -size, 0.05, 4000);
    this.camera = this.perspCamera;
    this.projection = 'persp';
    this.perspCamera.position.set(14, 12, 16);
    this.orthoCamera.position.copy(this.perspCamera.position);
  }

  _initControls() {
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.09;
    this.controls.target.set(4, 1.5, -3);
    this.controls.maxPolarAngle = Math.PI * 0.495;
    this.controls.update();
  }

  _bindResize() {
    this._onResize = () => this.resize();
    window.addEventListener('resize', this._onResize);
  }

  resize() {
    const w = this.container.clientWidth || 800;
    const h = this.container.clientHeight || 600;
    this.aspect = w / h;
    this.perspCamera.aspect = this.aspect;
    this.perspCamera.updateProjectionMatrix();
    const s = this.orthoCamera.top;
    this.orthoCamera.left = -s * this.aspect;
    this.orthoCamera.right = s * this.aspect;
    this.orthoCamera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  _loop() {
    const tick = () => {
      this._raf = requestAnimationFrame(tick);
      this.controls.update();
      this.renderer.render(this.scene, this.camera);
      this._frames = (this._frames || 0) + 1;
    };
    tick();
  }

  // ---- Загрузка модели ------------------------------------------------------
  setModel(model) {
    this.clearModel();
    this.model = model;
    this.elementMeshes.clear();

    for (const m of model.meshes) {
      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.BufferAttribute(m.positions, 3));
      if (m.normals && m.normals.length === m.positions.length) {
        geom.setAttribute('normal', new THREE.BufferAttribute(m.normals, 3));
      }
      if (m.indices && m.indices.length) geom.setIndex(new THREE.BufferAttribute(m.indices, 1));
      if (!m.normals || m.normals.length !== m.positions.length) geom.computeVertexNormals();

      const isSpace = m.category === 'space';
      const base = new THREE.Color(colorFor(m.category));
      // немного учитываем цвет модели, если он не белый
      const mat = new THREE.MeshStandardMaterial({
        color: base,
        roughness: 0.85,
        metalness: 0.02,
        transparent: isSpace || m.opacity < 1,
        opacity: isSpace ? 0.16 : Math.max(m.opacity, 0.55),
        depthWrite: !isSpace,
        side: THREE.DoubleSide,
        emissive: new THREE.Color(0x000000),
      });
      const mesh = new THREE.Mesh(geom, mat);
      mesh.userData = { productId: m.productId, category: m.category, isSpace };
      this.modelGroup.add(mesh);
      if (!this.elementMeshes.has(m.productId)) this.elementMeshes.set(m.productId, []);
      this.elementMeshes.get(m.productId).push(mesh);
    }

    this._computeBounds();
    this.fitView();
    this.applyStoreyFilter();
  }

  clearModel() {
    for (const child of [...this.modelGroup.children]) {
      this.modelGroup.remove(child);
      // Освобождаем геометрию и все материалы (в т.ч. карты/текстуры, если появятся).
      child.geometry?.dispose();
      const mats = Array.isArray(child.material) ? child.material : (child.material ? [child.material] : []);
      for (const mat of mats) {
        for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'alphaMap', 'aoMap']) {
          mat[key]?.dispose?.();
        }
        mat.dispose?.();
      }
    }
    this.elementMeshes.clear();
    this.selectedProductId = null;
    this.model = null;
  }

  // Диагностика ресурсов GPU/памяти (для тестов на утечки при переоткрытии).
  getResourceInfo() {
    const info = this.renderer.info;
    return {
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      programs: info.programs?.length ?? 0,
      modelMeshes: this.modelGroup.children.length,
      pointMarkers: this.elecGroup.children.length,
      cableLines: this.cableGroup.children.length,
      sceneChildren: this.scene.children.length,
    };
  }

  _computeBounds() {
    this.modelBounds = new THREE.Box3().setFromObject(this.modelGroup);
    if (this.modelBounds.isEmpty()) {
      this.modelBounds = new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(8, 3, 6));
    }
    this.modelBounds.getCenter(this.modelCenter);
    const size = new THREE.Vector3();
    this.modelBounds.getSize(size);
    this.modelSize = Math.max(size.x, size.y, size.z) || 10;
  }

  fitView() {
    const c = this.modelCenter;
    const size = this.modelSize;
    // Умеренный ракурс «три четверти», чуть выше середины — видно стены и окна.
    const pos = new THREE.Vector3(c.x + size * 1.05, c.y + size * 0.55, c.z + size * 1.2);
    this.camera.position.copy(pos);
    this.camera.up.set(0, 1, 0);
    this.controls.target.copy(c);
    if (this.camera.isOrthographicCamera) {
      const s = (size * 0.7);
      this.orthoCamera.top = s; this.orthoCamera.bottom = -s;
      this.orthoCamera.left = -s * this.aspect; this.orthoCamera.right = s * this.aspect;
      this.orthoCamera.zoom = 1; this.orthoCamera.updateProjectionMatrix();
    }
    this.controls.update();
    this.viewMode = 'iso';
  }

  // ---- Этажи ----------------------------------------------------------------
  setActiveStorey(storeyId) {
    this.activeStoreyId = storeyId ?? null;
    this.applyStoreyFilter();
  }

  applyStoreyFilter() {
    const st = this.activeStoreyId;
    const elById = new Map((this.model?.elements || []).map((e) => [e.id, e]));
    for (const [pid, meshes] of this.elementMeshes) {
      const el = elById.get(pid);
      const cat = el?.category || meshes[0]?.userData?.category;
      let visible = this.categoryVisible[cat] !== false;
      if (st != null && st !== 'all' && el) visible = visible && (el.storeyId === st);
      for (const mesh of meshes) mesh.visible = visible;
    }
  }

  setCategoryVisible(category, visible) {
    this.categoryVisible[category] = visible;
    this.applyStoreyFilter();
  }

  // ---- Выделение ------------------------------------------------------------
  selectElement(productId) {
    if (this.selectedProductId === productId) return;
    this._setEmissive(this.selectedProductId, 0x000000, 0);
    this.selectedProductId = productId;
    if (productId != null) this._setEmissive(productId, 0x2b6cff, 0.85);
  }

  _setEmissive(productId, color, intensity) {
    const meshes = this.elementMeshes.get(productId);
    if (!meshes) return;
    for (const m of meshes) {
      m.material.emissive.set(color);
      m.material.emissiveIntensity = intensity;
    }
  }

  // ---- Проекция и вид сверху ------------------------------------------------
  setProjection(kind) {
    if (kind === this.projection) return;
    const oldCam = this.camera;
    if (kind === 'ortho') {
      this.orthoCamera.position.copy(oldCam.position);
      this.orthoCamera.up.copy(oldCam.up);
      const dist = oldCam.position.distanceTo(this.controls.target);
      const s = dist * Math.tan((55 * Math.PI) / 180 / 2);
      this.orthoCamera.top = s; this.orthoCamera.bottom = -s;
      this.orthoCamera.left = -s * this.aspect; this.orthoCamera.right = s * this.aspect;
      this.orthoCamera.zoom = 1; this.orthoCamera.updateProjectionMatrix();
      this.camera = this.orthoCamera;
    } else {
      this.perspCamera.position.copy(oldCam.position);
      this.perspCamera.up.copy(oldCam.up);
      this.camera = this.perspCamera;
      this.perspCamera.updateProjectionMatrix();
    }
    this.controls.object = this.camera;
    this.controls.update();
    this.projection = kind;
  }

  toggleProjection() {
    this.setProjection(this.projection === 'persp' ? 'ortho' : 'persp');
    return this.projection;
  }

  setTopView() {
    // План: сверху, без плит/крыши, чтобы видеть стены и электроточки.
    this.categoryVisible.slab = false;
    this.categoryVisible.roof = false;
    this.applyStoreyFilter();
    const c = this.modelCenter;
    const d = this.modelSize * 1.4;
    this.camera.up.set(0, 0, -1);
    this.camera.position.set(c.x, c.y + d, c.z + 0.001);
    this.controls.target.set(c.x, c.y, c.z);
    if (this.camera.isOrthographicCamera) {
      const s = this.modelSize * 0.75;
      this.orthoCamera.top = s; this.orthoCamera.bottom = -s;
      this.orthoCamera.left = -s * this.aspect; this.orthoCamera.right = s * this.aspect;
      this.orthoCamera.updateProjectionMatrix();
    }
    this.controls.update();
    this.viewMode = 'top';
  }

  setIsoView() {
    this.categoryVisible.slab = true;
    this.categoryVisible.roof = true;
    this.applyStoreyFilter();
    this.viewMode = 'iso';
    this.fitView();
  }

  // ---- Raycast --------------------------------------------------------------
  pick(clientX, clientY) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.camera);

    // сначала электроточки (они мельче и важны)
    const pointHits = this.raycaster.intersectObjects(this.pointPickables, false);
    if (pointHits.length) {
      const h = pointHits[0];
      return { kind: 'point', pointId: h.object.userData.pointId, object: h.object };
    }
    const visibleMeshes = [];
    for (const meshes of this.elementMeshes.values()) for (const m of meshes) if (m.visible) visibleMeshes.push(m);
    const hits = this.raycaster.intersectObjects(visibleMeshes, false);
    if (!hits.length) return null;
    const h = hits[0];
    const ifcPoint = graphicsToIfc({ x: h.point.x, y: h.point.y, z: h.point.z });
    let normal = null;
    if (h.face) {
      const n = h.face.normal.clone().transformDirection(h.object.matrixWorld);
      normal = { x: n.x, y: n.y, z: n.z }; // в графическом пространстве
    }
    return {
      kind: 'element', productId: h.object.userData.productId, category: h.object.userData.category,
      graphic: { x: h.point.x, y: h.point.y, z: h.point.z }, ifcPoint, normal,
    };
  }

  // ---- Электроточки и кабели ------------------------------------------------
  setElectricalPoints(points) {
    for (const obj of [...this.elecGroup.children]) {
      this.elecGroup.remove(obj);
      obj.geometry?.dispose(); obj.material?.dispose?.();
    }
    this.pointPickables = [];
    this.pointMarkers.clear();
    this.points = points;
    for (const p of points) {
      const marker = this._makeMarker(p);
      const g = ifcToGraphics(p.position);
      marker.position.set(g.x, g.y, g.z);
      marker.userData = { pointId: p.id, type: p.type };
      this.elecGroup.add(marker);
      this.pointMarkers.set(p.id, marker);
      this.pointPickables.push(marker);
    }
    this.highlightPoint(this.selectedPointId);
  }

  _makeMarker(p) {
    const meta = categoryMeta(p.type);
    const color = meta ? meta.color : 0x2f7d32;
    let geo, s = 0.09;
    switch (p.type) {
      case 'socket': geo = new THREE.BoxGeometry(s, s * 1.2, s * 0.5); break;
      case 'switch': geo = new THREE.BoxGeometry(s * 0.9, s * 0.9, s * 0.4); break;
      case 'light': geo = new THREE.SphereGeometry(s * 0.7, 16, 12); break;
      case 'junction': geo = new THREE.BoxGeometry(s * 1.4, s * 1.4, s * 0.8); break;
      case 'panel': geo = new THREE.BoxGeometry(s * 2.2, s * 3.0, s * 0.9); break;
      default: geo = new THREE.BoxGeometry(s, s, s);
    }
    // Электроточки — поверх модели (overlay), как в CAD-слоях.
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.1, emissive: new THREE.Color(0x000000), depthTest: false, depthWrite: false });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 10;
    return mesh;
  }

  highlightPoint(pointId) {
    for (const [id, m] of this.pointMarkers) {
      const on = id === pointId;
      m.material.emissive.set(on ? 0xff5a1f : 0x000000);
      m.material.emissiveIntensity = on ? 1 : 0;
    }
    this.selectedPointId = pointId;
  }

  setCables(cables) {
    for (const obj of [...this.cableGroup.children]) {
      this.cableGroup.remove(obj);
      obj.geometry?.dispose(); obj.material?.dispose?.();
    }
    for (const c of cables) {
      if (!c.waypoints || c.waypoints.length < 2) continue;
      const pts = c.waypoints.map((w) => { const g = ifcToGraphics(w); return new THREE.Vector3(g.x, g.y, g.z); });
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const mat = new THREE.LineBasicMaterial({ color: c.type === 'lighting' ? 0xf2c200 : 0x33c7ff, depthTest: false, transparent: true, opacity: 0.95 });
      const line = new THREE.Line(geo, mat);
      line.renderOrder = 9;
      line.userData = { cableId: c.id, fromId: c.fromId, toId: c.toId };
      this.cableGroup.add(line);
    }
  }

  // Подсветка наведённой точки/элемента (hint при размещении)
  setHoverWorld(worldPoint) {
    if (!this._hover) {
      const geo = new THREE.SphereGeometry(0.08, 12, 10);
      const mat = new THREE.MeshBasicMaterial({ color: 0x33ff88 });
      this._hover = new THREE.Mesh(geo, mat);
      this._hover.visible = false;
      this.scene.add(this._hover);
    }
    if (!worldPoint) { this._hover.visible = false; return; }
    this._hover.position.set(worldPoint.x, worldPoint.y, worldPoint.z);
    this._hover.visible = true;
  }

  getFps() { const f = this._frames || 0; this._frames = 0; return f; }

  dispose() {
    cancelAnimationFrame(this._raf);
    window.removeEventListener('resize', this._onResize);
    this.clearModel();
    this.setElectricalPoints([]);
    this.setCables([]);
    if (this._hover) {
      this.scene.remove(this._hover);
      this._hover.geometry?.dispose();
      this._hover.material?.dispose?.();
      this._hover = null;
    }
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss?.();
    this.renderer.domElement?.remove();
  }
}
