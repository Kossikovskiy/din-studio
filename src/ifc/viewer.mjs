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

// Итоговая прозрачность элемента: помещения почти невидимы (0.16), элементы
// с IFC-прозрачностью показываются полупрозрачными, но не «стеклянными»
// (нижняя граница 0.55 — как было до перехода на BatchedMesh).
export function meshAlpha(category, opacity) {
  if (category === 'space') return 0.16;
  const value = Number.isFinite(opacity) ? opacity : 1;
  return value < 1 ? Math.max(value, 0.55) : 1;
}

// Электроточки не входят в CATEGORIES (это не IFC-классы), поэтому цвета
// задаются здесь явно — иначе все маркеры были бы одного цвета.
function isTypingTarget(target) {
  if (!target) return false;
  const tag = String(target.tagName || '').toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable;
}

const POINT_COLORS = {
  socket: 0x49c6e5,
  switch: 0x9bd05a,
  light: 0xf2c200,
  junction: 0xb48cff,
  panel: 0xff8a5c,
};

export class Viewer {
  constructor(container) {
    this.container = container;
    this.pointPickables = [];
    this._productIndex = new Map(); // productId -> [{ batch, instId, category }]
    this._productCategory = new Map(); // productId -> category
    this._elById = null; // id -> element, строится в setModel для фильтра по этажу
    this._batches = [];
    this.pointMarkers = new Map();  // pointId -> Object3D
    this.selectedProductId = null;
    this.selectedPointId = null;
    this.activeStoreyId = undefined; // undefined = показать всё
    this.categoryVisible = { space: false }; // помещения по умолчанию скрыты (не заслоняют)
    this.points = [];
    this.viewMode = 'iso';
    this._planMode = false;
    this._clipPlane = null;
    this._fps = 0;
    this._rightDown = false;
    this._nav = { forward: 0, right: 0, up: 0, boost: false };
    this._modelMaterials = [];
    this._hoverProductId = null;

    this._initScene();
    this._initCameras();
    this._initControls();
    this._initKeyboard();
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
    this.controls.screenSpacePanning = true;
    this.controls.zoomToCursor = true;
    this.controls.minDistance = 0.2;
    this.controls.maxDistance = 2000;
    this.controls.target.set(4, 1.5, -3);
    this.controls.maxPolarAngle = Math.PI * 0.495;
    this._applyMouseButtons();
    this.controls.update();

    // ПКМ нужен для WASD-навигации и панорамирования, поэтому контекстное меню
    // на canvas подавляем.
    this._onContextMenu = (e) => e.preventDefault();
    this.renderer.domElement.addEventListener('contextmenu', this._onContextMenu);
    this._onPointerDown = (e) => { if (e.button === 2) this._rightDown = true; };
    // При отпускании ПКМ сбрасываем и накопленное движение: keyup может не
    // прийти (например, окно потеряло фокус), и камера не должна «уезжать».
    this._onPointerUp = (e) => {
      if (e.button !== 2) return;
      this.releaseNavigation();
    };
    this._onBlur = () => this.releaseNavigation();
    this.renderer.domElement.addEventListener('pointerdown', this._onPointerDown);
    window.addEventListener('pointerup', this._onPointerUp);
    window.addEventListener('blur', this._onBlur);
  }

  // В режиме инструмента ЛКМ принадлежит инструменту, орбита — на средней
  // кнопке; в режиме выбора ЛКМ вращает сцену.
  _applyMouseButtons() {
    if (!this.controls) return;
    const toolActive = !!this.toolMode;
    this.controls.mouseButtons = {
      LEFT: toolActive ? null : THREE.MOUSE.ROTATE,
      MIDDLE: THREE.MOUSE.ROTATE,
      RIGHT: THREE.MOUSE.PAN,
    };
  }

