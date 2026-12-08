// Оркестратор PoC: IFC-загрузка, 3D-просмотр, электротехнический слой, UI.
//
// Безопасность: все данные из импортируемых файлов (IFC и JSON) считаются
// недоверенными. В разметку они попадают ТОЛЬКО как textContent (никакого
// innerHTML с внешними значениями), числа и ссылки валидируются, размеры
// файлов ограничены.
import { Viewer } from './viewer.mjs';
import { loadIfcModel, disposeModel, getWasmMemoryInfo } from './ifc-loader.mjs';
import {
  createElectricalState, addPoint, removePoint, updatePoint, getPoint,
  buildCables as buildCablesModel, computeSpecification, exportElectricalData, importElectricalData,
  POINT_TYPES, pointTypeConfig,
} from './electrical.mjs';
import {
  wallPlan, pointOnWallPlan, ifcToGraphics, graphicsToIfc,
} from './geometry-math.mjs';
import { packElectricalAsDinprojEntries } from './dinproj-compat.mjs';
import {
  LIMITS, ImportError, describeImportError, assertByteLimit, isHeightMm, isCoordMm,
} from './sanitize.mjs';
import { HOUSE_IFC_BASE64 } from './house-ifc-data.mjs';

function b64ToBytes(b64) {
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return arr;
}

// DOM-помощники: строим узлы с текстом, без innerHTML для внешних данных.
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = String(text);
  return node;
}
function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }

const $ = (id) => document.getElementById(id);
const CATEGORY_LABELS = {
  wall: 'Стены', slab: 'Перекрытия', window: 'Окна', door: 'Двери', space: 'Помещения',
  roof: 'Крыша', column: 'Колонны', beam: 'Балки', stair: 'Лестницы',
};

export class App {
  constructor() {
    this.viewer = new Viewer($('canvas'));
    this.model = null;
    this.state = createElectricalState();
    this.activeStoreyId = null;
    this.tool = 'select';
    this.selectedElementId = null;
    this.selectedPointId = null;
    this.timings = {};
    this.lastError = null;
    // Исходные байты/имя последней успешно загруженной IFC-модели (для сохранения в DINPROJ).
    this.ifcBytes = null;
    this.ifcName = null;
    this._wireUi();
    this._wireCanvas();
    this._exposeApi();
  }

  // ---- UI -------------------------------------------------------------------
  _wireUi() {
    $('btn-open').addEventListener('click', () => $('file-input').click());
    $('file-input').addEventListener('change', async (e) => {
      const input = e.target;
      const f = input.files?.[0];
      // Сбрасываем value, чтобы можно было повторно выбрать тот же файл.
      try { input.value = ''; } catch { /* ignore */ }
      if (!f) return;
      if (f.size > LIMITS.maxIfcBytes) {
        this.setStatus(`IFC-файл больше допустимых ${(LIMITS.maxIfcBytes / (1024 * 1024)).toFixed(0)} МБ`, true);
        return;
      }
      try {
        const buf = new Uint8Array(await f.arrayBuffer());
        await this.loadModelBytes(buf, f.name);
      } catch (err) {
        this.setStatus(describeImportError(err), true);
      }
    });
    $('btn-import').addEventListener('click', () => $('json-input').click());
    $('json-input').addEventListener('change', async (e) => {
      const input = e.target;
      const f = input.files?.[0];
      try { input.value = ''; } catch { /* ignore */ }
      if (!f) return;
      if (f.size > LIMITS.maxJsonBytes) {
        this.setStatus(`JSON больше допустимых ${(LIMITS.maxJsonBytes / (1024 * 1024)).toFixed(0)} МБ`, true);
        return;
      }
      try {
        const text = await f.text();
        this.loadElectricalFromText(text);
      } catch (err) {
        // Состояние НЕ меняется при ошибке импорта.
        this.setStatus(describeImportError(err), true);
      }
    });
    $('btn-export').addEventListener('click', () => this.exportJson());
    $('btn-build').addEventListener('click', () => this.buildCables());
    $('btn-del').addEventListener('click', () => this.deleteSelectedPoint());
    $('btn-dinproj').addEventListener('click', () => this.showDinproj());
    $('btn-persp').addEventListener('click', () => { this.viewer.setProjection('persp'); this._syncViewButtons(); });
    $('btn-ortho').addEventListener('click', () => { this.viewer.setProjection('ortho'); this._syncViewButtons(); });
    $('btn-top').addEventListener('click', () => this.viewer.setTopView());
    $('btn-iso').addEventListener('click', () => this.viewer.setIsoView());
    $('btn-fit').addEventListener('click', () => this.viewer.fitView());
    $('btn-rooms').addEventListener('click', () => this.toggleRooms());
    $('height-input').addEventListener('change', () => {
      const v = Number($('height-input').value);
      if (!isHeightMm(v)) {
        this.setStatus(`Высота должна быть числом в диапазоне ±${LIMITS.maxHeightMm} мм`, true);
        return;
      }
      if (this.selectedPointId && this.state.points.some((p) => p.id === this.selectedPointId)) {
        this.updateSelectedHeight(v);
      }
    });
    this._onKeyDown = (e) => {
      if (e.key === 'Delete' && this.selectedPointId) this.deleteSelectedPoint();
    };
    window.addEventListener('keydown', this._onKeyDown);
    this._buildTools();
  }