  _initKeyboard() {
    this._onKeyDown = (e) => {
      if (isTypingTarget(e.target)) return;
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
        this._nav.boost = true;
        return;
      }
      // WASD/QE работают как навигация только при зажатой ПКМ: без неё это
      // обычные клавиши, а системные сочетания (Ctrl+W, Ctrl+S, Alt+...) не
      // должны ни двигать камеру, ни подавляться.
      if (!this._rightDown || e.ctrlKey || e.metaKey || e.altKey) return;
      switch (e.code) {
        case 'KeyW': this._nav.forward = 1; break;
        case 'KeyS': this._nav.forward = -1; break;
        case 'KeyD': this._nav.right = 1; break;
        case 'KeyA': this._nav.right = -1; break;
        case 'KeyE': this._nav.up = 1; break;
        case 'KeyQ': this._nav.up = -1; break;
        default: return;
      }
      e.preventDefault();
    };
    this._onKeyUp = (e) => {
      switch (e.code) {
        case 'KeyW': case 'KeyS': this._nav.forward = 0; break;
        case 'KeyD': case 'KeyA': this._nav.right = 0; break;
        case 'KeyE': case 'KeyQ': this._nav.up = 0; break;
        case 'ShiftLeft': case 'ShiftRight': this._nav.boost = false; break;
        default: break;
      }
    };
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
  }

  _resetNav() {
    this._nav.forward = 0;
    this._nav.right = 0;
    this._nav.up = 0;
    this._nav.boost = false;
  }

  // Отпускание ПКМ/потеря фокуса: движение камеры прекращается сразу, даже
  // если keyup не пришёл.
  releaseNavigation() {
    this._rightDown = false;
    this._resetNav();
  }

  setToolMode(toolMode) {
    this.toolMode = !!toolMode;
    this._applyMouseButtons();
    this.renderer.domElement.style.cursor = this.toolMode ? 'crosshair' : '';
  }

  _bindResize() {
    this._onResize = () => this.resize();
    window.addEventListener('resize', this._onResize);
    if (typeof ResizeObserver !== 'undefined') {
      this._resizeObserver = new ResizeObserver(() => this.resize());
      this._resizeObserver.observe(this.container);
    }
  }

  resize() {
    const w = this.container.clientWidth || 800;
    const h = this.container.clientHeight || 600;
    if (w <= 0 || h <= 0) return;
    this.aspect = w / h;
    this.perspCamera.aspect = this.aspect;
    this.perspCamera.updateProjectionMatrix();
    const s = this.orthoCamera.top;
    this.orthoCamera.left = -s * this.aspect;
    this.orthoCamera.right = s * this.aspect;
    this.orthoCamera.updateProjectionMatrix();
    // updateStyle=true: иначе inline width/height остаются от первого setSize
    // в конструкторе и canvas не растягивается на всю 3D-область при resize.
    this.renderer.setSize(w, h);
  }

  _loop() {
    let last = performance.now();
    let fpsAt = last;
    let frames = 0;
    const tick = (now) => {
      this._raf = requestAnimationFrame(tick);
      const dt = Math.min((now - last) / 1000, 0.1);
      last = now;
      this._applyNav(dt);
      this.controls.update();
      this.renderer.render(this.scene, this.camera);
      frames++;
      if (now - fpsAt >= 500) {
        this._fps = (frames * 1000) / (now - fpsAt);
        frames = 0;
        fpsAt = now;
      }
    };
    this._raf = requestAnimationFrame(tick);
  }

  _applyNav(dt) {
    const n = this._nav;
    // Навигация начинается только с зажатой ПКМ; Ctrl+W/S и прочие сочетания
    // не должны двигать камеру.
    if (!this._rightDown) return;
    if (!n.forward && !n.right && !n.up) return;
    const dist = this.camera.position.distanceTo(this.controls.target);
    const speed = Math.max(0.8, Math.min(dist * 1.2, 18)) * (n.boost ? 4 : 1) * dt;
    const forward = new THREE.Vector3();
    this.camera.getWorldDirection(forward);
    forward.y = 0;
    if (forward.lengthSq() < 1e-6) forward.set(0, 0, -1);
    forward.normalize();
    const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
    const move = new THREE.Vector3()
      .addScaledVector(forward, n.forward * speed)
      .addScaledVector(right, n.right * speed);
    move.y += n.up * speed;
    this.camera.position.add(move);
    this.controls.target.add(move);
    this.controls.update();
  }

  // ---- Загрузка модели ------------------------------------------------------
  setModel(model) {
    this.clearModel();
    this.model = model;
    this._productIndex.clear();
    this._productCategory.clear();
    this._batches = [];
    this._modelMaterials = [];

    const groups = new Map();
    for (const m of model.meshes) {
      // Прозрачность задаётся материалом батча, поэтому элементы одной
      // категории группируются ещё и по итоговой альфе: так BatchedMesh
      // сохраняет прозрачность отдельных элементов, а не только помещений.
      const alpha = meshAlpha(m.category, m.opacity);
      const key = `${m.category}\u0000${alpha.toFixed(3)}`;
      let group = groups.get(key);
      if (!group) {
        group = { category: m.category, alpha, meshes: [] };
        groups.set(key, group);
      }
      group.meshes.push(m);
    }

    const bounds = new THREE.Box3();
    const v = new THREE.Vector3();
    for (const { category, alpha, meshes } of groups.values()) {
      let maxV = 0; let maxI = 0;
      for (const m of meshes) { maxV += m.positions.length / 3 + 4; maxI += m.indices.length + 8; }
      const isSpace = category === 'space';
      const transparent = alpha < 1;
      const mat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.85,
        metalness: 0.02,
        transparent,
        opacity: alpha,
        // Прозрачные батчи не пишут глубину: иначе порядок батчей (сортировка
        // по центроиду) решает, какая категория перекроет другую, и часть
        // прозрачной геометрии исчезает. Без записи глубины слои смешиваются,
        // а порядок задаёт приблизительный front-to-back транспарентного прохода.
        depthWrite: !transparent,
        side: THREE.DoubleSide,
      });
      const batch = new THREE.BatchedMesh(meshes.length + 8, maxV, maxI, mat);
      batch.frustumCulled = false;
      batch.userData = { category, isSpace, batchToProduct: [] };
      const base = new THREE.Color(colorFor(category));
      for (const m of meshes) {
        const geom = new THREE.BufferGeometry();
        geom.setAttribute('position', new THREE.BufferAttribute(m.positions, 3));
        if (m.normals && m.normals.length === m.positions.length) {
          geom.setAttribute('normal', new THREE.BufferAttribute(m.normals, 3));
        } else {
          geom.computeVertexNormals();
        }
        geom.setIndex(new THREE.BufferAttribute(m.indices, 1));
        const geomId = batch.addGeometry(geom);
        const instId = batch.addInstance(geomId);
        batch.userData.batchToProduct[instId] = m.productId;
        batch.setMatrixAt(instId, new THREE.Matrix4());
        batch.setColorAt(instId, base);
        geom.dispose();
        if (!this._productIndex.has(m.productId)) this._productIndex.set(m.productId, []);
        this._productIndex.get(m.productId).push({ batch, instId, category });
        this._productCategory.set(m.productId, category);
        for (let k = 0; k < m.positions.length; k += 3) {
          v.set(m.positions[k], m.positions[k + 1], m.positions[k + 2]);
          bounds.expandByPoint(v);
        }
      }
      this.modelGroup.add(batch);
      this._batches.push(batch);
      this._modelMaterials.push(mat);
    }

    this._elById = new Map((model.elements ?? []).map((el) => [el.id, el]));

    this.modelBounds = bounds.isEmpty()
      ? new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(8, 3, 6))
      : bounds;
    this.modelBounds.getCenter(this.modelCenter);
    const size = new THREE.Vector3();
    this.modelBounds.getSize(size);
    this.modelSize = Math.max(size.x, size.y, size.z) || 10;

    this.fitView();
    this.applyStoreyFilter();
    if (this._planMode) this._applyClip();
  }

  clearModel() {
    for (const child of [...this.modelGroup.children]) {
      this.modelGroup.remove(child);
      // BatchedMesh держит собственные GPU-текстуры (матрицы, indirect,
      // цвета) — без dispose() они утекают на каждом переоткрытии модели.
      if (typeof child.dispose === 'function') child.dispose();
      else child.geometry?.dispose();
      const mats = Array.isArray(child.material) ? child.material : (child.material ? [child.material] : []);
      for (const mat of mats) {
        for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'alphaMap', 'aoMap']) {
          mat[key]?.dispose?.();
        }
        mat.dispose?.();
      }
    }
    this._productIndex?.clear();
    this._productCategory?.clear();
    this._modelMaterials = [];
    this._hoverProductId = null;
    this._elById = null;
    this._batches = [];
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
    // Индекс id→element строится один раз в setModel: фильтр по этажу
    // вызывается на каждое переключение и не должен пересобирать Map.
    const elById = this._elById || new Map((this.model?.elements || []).map((e) => [e.id, e]));
    for (const [pid, refs] of this._productIndex) {
      const el = elById.get(pid);
      const cat = el?.category || refs[0]?.category;
      let visible = this.categoryVisible[cat] !== false;
      if (st != null && st !== 'all' && el) visible = visible && (el.storeyId === st);
      for (const ref of refs) ref.batch.setVisibleAt(ref.instId, visible);
    }
  }

  isProductVisible(productId) {
    const refs = this._productIndex.get(productId);
    return !!refs && refs.some((r) => r.batch.getVisibleAt(r.instId));
  }

  setCategoryVisible(category, visible) {
    this.categoryVisible[category] = visible;
    this.applyStoreyFilter();
  }

  /** Фактическая видимость всех категорий модели (для HUD/тестов). */
  getCategoryVisibility() {
    const out = {};
    const present = new Set((this.model?.elements || []).map((e) => e.category));
    for (const cat of present) out[cat] = this.categoryVisible[cat] !== false;
    return out;
  }

  // ---- Выделение ------------------------------------------------------------
  selectElement(productId) {
    if (this.selectedProductId === productId) return;
    this._setEmissive(this.selectedProductId, 0x000000, 0);
    this.selectedProductId = productId;
    if (productId != null) this._setEmissive(productId, 0x2b6cff, 0.85);
  }

  // В BatchedMesh цвет элемента меняется per-instance; при снятии подсветки
  // возвращаем цвет категории.
  _setEmissive(productId, color, intensity) {
    const refs = this._productIndex.get(productId);
    if (!refs) return;
    if (!intensity) {
      const base = new THREE.Color(colorFor(this._productCategory.get(productId) || refs[0].category));
      for (const ref of refs) ref.batch.setColorAt(ref.instId, base);
      return;
    }
    const c = new THREE.Color(color);
    for (const ref of refs) ref.batch.setColorAt(ref.instId, c);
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
    // Запоминаем выбор пользователя, чтобы ISO вернул его, а не включал всё подряд.
    this._visibilityBeforeTop ||= {
      slab: this.categoryVisible.slab !== false,
      roof: this.categoryVisible.roof !== false,
    };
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
    if (this._visibilityBeforeTop) {
      this.categoryVisible.slab = this._visibilityBeforeTop.slab;
      this.categoryVisible.roof = this._visibilityBeforeTop.roof;
      this._visibilityBeforeTop = null;
    } else {
      this.categoryVisible.slab = true;
      this.categoryVisible.roof = true;
    }
    this.applyStoreyFilter();
    this.viewMode = 'iso';
    this.fitView();
  }

  // Ортографический план этажа с горизонтальной секущей плоскостью. Секущая
  // плоскость не даёт крыше и верхним этажам закрыть план, при этом не
  // приходится скрывать категории и менять состояние чекбоксов.
  setPlanView(enabled, elevationMm = 0) {
    if (enabled) {
      this._visibilityBeforeTop ||= {
        slab: this.categoryVisible.slab !== false,
        roof: this.categoryVisible.roof !== false,
      };
      this.setProjection('ortho');
      this._planMode = true;
      const cutY = (Number(elevationMm) || 0) / 1000 + 1.35;
      this._clipPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), cutY);
      this._applyClip();
      const c = this.modelCenter;
      const size = this.modelSize;
      this.camera.up.set(0, 0, -1);
      this.camera.position.set(c.x, c.y + size * 2, c.z + 0.001);
      this.controls.target.set(c.x, cutY, c.z);
      const s = Math.max(size * 0.62, 1);
      this.orthoCamera.top = s;
      this.orthoCamera.bottom = -s;
      this.orthoCamera.left = -s * this.aspect;
      this.orthoCamera.right = s * this.aspect;
      this.orthoCamera.zoom = 1;
      this.orthoCamera.updateProjectionMatrix();
      this.controls.update();
      this.viewMode = 'plan';
      return;
    }
    this._planMode = false;
    this._clipPlane = null;
    this._applyClip();
    this.camera.up.set(0, 1, 0);
    this.setProjection('persp');
    this.setIsoView();
  }

  _applyClip() {
    const on = this._planMode && !!this._clipPlane;
    this.renderer.localClippingEnabled = on;
    for (const mat of this._modelMaterials) {
      mat.clippingPlanes = on ? [this._clipPlane] : null;
      mat.needsUpdate = true;
    }
  }

  // Фокус на выбранном элементе. F в интерфейсе.
  focusElement(productId) {
    if (!this._productIndex.has(productId)) { this.fitView(); return false; }
    const el = this.model?.elements?.find((e) => e.id === productId);
    if (!el?.bboxIFC) { this.fitView(); return false; }
    const a = ifcToGraphics(el.bboxIFC.min);
    const b = ifcToGraphics(el.bboxIFC.max);
    const box = new THREE.Box3(
      new THREE.Vector3(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.min(a.z, b.z)),
      new THREE.Vector3(Math.max(a.x, b.x), Math.max(a.y, b.y), Math.max(a.z, b.z)),
    );
    this._focusBox(box);
    return true;
  }

  focusIfcPoint(ifcPoint) {
    if (!ifcPoint) { this.fitView(); return false; }
    const g = ifcToGraphics(ifcPoint);
    const box = new THREE.Box3(
      new THREE.Vector3(g.x - 0.5, g.y - 0.5, g.z - 0.5),
      new THREE.Vector3(g.x + 0.5, g.y + 0.5, g.z + 0.5),
    );
    this._focusBox(box);
    return true;
  }

  _focusBox(box) {
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const radius = Math.max(size.length() * 0.5, 0.6);
    if (this.camera.isOrthographicCamera && this._planMode) {
      this.controls.target.copy(center);
      this.camera.position.set(center.x, center.y + radius * 4, center.z + 0.001);
      this.camera.up.set(0, 0, -1);
      const s = radius * 1.4;
      this.orthoCamera.top = s;
      this.orthoCamera.bottom = -s;
      this.orthoCamera.left = -s * this.aspect;
      this.orthoCamera.right = s * this.aspect;
      this.orthoCamera.zoom = 1;
      this.orthoCamera.updateProjectionMatrix();
    } else {
      const dir = new THREE.Vector3().subVectors(this.camera.position, this.controls.target);
      if (dir.lengthSq() < 1e-6) dir.set(1.05, 0.55, 1.2);
      dir.normalize();
      const fov = (this.perspCamera.fov * Math.PI) / 180;
      const dist = (radius / Math.sin(fov / 2)) * 1.35;
      if (!this._planMode) this.camera.up.set(0, 1, 0);
      this.camera.position.copy(center).addScaledVector(dir, dist);
      this.controls.target.copy(center);
      if (this.camera.isOrthographicCamera) {
        const s = radius * 1.4;
        this.orthoCamera.top = s;
        this.orthoCamera.bottom = -s;
        this.orthoCamera.left = -s * this.aspect;
        this.orthoCamera.right = s * this.aspect;
        this.orthoCamera.zoom = 1;
        this.orthoCamera.updateProjectionMatrix();
      }
    }
    this.controls.update();
  }

  resetView() {
    this._planMode = false;
    this._clipPlane = null;
    this._applyClip();
    this.setProjection('persp');
    this.viewMode = 'iso';
    this.fitView();
  }

  getCameraState() {
    return {
      projection: this.projection,
      viewMode: this.viewMode,
      position: this.camera.position.toArray(),
      target: this.controls.target.toArray(),
      zoom: this.orthoCamera.zoom,
      fps: Math.round(this._fps),
    };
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
    const visibleBatches = this._batches.filter((b) => b.visible);
    const hits = this.raycaster.intersectObjects(visibleBatches, false);
    if (!hits.length) return null;
    let h = null;
    let productId = null;
    for (const hit of hits) {
      const batch = hit.object;
      if (hit.batchId == null) continue;
      if (!batch.getVisibleAt(hit.batchId)) continue;
      productId = batch.userData.batchToProduct[hit.batchId];
      if (productId == null) continue;
      h = hit;
      break;
    }
    if (!h) return null;
    const ifcPoint = graphicsToIfc({ x: h.point.x, y: h.point.y, z: h.point.z });
    let normal = null;
    if (h.face) {
      const n = h.face.normal.clone().transformDirection(h.object.matrixWorld);
      normal = { x: n.x, y: n.y, z: n.z }; // в графическом пространстве
    }
    return {
      kind: 'element', productId,
      category: h.object.userData.category,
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
    const color = POINT_COLORS[p.type] ?? (meta ? meta.color : 0x2f7d32);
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

  // Подсветка наведённой поверхности: зелёная — точка допустима, красная —
  // нельзя размещать. Заодно подсвечиваем сам элемент модели.
  setHoverWorld(worldPoint, valid = true, productId = null, normal = null) {
    const color = valid ? 0x36d399 : 0xff5a5a;
    if (!this._hover) {
      const geo = new THREE.RingGeometry(0.1, 0.15, 24);
      const mat = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, depthTest: false, transparent: true, opacity: 0.95 });
      this._hover = new THREE.Mesh(geo, mat);
      this._hover.renderOrder = 15;
      this._hover.visible = false;
      this.scene.add(this._hover);
    }
    this._hover.material.color.setHex(color);
    if (!worldPoint) {
      this._hover.visible = false;
      this._setHoverHighlight(null);
      return;
    }
    this._hover.position.set(worldPoint.x, worldPoint.y, worldPoint.z);
    if (normal) {
      const n = new THREE.Vector3(normal.x, normal.y, normal.z).normalize();
      this._hover.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
    } else {
      this._hover.quaternion.identity();
    }
    this._hover.visible = true;
    this._setHoverHighlight(productId, color);
  }

  _setHoverHighlight(productId, color = 0x36d399) {
    if (this._hoverProductId === productId) return;
    if (this._hoverProductId != null && this._hoverProductId !== this.selectedProductId) {
      this._setEmissive(this._hoverProductId, 0x000000, 0);
    }
    this._hoverProductId = productId;
    if (productId != null && productId !== this.selectedProductId) {
      this._setEmissive(productId, color, 0.45);
    }
  }

  // Полупрозрачный «призрак» будущей точки — предпросмотр размещения.
  setPlacementGhost(pointType, worldPoint = null, normal = null, valid = true) {
    if (!pointType || !worldPoint) {
      if (this._ghost) this._ghost.visible = false;
      return;
    }
    if (!this._ghost || this._ghost.userData.pointType !== pointType) {
      if (this._ghost) {
        this.scene.remove(this._ghost);
        this._ghost.geometry?.dispose();
        this._ghost.material?.dispose?.();
      }
      this._ghost = this._makeMarker({ type: pointType });
      this._ghost.scale.setScalar(1.6);
      this._ghost.material.transparent = true;
      this._ghost.material.opacity = 0.55;
      this._ghost.material.depthWrite = false;
      this._ghost.userData.pointType = pointType;
      this._ghost.renderOrder = 14;
      this.scene.add(this._ghost);
    }
    this._ghost.material.color.setHex(valid ? 0x36d399 : 0xff5a5a);
    this._ghost.position.set(worldPoint.x, worldPoint.y, worldPoint.z);
    this._ghost.visible = true;
    if (normal) {
      const n = new THREE.Vector3(normal.x, normal.y, normal.z).normalize();
      this._ghost.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
    } else {
      this._ghost.quaternion.identity();
    }
  }

  // Линия предпросмотра кабеля от выбранной точки до курсора.
  setCableDraft(aIfc, bIfc) {
    if (!this._draftGroup) {
      this._draftGroup = new THREE.Group();
      this.scene.add(this._draftGroup);
    }
    for (const obj of [...this._draftGroup.children]) {
      this._draftGroup.remove(obj);
      obj.geometry?.dispose(); obj.material?.dispose?.();
    }
    if (!aIfc || !bIfc) return;
    const a = ifcToGraphics(aIfc);
    const b = ifcToGraphics(bIfc);
    const geo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(a.x, a.y, a.z), new THREE.Vector3(b.x, b.y, b.z),
    ]);
    const line = new THREE.Line(geo, new THREE.LineDashedMaterial({
      color: 0x33c7ff, dashSize: 0.15, gapSize: 0.1, depthTest: false, transparent: true, opacity: 0.9,
    }));
    line.computeLineDistances();
    line.renderOrder = 13;
    this._draftGroup.add(line);
  }

  showMeasurement(aIfc, bIfc, labelText) {
    this.clearMeasurement();
    const a = ifcToGraphics(aIfc);
    const b = ifcToGraphics(bIfc);
    const group = new THREE.Group();
    const geo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(a.x, a.y, a.z), new THREE.Vector3(b.x, b.y, b.z),
    ]);
    const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0x36d399, depthTest: false }));
    line.renderOrder = 18;
    group.add(line);
    for (const p of [a, b]) {
      const dot = new THREE.Mesh(
        new THREE.SphereGeometry(0.05, 10, 8),
        new THREE.MeshBasicMaterial({ color: 0x36d399, depthTest: false }),
      );
      dot.position.set(p.x, p.y, p.z);
      dot.renderOrder = 18;
      group.add(dot);
    }
    if (labelText) {
      const canvas = document.createElement('canvas');
      canvas.width = 512; canvas.height = 128;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = 'rgba(15, 23, 32, 0.88)';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#d8fbe8';
      ctx.font = '600 52px sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(labelText, canvas.width / 2, canvas.height / 2);
      const tex = new THREE.CanvasTexture(canvas);
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
      sprite.position.set((a.x + b.x) / 2, (a.y + b.y) / 2 + 0.35, (a.z + b.z) / 2);
      sprite.scale.set(1.8, 0.45, 1);
      sprite.renderOrder = 19;
      group.add(sprite);
    }
    this.scene.add(group);
    this._measureGroup = group;
  }

  clearMeasurement() {
    if (!this._measureGroup) return;
    this.scene.remove(this._measureGroup);
    this._measureGroup.traverse((o) => {
      // У THREE.Sprite геометрия общая на весь модуль three: её dispose()
      // сломал бы все спрайты (включая подписи), созданные позже.
      if (!o.isSprite) o.geometry?.dispose?.();
      o.material?.map?.dispose?.();
      o.material?.dispose?.();
    });
    this._measureGroup = null;
  }

  getFps() { return Math.round(this._fps); }

  dispose() {
    cancelAnimationFrame(this._raf);
    window.removeEventListener('resize', this._onResize);
    window.removeEventListener('pointerup', this._onPointerUp);
    window.removeEventListener('blur', this._onBlur);
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    this.renderer.domElement.removeEventListener('contextmenu', this._onContextMenu);
    this.renderer.domElement.removeEventListener('pointerdown', this._onPointerDown);
    this._resizeObserver?.disconnect();
    this.clearModel();
    this.setElectricalPoints([]);
    this.setCables([]);
    this.clearMeasurement();
    this.setCableDraft(null, null);
    if (this._ghost) {
      this.scene.remove(this._ghost);
      this._ghost.geometry?.dispose();
      this._ghost.material?.dispose?.();
      this._ghost = null;
    }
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