  _buildTools() {
    const tools = [
      ['select', 'Указатель'], ['socket', 'Розетка'], ['switch', 'Выключатель'],
      ['light', 'Светильник'], ['junction', 'Коробка'], ['panel', 'Щит'],
    ];
    const wrap = $('tools');
    clear(wrap);
    for (const [key, label] of tools) {
      const b = el('button', 'tool' + (key === this.tool ? ' active' : ''), label);
      b.dataset.tool = key;
      b.type = 'button';
      b.addEventListener('click', () => this.setTool(key));
      wrap.appendChild(b);
    }
  }

  setTool(tool) {
    if (!POINT_TYPES[tool] && tool !== 'select') return;
    this.tool = tool;
    document.querySelectorAll('#tools .tool').forEach((b) => b.classList.toggle('active', b.dataset.tool === tool));
    $('canvas').style.cursor = tool === 'select' ? 'default' : 'crosshair';
    if (POINT_TYPES[tool]) $('height-input').value = POINT_TYPES[tool].defaultHeightMm;
  }

  toggleRooms(force) {
    const cur = this.viewer.categoryVisible.space !== false;
    const next = force != null ? !!force : !cur;
    this.viewer.setCategoryVisible('space', next);
    $('btn-rooms').textContent = 'Помещения: ' + (next ? 'скрыть' : 'показать');
    return next;
  }

  _syncViewButtons() {
    $('btn-persp').classList.toggle('active', this.viewer.projection === 'persp');
    $('btn-ortho').classList.toggle('active', this.viewer.projection === 'ortho');
  }

  _wireCanvas() {
    const dom = this.viewer.renderer.domElement;
    let down = null;
    dom.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, moved: false }; });
    dom.addEventListener('pointermove', (e) => {
      if (down) { if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) down.moved = true; }
      this._updateHover(e.clientX, e.clientY);
    });
    dom.addEventListener('pointerup', (e) => {
      const wasClick = down && !down.moved;
      down = null;
      if (!wasClick) return;
      this._handleClick(e.clientX, e.clientY);
    });
  }

  _updateHover(clientX, clientY) {
    const hit = this.viewer.pick(clientX, clientY);
    const hud = $('hud');
    if (!hit) { hud.textContent = '—'; this.viewer.setHoverWorld(null); return; }
    if (hit.kind === 'point') { hud.textContent = 'Точка ' + hit.pointId; return; }
    const floorZ = this._floorZForElement(hit.productId);
    const h = Math.round((hit.ifcPoint.z - floorZ));
    hud.textContent = `X ${Math.round(hit.ifcPoint.x)}, Y ${Math.round(hit.ifcPoint.y)}, Z ${Math.round(hit.ifcPoint.z)} мм · H ${h} мм · ${hit.category}`;
    this.viewer.setHoverWorld(hit.graphic);
  }

  _handleClick(clientX, clientY) {
    if (!this.model) return;
    if (this.tool === 'select') {
      const hit = this.viewer.pick(clientX, clientY);
      if (!hit) { this.clearSelection(); return; }
      if (hit.kind === 'point') this.selectPoint(hit.pointId);
      else this.selectElement(hit.productId);
    } else {
      const res = this.placeAtScreen(this.tool, clientX, clientY, Number($('height-input').value));
      if (!res) this.setStatus('Кликните по стене (или перекрытию) для размещения', true);
    }
  }

  // ---- Загрузка модели ------------------------------------------------------
  // Возвращает true при успехе. При любой ошибке предыдущая модель и данные
  // остаются нетронутыми, а пользователь видит понятное сообщение.
  async loadModelBytes(bytes, fileName, limits = {}) {
    this.lastError = null;
    this.setStatus('Загрузка IFC…');
    let model = null;
    const t0 = performance.now();
    try {
      assertByteLimit(bytes, limits.maxIfcBytes ?? LIMITS.maxIfcBytes, 'IFC');
      model = await loadIfcModel(bytes, { fileName, limits: { ...LIMITS, ...(limits || {}) } });
    } catch (err) {
      const message = describeImportError(err);
      this.lastError = { code: err?.code || 'IMPORT_FAILED', message };
      document.body.dataset.lastError = message;
      this.setStatus('Ошибка импорта IFC: ' + message, true);
      return false;
    }
    const t1 = performance.now();

    // Успех: заменяем модель, освобождая предыдущую (WASM-модель и сцену Three.js).
    const previous = this.model;
    this.model = model;
    this.viewer.setModel(model); // внутри освобождает старые геометрию/материалы
    if (previous) disposeModel(previous);
    const t2 = performance.now();
    this.timings = { parseMs: Math.round(t1 - t0), buildMeshesMs: Math.round(t2 - t1) };

    this.ifcBytes = bytes; this.ifcName = fileName;
    this.state = createElectricalState({ modelName: fileName, schema: model.schema });
    this.selectedElementId = null; this.selectedPointId = null;
    this.viewer.selectElement(null); this.viewer.highlightPoint(null);
    this.viewer.setElectricalPoints([]); this.viewer.setCables([]);
    $('selection-card').classList.add('hidden');

    this._renderStoreys();
    this._renderCategories();
    this._renderInfo();
    this._renderPoints();
    this._renderSpec();
    this._syncViewButtons();

    // активный этаж — самый нижний
    if (model.storeys.length) this.setActiveStorey(model.storeys[0].id);
    else this.setActiveStorey('all');

    document.body.dataset.ready = '1';
    document.body.dataset.lastError = '';
    this.setStatus(`Загружено: ${model.modelName} — ${model.schema}, элементов ${model.elements.length}`);
    return true;
  }

  async loadDefaultModel() {
    return this.loadModelBytes(b64ToBytes(HOUSE_IFC_BASE64), 'house.ifc');
  }

  _floorZForElement(productId) {
    const e = this.model?.elements.find((x) => x.id === productId);
    return this._floorZ(e);
  }
  _floorZ(e) {
    if (!e) return 0;
    const s = this.model.storeys.find((x) => x.id === e.storeyId);
    return s ? s.elevationMm : 0;
  }

  // Карта отметок этажей для трассировки (id -> мм).
  storeyElevationMap() {
    const map = {};
    for (const s of this.model?.storeys || []) map[s.id] = s.elevationMm;
    return map;
  }

  // ---- Панели (только textContent, никакого HTML из данных) ----------------
  _renderInfo() {
    const m = this.model;
    const wrap = $('model-info');
    clear(wrap);
    const unitName = m.units.lengthPrefix ? m.units.lengthPrefix + 'METRE' : 'METRE';
    const parts = [
      ['b', m.schema], ['', ' · единицы длины: '], ['b', unitName],
      ['', ` (×${m.units.scaleToMm} → мм) · элементов: `], ['b', String(m.stats.elementCount)],
      ['', ' · треугольников: '], ['b', String(m.stats.triangleCount)],
      ['', ' · этажей: '], ['b', String(m.storeys.length)],
    ];
    for (const [tag, text] of parts) {
      wrap.appendChild(tag ? el(tag, null, text) : document.createTextNode(text));
    }
  }

  _renderStoreys() {
    const wrap = $('storeys');
    clear(wrap);
    const allBtn = el('button', 'storey' + (this.activeStoreyId === 'all' ? ' active' : ''), 'Все этажи');
    allBtn.type = 'button';
    allBtn.addEventListener('click', () => this.setActiveStorey('all'));
    wrap.appendChild(allBtn);
    for (const s of this.model.storeys) {
      const b = el('button', 'storey' + (this.activeStoreyId === s.id ? ' active' : ''),
        `${s.name} (${Math.round(s.elevationMm)} мм)`);
      b.type = 'button';
      b.addEventListener('click', () => this.setActiveStorey(s.id));
      wrap.appendChild(b);
    }
  }

  _renderCategories() {
    const wrap = $('categories');
    clear(wrap);
    const counts = this.model.stats.categoryCounts;
    for (const [key, n] of Object.entries(counts)) {
      const div = el('div', 'cat-row');
      const dot = el('span', 'dot ' + (CATEGORY_LABELS[key] ? key : ''));
      div.appendChild(dot);
      div.appendChild(document.createTextNode(' '));
      div.appendChild(document.createTextNode((CATEGORY_LABELS[key] || 'Прочее') + ': '));
      div.appendChild(el('b', null, String(n)));
      wrap.appendChild(div);
    }
  }

  setActiveStorey(storeyId) {
    this.activeStoreyId = storeyId;
    this.viewer.setActiveStorey(storeyId);
    this._renderStoreys();
    this._applyPointVisibility();
  }

  _applyPointVisibility() {
    const st = this.activeStoreyId;
    const visibleIds = new Set();
    for (const p of this.state.points) {
      const m = this.viewer.pointMarkers.get(p.id);
      const vis = (st === 'all' || st == null) ? true : p.storeyId === st;
      if (m) m.visible = vis;
      if (vis) visibleIds.add(p.id);
    }
    for (const line of this.viewer.cableGroup.children) {
      const d = line.userData;
      line.visible = visibleIds.has(d.fromId) && visibleIds.has(d.toId);
    }
  }

  // ---- Выделение ------------------------------------------------------------
  selectElement(productId) {
    this.selectedElementId = productId;
    this.selectedPointId = null;
    this.viewer.selectElement(productId);
    this.viewer.highlightPoint(null);
    const element = this.model.elements.find((e) => e.id === productId);
    const card = $('selection-card');
    if (!element) { card.classList.add('hidden'); return; }
    const d = element.bboxIFC ? element.bboxIFC.dims : { x: 0, y: 0, z: 0 };
    const st = this.model.storeys.find((s) => s.id === element.storeyId);
    card.classList.remove('hidden');
    clear(card);
    card.appendChild(el('h4', null, element.name || element.typeName));
    const rows = [
      ['Тип', element.typeName],
      ['Категория', element.category || '—'],
      ['expressID', String(element.id)],
      ['GlobalId', element.globalId || '—'],
      ['Этаж', st ? st.name : '—'],
      ['Габариты, мм', `${Math.round(d.x)} × ${Math.round(d.y)} × ${Math.round(d.z)}`],
    ];
    if (element.category === 'wall') {
      rows.push(['Рамка стены', element.planAccuracy === 'exact' ? 'точная (по геометрии)' : 'приближённая (AABB)']);
    }
    for (const [k, v] of rows) {
      const row = el('div', 'kv', k + ': ');
      row.appendChild(el('b', null, v));
      card.appendChild(row);
    }
  }

  selectPoint(pointId) {
    this.selectedPointId = pointId;
    this.selectedElementId = null;
    this.viewer.selectElement(null);
    this.viewer.highlightPoint(pointId);
    const p = getPoint(this.state, pointId);
    if (p) $('height-input').value = p.heightFromFloorMm;
    this._renderPoints();
  }

  clearSelection() {
    this.selectedElementId = null; this.selectedPointId = null;
    this.viewer.selectElement(null); this.viewer.highlightPoint(null);
    $('selection-card').classList.add('hidden');
    this._renderPoints();
  }

  // ---- Размещение электроточек ---------------------------------------------
  _normalToIfc(n) {
    if (!n) return null;
    return { x: n.x, y: -n.z, z: n.y }; // графическое -> IFC (линейная часть)
  }

  // Рамка стены: точная по геометрии, иначе AABB с пометкой приближения.
  wallPlanFor(el) {
    if (!el) return null;
    if (el.plan) return el.plan;
    if (el.bboxIFC) return wallPlan(el.bboxIFC);
    return null;
  }

  // Детерминированное размещение (тесты и API). Проверяет, что точка лежит на
  // поверхности элемента; вне поверхности — понятная ошибка, а не тихая запись.
  placePointSpec(spec) {
    if (!this.model) throw new ImportError('NO_MODEL', 'Модель не загружена');
    if (!spec || !POINT_TYPES[spec.type]) throw new ImportError('BAD_POINT_TYPE', 'Неизвестный тип электроточки');
    const element = this.model.elements.find((e) => e.id === spec.elementId);
    if (!element) throw new ImportError('BAD_ELEMENT_REF', 'Элемент модели не найден: ' + String(spec.elementId));
    if (element.category !== 'wall' && element.category !== 'slab') {
      throw new ImportError('BAD_SURFACE', 'Электроточки размещаются только на стенах и перекрытиях');
    }
    const storey = this.model.storeys.find((s) => s.id === element.storeyId);
    const floorZ = storey ? storey.elevationMm : 0;
    const heightMm = spec.heightMm ?? pointTypeConfig(spec.type).defaultHeightMm;
    if (!isHeightMm(heightMm)) throw new ImportError('BAD_HEIGHT', 'Некорректная высота от пола');

    let position;
    if (spec.position) {
      if (!isCoordMm(spec.position.x) || !isCoordMm(spec.position.y) || !isCoordMm(spec.position.z)) {
        throw new ImportError('BAD_COORD', 'Некорректные координаты точки');
      }
      position = { ...spec.position };
    } else {
      if (!isCoordMm(spec.x) || !isCoordMm(spec.y)) throw new ImportError('BAD_COORD', 'Некорректные координаты точки');
      position = { x: spec.x, y: spec.y, z: floorZ + heightMm };
    }

    // Проверка принадлежности поверхности элемента.
    let wall = null;
    if (element.category === 'wall') {
      const plan = this.wallPlanFor(element);
      if (plan) {
        const rel = pointOnWallPlan(position, plan);
        const halfThickness = (plan.thicknessMm || 0) / 2;
        const onSurface = rel.withinLength && rel.offsetMm <= halfThickness + 50;
        if (!onSurface) {
          throw new ImportError('POINT_OUT_OF_SURFACE',
            `Точка вне стены (вдоль ${Math.round(rel.alongMm)} мм при длине ${Math.round(plan.lengthMm)} мм, ` +
            `отступ ${Math.round(rel.offsetMm)} мм)`);
        }
        wall = rel;
      }
    } else if (element.bboxIFC) {
      const b = element.bboxIFC;
      const tol = 50;
      const inside = position.x >= b.min.x - tol && position.x <= b.max.x + tol
        && position.y >= b.min.y - tol && position.y <= b.max.y + tol;
      if (!inside) throw new ImportError('POINT_OUT_OF_SURFACE', 'Точка вне перекрытия');
    }

    const point = addPoint(this.state, {
      type: spec.type, position,
      elementId: element.id,
      elementGlobalId: element.guidUnique ? element.globalId : null,
      elementCategory: element.category,
      storeyId: element.storeyId,
      storeyName: storey ? storey.name : null,
      heightFromFloorMm: spec.heightMm ?? (position.z - floorZ),
      wall,
      orientation: spec.orientation || null,
    });
    this._refreshElectrical();
    return exportElectricalData(this.state).points.find((x) => x.id === point.id);
  }

  placeAtScreen(type, clientX, clientY, heightMm) {
    if (!isHeightMm(heightMm)) {
      this.setStatus(`Высота должна быть числом в диапазоне ±${LIMITS.maxHeightMm} мм`, true);
      return null;
    }
    const hit = this.viewer.pick(clientX, clientY);
    if (!hit || hit.kind !== 'element') return null;
    const element = this.model.elements.find((e) => e.id === hit.productId);
    if (!element || (element.category !== 'wall' && element.category !== 'slab')) return null;
    try {
      return this.placePointSpec({
        type, elementId: element.id, x: hit.ifcPoint.x, y: hit.ifcPoint.y, heightMm,
        orientation: this._normalToIfc(hit.normal),
      });
    } catch (err) {
      this.setStatus(describeImportError(err), true);
      return null;
    }
  }

  updateSelectedHeight(heightMm) {
    const p = getPoint(this.state, this.selectedPointId);
    if (!p) return;
    if (!isHeightMm(heightMm)) { this.setStatus('Некорректная высота от пола', true); return; }
    const storey = this.model.storeys.find((s) => s.id === p.storeyId);
    const floorZ = storey ? storey.elevationMm : 0;
    updatePoint(this.state, p.id, {
      heightFromFloorMm: heightMm,
      position: { x: p.position.x, y: p.position.y, z: floorZ + heightMm },
    });
    this._refreshElectrical();
  }

  deleteSelectedPoint() {
    if (!this.selectedPointId) return;
    removePoint(this.state, this.selectedPointId);
    this.selectedPointId = null;
    this.viewer.highlightPoint(null);
    this._refreshElectrical();
  }

  buildCables(opts) {
    const options = { cableHeightMm: 2300, slackPercent: 10, ...(opts || {}), storeyElevations: this.storeyElevationMap() };
    let cables;
    try {
      cables = buildCablesModel(this.state, options);
    } catch (err) {
      this.setStatus(describeImportError(err), true);
      return [];
    }
    this.viewer.setCables(cables);
    this._applyPointVisibility();
    this._renderSpec();
    const skipped = this.state.routing?.skipped?.length || 0;
    const extra = skipped ? `, пропущено (нет отметки этажа): ${skipped}` : '';
    this.setStatus(`Построено кабельных участков: ${cables.length}${extra}`);
    return cables;
  }

  _refreshElectrical() {
    this.viewer.setElectricalPoints(this.state.points);
    this.viewer.setCables(this.state.cables);
    this._applyPointVisibility();
    this._renderPoints();
    if (this.state.cables.length) this.buildCables({ cableHeightMm: 2300, slackPercent: 10 });
    this._renderSpec();
  }

  _renderPoints() {
    const wrap = $('points-list');
    clear(wrap);
    if (!this.state.points.length) {
      wrap.appendChild(el('div', 'muted', 'Нет точек. Выберите инструмент и кликните по стене.'));
      return;
    }
    for (const p of this.state.points) {
      const div = el('div', 'pt-row' + (p.id === this.selectedPointId ? ' active' : ''));
      div.appendChild(el('span', 'badge ' + (POINT_TYPES[p.type] ? p.type : ''), p.type));
      div.appendChild(document.createTextNode(' '));
      div.appendChild(el('b', null, p.id));
      const wallDist = p.wall?.nearestCornerDistanceMm;
      const wallInfo = p.wall && Number.isFinite(wallDist)
        ? ` · до угла ${Math.round(wallDist)} мм${p.wall.accuracy === 'exact' ? '' : ' (≈)'}`
        : (p.wall ? ' · привязка без расстояния' : '');
      div.appendChild(document.createTextNode(` · H ${Math.round(p.heightFromFloorMm)} мм${wallInfo}`));
      div.addEventListener('click', () => this.selectPoint(p.id));
      wrap.appendChild(div);
    }
  }

  _renderSpec() {
    const spec = computeSpecification(this.state);
    const wrap = $('spec');
    clear(wrap);

    const table = el('table', 'spec');
    const thead = el('thead');
    const hr = el('tr');
    hr.appendChild(el('th', null, 'Тип'));
    hr.appendChild(el('th', null, 'Кол-во'));
    thead.appendChild(hr);
    table.appendChild(thead);
    const tbody = el('tbody');
    for (const row of spec.points) {
      const tr = el('tr');
      tr.appendChild(el('td', null, row.label));
      tr.appendChild(el('td', null, String(row.count)));
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    wrap.appendChild(table);

    const totals = el('div', 'totals');
    totals.appendChild(document.createTextNode('Точек: '));
    totals.appendChild(el('b', null, String(spec.totals.points)));
    totals.appendChild(document.createTextNode(' · Кабелей: '));
    totals.appendChild(el('b', null, String(spec.totals.cables)));
    totals.appendChild(document.createTextNode(' · Длина: '));
    totals.appendChild(el('b', null, (spec.totals.cableLengthMm / 1000).toFixed(2) + ' м'));
    totals.appendChild(document.createTextNode(` (с запасом ${(spec.totals.cableLengthWithSlackMm / 1000).toFixed(2)} м)`));
    wrap.appendChild(totals);

    if (spec.totals.interStoreyCables > 0) {
      const note = el('div', 'totals warn',
        `Межэтажных участков: ${spec.totals.interStoreyCables} (стояк через перекрытие, ` +
        `${(spec.totals.interStoreyLengthMm / 1000).toFixed(2)} м) — требует гильзы/прохода в перекрытии.`);
      wrap.appendChild(note);
    }
    if (spec.totals.skippedCables > 0) {
      wrap.appendChild(el('div', 'totals warn',
        `Пропущено участков без отметки этажа: ${spec.totals.skippedCables} (сценарий не поддерживается).`));
    }

    if (spec.cables.length) {
      const t2 = el('table', 'spec small');
      const th2 = el('thead');
      const hr2 = el('tr');
      for (const h of ['Кабель', 'От', 'До', 'Длина, м']) hr2.appendChild(el('th', null, h));
      th2.appendChild(hr2);
      t2.appendChild(th2);
      const tb2 = el('tbody');
      for (const c of spec.cables) {
        const tr = el('tr');
        tr.appendChild(el('td', null, c.id + (c.interStorey ? ' ↑↓' : '')));
        tr.appendChild(el('td', null, c.fromId));
        tr.appendChild(el('td', null, c.toId));
        tr.appendChild(el('td', null, (c.lengthMm / 1000).toFixed(2)));
        tb2.appendChild(tr);
      }
      t2.appendChild(tb2);
      wrap.appendChild(t2);
    }
  }

  // ---- Снимок для единого формата DINPROJ ----------------------------------
  getElectricalData() { return exportElectricalData(this.state); }
  getIfcSource() { return this.ifcBytes ? { bytes: this.ifcBytes, name: this.ifcName } : null; }

  // ---- Экспорт/импорт -------------------------------------------------------
  exportJson() {
    const data = exportElectricalData(this.state);
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'electrical.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    return data;
  }

  // Импорт из текста: при ошибке состояние остаётся прежним.
  loadElectricalFromText(text) {
    if (typeof text !== 'string') throw new ImportError('BAD_ROOT', 'Пустые данные');
    if (text.length > LIMITS.maxJsonBytes) throw new ImportError('TOO_LARGE', 'JSON слишком большой');
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (e) {
      throw new ImportError('BAD_JSON', 'Файл не является корректным JSON');
    }
    return this.loadElectrical(parsed);
  }

  loadElectrical(data) {
    const st = importElectricalData(data); // бросит ImportError — состояние не меняется
    this.state = st;
    this.selectedPointId = null;
    this._refreshElectrical();
    this.setStatus(`Импортировано точек: ${st.points.length}`);
    return st;
  }

  showDinproj() {
    const entries = packElectricalAsDinprojEntries(exportElectricalData(this.state));
    let out = $('dinproj-out');
    if (!out) {
      out = el('pre', 'dinproj-out');
      out.id = 'dinproj-out';
      $('right').appendChild(out);
    }
    // textContent — данные не интерпретируются как разметка
    out.textContent = 'Структура фрагмента DINPROJ:\n' + Object.keys(entries).map((k) => (
      '  ' + k + (k === 'manifest.json'
        ? '  → ' + JSON.stringify(entries[k].electrical)
        : `  (${entries[k].points?.length ?? '?'} точек)`)
    )).join('\n');
    this.lastDinproj = entries;
    return entries;
  }

  // Освободить все ресурсы приложения (WASM-модель, сцена, обработчики).
  // Используется при выгрузке страницы и в тестах на утечки.
  dispose() {
    try { window.removeEventListener('keydown', this._onKeyDown); } catch { /* ignore */ }
    if (this.model) { disposeModel(this.model); this.model = null; }
    this.viewer.dispose();
    document.body.dataset.ready = '';
  }

  setStatus(msg, isError = false) {
    const node = $('status');
    if (node) {
      node.textContent = msg; // только текст
      node.classList.toggle('error', isError);
    }
  }

  // ---- Тестовый API ---------------------------------------------------------
  _exposeApi() {
    const app = this;
    window.__poc = {
      app,
      async ready() {
        const t0 = Date.now();
        while (document.body.dataset.ready !== '1' && Date.now() - t0 < 30000) { await new Promise((r) => setTimeout(r, 30)); }
        if (document.body.dataset.ready !== '1') throw new Error('model not ready');
        return true;
      },
      getState() {
        const m = app.model;
        return {
          ready: document.body.dataset.ready === '1',
          schema: m?.schema, modelName: m?.modelName,
          units: m?.units, elementCount: m?.elements.length,
          elementCounts: m?.stats.categoryCounts, triangleCount: m?.stats.triangleCount,
          storeyCount: m?.storeys.length, activeStorey: app.activeStoreyId,
          pointCount: app.state.points.length, cableCount: app.state.cables.length,
          projection: app.viewer.projection,
          timings: app.timings,
          lastError: app.lastError,
        };
      },
      getStoreys() { return app.model?.storeys.map((s) => ({ id: s.id, name: s.name, elevationMm: s.elevationMm })); },
      getElements(category) {
        return (app.model?.elements || []).filter((e) => !category || e.category === category).map((e) => ({
          id: e.id, globalId: e.globalId, typeName: e.typeName, category: e.category,
          storeyId: e.storeyId, dims: e.bboxIFC?.dims, center: e.bboxIFC?.center,
          planAccuracy: e.planAccuracy ?? null, guidUnique: e.guidUnique ?? false,
        }));
      },
      getWallPlan(id) {
        const e = app.model?.elements.find((x) => x.id === id);
        if (!e) return null;
        const plan = app.wallPlanFor(e);
        if (!plan) return null;
        return {
          accuracy: plan.accuracy, lengthMm: plan.lengthMm, thicknessMm: plan.thicknessMm,
          angleDeg: plan.angleDeg ?? null, cornerA: plan.cornerA, cornerB: plan.cornerB,
        };
      },
      measureOnWall(id, point) {
        const e = app.model?.elements.find((x) => x.id === id);
        const plan = e ? app.wallPlanFor(e) : null;
        return plan ? pointOnWallPlan(point, plan) : null;
      },
      setActiveStorey(id) { app.setActiveStorey(id); return app.activeStoreyId; },
      getVisibleElementCount() { let n = 0; for (const meshes of app.viewer.elementMeshes.values()) if (meshes.some((m) => m.visible)) n++; return n; },
      selectElement(id) { app.selectElement(id); return app.selectedElementId; },
      getSelectedElement() { return app.selectedElementId; },
      placePoint(spec) {
        try {
          return { ok: true, point: app.placePointSpec(spec) };
        } catch (err) {
          return { ok: false, code: err?.code || 'FAILED', message: describeImportError(err) };
        }
      },
      pickAtScreen(x, y) { const h = app.viewer.pick(x, y); return h ? { kind: h.kind, productId: h.productId, category: h.category, ifcPoint: h.ifcPoint } : null; },
      placeAtScreen(type, x, y, h) { return app.placeAtScreen(type, x, y, h); },
      getElectrical() { return exportElectricalData(app.state); },
      importElectrical(data) { return exportElectricalData(app.loadElectrical(data)); },
      importElectricalText(text) {
        try { return { ok: true, data: exportElectricalData(app.loadElectricalFromText(text)) }; }
        catch (err) { return { ok: false, code: err?.code || 'FAILED', message: describeImportError(err) }; }
      },
      clearElectrical() { app.state = createElectricalState({ modelName: app.model.modelName, schema: app.model.schema }); app._refreshElectrical(); },
      buildCables(opts) { return app.buildCables(opts); },
      getSpecification() { return computeSpecification(app.state); },
      setProjection(kind) { app.viewer.setProjection(kind); return app.viewer.projection; },
      toggleProjection() { return app.viewer.toggleProjection(); },
      setTopView() { app.viewer.setTopView(); return app.viewer.viewMode; },
      setRoomsVisible(v) { return app.toggleRooms(v); },
      getCamera() { const c = app.viewer.camera; return { type: c.isOrthographicCamera ? 'ortho' : 'persp', position: { x: c.position.x, y: c.position.y, z: c.position.z } }; },
      ifcToGraphics(p) { return ifcToGraphics(p); },
      graphicsToIfc(g) { return graphicsToIfc(g); },
      pointWorld(pointId) { const p = app.state.points.find((x) => x.id === pointId); if (!p) return null; return ifcToGraphics(p.position); },
      getStats() {
        return {
          ...app.timings, triangles: app.model?.stats.triangleCount,
          elementCount: app.model?.elements.length, fps: app.viewer.getFps(),
        };
      },
      showDinproj() { return app.showDinproj(); },

      // --- Диагностика/тесты: загрузка байтов, память, ошибки -----------------
      async loadBytes(bytesOrB64, name = 'test.ifc', options = undefined) {
        let bytes;
        if (typeof bytesOrB64 === 'string') bytes = b64ToBytes(bytesOrB64);
        else bytes = bytesOrB64;
        const ok = await app.loadModelBytes(bytes, name, options);
        return { ok, error: app.lastError, state: window.__poc.getState() };
      },
      getMemory() {
        return {
          wasmHeapBytes: getWasmMemoryInfo().heapBytes,
          renderer: app.viewer.getResourceInfo(),
          modelID: app.model?.modelID ?? null,
          elements: app.model?.elements.length ?? 0,
        };
      },
      getLastError() { return app.lastError; },
      getLimits() { return { ...LIMITS }; },
      getStatusText() { return document.getElementById('status')?.textContent ?? ''; },
      getCable(id) { return app.state.cables.find((c) => c.id === id) || null; },
      dispose() { app.dispose(); return true; },
    };
  }
}
