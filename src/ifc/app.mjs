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
  nextCableId, POINT_TYPES, pointTypeConfig,
} from './electrical.mjs';
import {
  wallPlan, pointOnWallPlan, ifcToGraphics, graphicsToIfc,
  orthogonalRoute, interStoreyRoute,
} from './geometry-math.mjs';
import { CATEGORIES, SURFACE_CATEGORIES, categoryMeta, surfaceCategoryLabels } from './ifc-types.mjs';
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

// Отложенная задача, привязанная к жизненному циклу приложения.
// После dispose() запланированные колбэки не выполняются.
function schedule(app, fn, ms) {
  if (app._disposed) return 0;
  const id = setTimeout(() => {
    app._timers.delete(id);
    if (!app._disposed) fn();
  }, ms);
  app._timers.add(id);
  return id;
}

function cancelScheduled(app, id) {
  if (!id) return;
  clearTimeout(id);
  app._timers.delete(id);
}
const CATEGORY_LABELS = Object.fromEntries(
  CATEGORIES.map((c) => [c.key, c.label]),
);

function isTyping(target) {
  if (!target) return false;
  const tag = String(target.tagName || '').toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable;
}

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
    this.planMode = false;
    this.cableSettings = { cableHeightMm: 2300, slackPercent: 10 };
    this._measure = [];
    this._cableFrom = null;
    this._hoverRaf = 0;
    this._hoverEvent = null;
    // Все отложенные задачи (сворачивание панелей, debounce resize, revoke URL)
    // регистрируются здесь, чтобы dispose() гарантированно их отменил.
    this._timers = new Set();
    this._disposed = false;
    this._wireUi();
    this._wireLayout();
    this._wireCanvas();
    this._startStatusLoop();
    this._exposeApi();
  }

  // ---- UI -------------------------------------------------------------------
  _wireUi() {
    const openPicker = () => $('file-input').click();
    $('btn-open')?.addEventListener('click', openPicker);
    $('btn-open-empty')?.addEventListener('click', openPicker);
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
    $('btn-persp')?.addEventListener('click', () => { this.exitPlan(); this.viewer.setProjection('persp'); this._syncViewButtons(); });
    $('btn-ortho')?.addEventListener('click', () => { this.exitPlan(); this.viewer.setProjection('ortho'); this._syncViewButtons(); });
    $('btn-top')?.addEventListener('click', () => this.viewer.setTopView());
    $('btn-iso')?.addEventListener('click', () => { this.exitPlan(); this.viewer.setIsoView(); this._syncViewButtons(); });
    $('btn-fit')?.addEventListener('click', () => this.viewer.fitView());
    $('btn-plan')?.addEventListener('click', () => this.togglePlan());
    $('btn-home')?.addEventListener('click', () => this.goHome());
    $('btn-help')?.addEventListener('click', () => this.toggleHelp());
    $('btn-help-close')?.addEventListener('click', () => this.toggleHelp(false));
    $('btn-rooms')?.addEventListener('click', () => this.toggleRooms());
    $('btn-tech')?.addEventListener('click', () => this.toggleTech());
    $('btn-tech-status')?.addEventListener('click', () => this.toggleTech());
    $('btn-tech-close')?.addEventListener('click', () => this.toggleTech(false));
    $('btn-cable-build')?.addEventListener('click', () => this.buildCables());
    $('cable-height-input')?.addEventListener('change', () => {
      const v = Number($('cable-height-input').value);
      if (Number.isFinite(v) && v >= 0 && v <= 100000) this.cableSettings.cableHeightMm = v;
    });
    $('cable-slack-input')?.addEventListener('change', () => {
      const v = Number($('cable-slack-input').value);
      if (Number.isFinite(v) && v >= 0 && v <= 100) this.cableSettings.slackPercent = v;
    });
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
    $('corner-distance-input')?.addEventListener('change', () => {
      const v = Number($('corner-distance-input').value);
      if (!Number.isFinite(v) || v < 0 || v > 100000) {
        this.setStatus('Расстояние до угла должно быть в диапазоне 0…100000 мм', true);
        return;
      }
      if (this.selectedPointId) this.updateSelectedCornerDistance(v);
    });
    this._onKeyDown = (e) => {
      if (isTyping(e.target)) return;
      if (e.key === 'Delete' && this.selectedPointId) { this.deleteSelectedPoint(); return; }
      if (e.key === 'Escape') { this.escape(); return; }
      if (e.key === 'f' || e.key === 'F') { this.focusSelected(); return; }
      if (e.key === 'Home') { this.goHome(); return; }
      if (e.key === 'p' || e.key === 'P') { this.togglePlan(); return; }
      if (e.key === 'h' || e.key === 'H' || e.key === '?') { this.toggleHelp(); return; }
      const shortcut = { v: 'select', '1': 'socket', '2': 'switch', '3': 'light', '4': 'junction', '5': 'panel', c: 'cable', m: 'measure' }[e.key.toLowerCase()];
      if (shortcut) this.setTool(shortcut);
    };
    window.addEventListener('keydown', this._onKeyDown);
    this._buildTools();
  }

  _buildTools() {
    const tools = [
      ['select', 'Выбор', 'V'], ['socket', 'Розетка', '1'], ['switch', 'Выключатель', '2'],
      ['light', 'Светильник', '3'], ['junction', 'Коробка', '4'], ['panel', 'Щит', '5'],
      ['cable', 'Кабель', 'C'], ['measure', 'Измерение', 'M'],
    ];
    const wrap = $('tools');
    if (!wrap) return;
    clear(wrap);
    for (const [key, label, hint] of tools) {
      const b = el('button', 'tool' + (key === this.tool ? ' active' : ''), label);
      b.dataset.tool = key;
      b.type = 'button';
      b.title = `${label} (${hint})`;
      b.addEventListener('click', () => this.setTool(key));
      wrap.appendChild(b);
    }
  }

  setTool(tool) {
    if (!POINT_TYPES[tool] && tool !== 'select' && tool !== 'cable' && tool !== 'measure') return;
    this.tool = tool;
    this._cableFrom = null;
    this._measure = [];
    this.viewer.clearMeasurement();
    this.viewer.setCableDraft(null, null);
    this.viewer.setPlacementGhost(null);
    document.querySelectorAll('#tools .tool').forEach((b) => b.classList.toggle('active', b.dataset.tool === tool));
    this.viewer.setToolMode(tool !== 'select');
    if (POINT_TYPES[tool]) {
      $('height-input').value = POINT_TYPES[tool].defaultHeightMm;
      this.setStatus(`Инструмент «${POINT_TYPES[tool].label}»: кликните по стене или панели.`);
    } else if (tool === 'cable') {
      const h = $('cable-height-input');
      const s = $('cable-slack-input');
      if (h) h.value = this.cableSettings.cableHeightMm;
      if (s) s.value = this.cableSettings.slackPercent;
      this.setStatus('Кабель: кликните по первой точке, затем по второй. «Авторасчёт» строит все кабели.');
    } else if (tool === 'measure') {
      this.setStatus('Измерение: кликните две точки на поверхности, Esc — сброс.');
    } else {
      this.setStatus('Выбор: ЛКМ — орбита/выбор, СКМ — орбита, ПКМ — панорама, ПКМ+WASD — движение.');
    }
    this._syncToolPanel();
  }

  _syncToolPanel() {
    const panel = $('tool-panel');
    if (!panel) return;
    panel.classList.toggle('hidden', this.tool === 'select');
    const isPoint = !!POINT_TYPES[this.tool];
    $('height-row')?.classList.toggle('hidden', !isPoint);
    $('cable-actions')?.classList.toggle('hidden', this.tool !== 'cable');
    $('measure-help')?.classList.toggle('hidden', this.tool !== 'measure');
    $('corner-row')?.classList.toggle('hidden', !isPoint || !this.selectedPointId);
  }

  togglePlan(force) {
    const next = force != null ? !!force : !this.planMode;
    if (next) {
      this._planPrevStorey = this.activeStoreyId;
      let storey = this.model?.storeys.find((s) => s.id === this.activeStoreyId);
      if (!storey && this.model?.storeys.length) storey = this.model.storeys[0];
      if (storey) this.setActiveStorey(storey.id);
      this.viewer.setPlanView(true, storey?.elevationMm || 0);
      this.planMode = true;
      this.setStatus(`Ортоплан: ${storey?.name || 'весь этаж'} · секущая плоскость +1350 мм`);
    } else {
      this.viewer.setPlanView(false);
      this.planMode = false;
      if (this._planPrevStorey === 'all') this.setActiveStorey('all');
      this._planPrevStorey = null;
      this.setStatus('Изометрия: орбита ЛКМ, панорама ПКМ.');
    }
    $('btn-plan')?.classList.toggle('active', this.planMode);
    this._syncViewButtons();
    return this.planMode;
  }

  exitPlan() {
    if (!this.planMode) return;
    this.planMode = false;
    this.viewer.setPlanView(false);
    if (this._planPrevStorey === 'all') this.setActiveStorey('all');
    this._planPrevStorey = null;
    $('btn-plan')?.classList.remove('active');
    this._syncViewButtons();
  }

  goHome() {
    this.exitPlan();
    this.viewer.resetView();
    this.selectedElementId = null;
    this.viewer.selectElement(null);
    this._syncViewButtons();
    this.setStatus('Вид сброшен.');
  }

  focusSelected() {
    if (this.selectedPointId) {
      const p = getPoint(this.state, this.selectedPointId);
      if (p) { this.viewer.focusIfcPoint(p.position); return; }
    }
    if (this.selectedElementId && this.viewer.focusElement(this.selectedElementId)) return;
    this.viewer.fitView();
  }

  escape() {
    if (this.planMode) { this.exitPlan(); return; }
    if (this.tool !== 'select') { this.setTool('select'); return; }
    this.clearSelection();
    this._measure = [];
    this.viewer.clearMeasurement();
    this.viewer.setCableDraft(null, null);
  }

  toggleHelp(force) {
    const panel = $('help-panel');
    if (!panel) return;
    const next = force != null ? !!force : panel.classList.contains('hidden');
    panel.classList.toggle('hidden', !next);
  }

  toggleTech(force) {
    const panel = $('tech-panel');
    if (!panel) return;
    const next = force != null ? !!force : panel.classList.contains('hidden');
    panel.classList.toggle('hidden', !next);
    if (next) this._renderTech();
  }

  _wireLayout() {
    const app = $('ifc-app');
    if (!app) return;
    this._layoutUser = { left: false, right: false };
    const applyAutoLayout = () => {
      if (!this._layoutUser.right) app.classList.toggle('right-collapsed', window.innerWidth < 1180);
      if (!this._layoutUser.left) app.classList.toggle('left-collapsed', window.innerWidth < 900);
    };
    $('btn-collapse-left')?.addEventListener('click', () => {
      app.classList.toggle('left-collapsed');
      this._layoutUser.left = true;
      schedule(this, () => this.viewer.resize(), 180);
    });
    $('btn-collapse-right')?.addEventListener('click', () => {
      app.classList.toggle('right-collapsed');
      this._layoutUser.right = true;
      schedule(this, () => this.viewer.resize(), 180);
    });
    // На ноутбуках не отнимаем место у 3D; при возврате окна — разворачиваем,
    // если пользователь не сворачивал панель вручную.
    applyAutoLayout();
    this._resizeDebounce = 0;
    this._onWindowResize = () => {
      cancelScheduled(this, this._resizeDebounce);
      this._resizeDebounce = schedule(this, applyAutoLayout, 120);
    };
    window.addEventListener('resize', this._onWindowResize);
  }

  _startStatusLoop() {
    this._statusTimer = setInterval(() => {
      const fps = this.viewer.getFps();
      const fpsEl = $('status-fps');
      if (fpsEl) fpsEl.textContent = `FPS ${fps}`;
      const tri = this.model ? this.model.stats.triangleCount : 0;
      const triEl = $('status-triangles');
      if (triEl) triEl.textContent = tri ? `${tri.toLocaleString('ru-RU')} тр.` : '—';
    }, 500);
  }

  toggleRooms(force) {
    const cur = this.viewer.categoryVisible.space !== false;
    const next = force != null ? !!force : !cur;
    this.viewer.setCategoryVisible('space', next);
    $('btn-rooms').textContent = 'Помещения: ' + (next ? 'скрыть' : 'показать');
    return next;
  }

  _syncViewButtons() {
    $('btn-persp')?.classList.toggle('active', this.viewer.projection === 'persp' && !this.planMode);
    $('btn-ortho')?.classList.toggle('active', this.viewer.projection === 'ortho' && !this.planMode);
    $('btn-plan')?.classList.toggle('active', this.planMode);
  }

  _wireCanvas() {
    const dom = this.viewer.renderer.domElement;
    let down = null;
    dom.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, moved: false, button: e.button }; });
    dom.addEventListener('pointermove', (e) => {
      if (down) { if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) down.moved = true; }
      this._updateHover(e.clientX, e.clientY);
    });
    dom.addEventListener('pointerleave', () => {
      this.viewer.setHoverWorld(null);
      this.viewer.setPlacementGhost(null);
      this.viewer.setCableDraft(null, null);
      const hud = $('hud'); if (hud) hud.textContent = '—';
    });
    dom.addEventListener('pointerup', (e) => {
      const wasClick = down && !down.moved && down.button === 0;
      down = null;
      if (!wasClick) return;
      this._handleClick(e.clientX, e.clientY);
    });
  }

  _updateHover(clientX, clientY) {
    if (this._disposed) return;
    this._hoverEvent = { clientX, clientY };
    if (this._hoverRaf) return;
    this._hoverRaf = requestAnimationFrame(() => {
      this._hoverRaf = 0;
      const e = this._hoverEvent;
      if (e && !this._disposed) this._doHover(e.clientX, e.clientY);
    });
  }

  _doHover(clientX, clientY) {
    const hit = this.viewer.pick(clientX, clientY);
    const hud = $('hud');
    const coords = $('status-coords');
    if (!hit) {
      if (hud) hud.textContent = '—';
      if (coords) coords.textContent = 'X — Y — Z —';
      this.viewer.setHoverWorld(null);
      this.viewer.setPlacementGhost(null);
      this.viewer.setCableDraft(null, null);
      return;
    }
    if (hit.kind === 'point') {
      if (hud) hud.textContent = 'Точка ' + hit.pointId;
      this.viewer.setHoverWorld(null);
      this.viewer.setPlacementGhost(null);
      if (this.tool === 'cable' && this._cableFrom) {
        const p = getPoint(this.state, this._cableFrom);
        if (p) this.viewer.setCableDraft(p.position, hit.ifcPoint);
      } else {
        this.viewer.setCableDraft(null, null);
      }
      return;
    }
    const floorZ = this._floorZForElement(hit.productId);
    const h = Math.round((hit.ifcPoint.z - floorZ));
    if (hud) hud.textContent = `X ${Math.round(hit.ifcPoint.x)}, Y ${Math.round(hit.ifcPoint.y)}, Z ${Math.round(hit.ifcPoint.z)} мм · H ${h} мм · ${hit.category}`;
    if (coords) coords.textContent = `X ${Math.round(hit.ifcPoint.x)} · Y ${Math.round(hit.ifcPoint.y)} · Z ${Math.round(hit.ifcPoint.z)} мм`;
    const isPointTool = !!POINT_TYPES[this.tool];
    const valid = isPointTool ? SURFACE_CATEGORIES.has(hit.category) : true;
    this.viewer.setHoverWorld(hit.graphic, valid, hit.productId, hit.normal);
    if (isPointTool) {
      this.viewer.setPlacementGhost(valid ? this.tool : null, hit.graphic, hit.normal, valid);
      if (!valid) this.setStatus(`Эта поверхность не подходит для установки. Выберите элемент одной из категорий: ${surfaceCategoryLabels().join(', ')}.`, true);
    } else {
      this.viewer.setPlacementGhost(null);
    }
    if (this.tool === 'cable') {
      if (this._cableFrom) {
        const p = getPoint(this.state, this._cableFrom);
        this.viewer.setCableDraft(p?.position || null, hit.ifcPoint);
      } else {
        this.viewer.setCableDraft(null, null);
      }
    }
  }

  _handleClick(clientX, clientY) {
    if (!this.model) return;
    if (this.tool === 'select') {
      const hit = this.viewer.pick(clientX, clientY);
      if (!hit) { this.clearSelection(); return; }
      if (hit.kind === 'point') this.selectPoint(hit.pointId);
      else this.selectElement(hit.productId);
      return;
    }
    if (this.tool === 'cable') {
      const hit = this.viewer.pick(clientX, clientY);
      if (!hit || hit.kind !== 'point') {
        this.setStatus('Кабель: кликните по маркеру точки (розетка, выключатель и т.п.).', true);
        return;
      }
      if (!this._cableFrom) {
        this._cableFrom = hit.pointId;
        this.viewer.highlightPoint(hit.pointId);
        this.setStatus(`Кабель: начало ${hit.pointId}. Кликните вторую точку.`);
      } else if (this._cableFrom === hit.pointId) {
        this.setStatus('Кабель: выберите другую точку.', true);
      } else {
        const cable = this.connectPoints(this._cableFrom, hit.pointId);
        this._cableFrom = null;
        this.viewer.highlightPoint(null);
        this.viewer.setCableDraft(null, null);
        if (cable) this.setStatus(`Кабель ${cable.id}: ${(cable.lengthMm / 1000).toFixed(2)} м.`);
      }
      return;
    }
    if (this.tool === 'measure') {
      const hit = this.viewer.pick(clientX, clientY);
      if (!hit || hit.kind === 'point') {
        this.setStatus('Измерение: кликните по поверхности модели.', true);
        return;
      }
      this._measure.push(hit.ifcPoint);
      if (this._measure.length === 1) {
        this.setStatus('Измерение: первая точка задана. Кликните вторую.');
      } else {
        const [a, b] = this._measure;
        const dist = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
        const horiz = Math.hypot(b.x - a.x, b.y - a.y);
        this.viewer.showMeasurement(a, b, `${Math.round(dist)} мм`);
        this.setStatus(`Измерение: ${Math.round(dist)} мм (по горизонтали ${Math.round(horiz)} мм). Esc — сброс.`);
        this._measure = [];
      }
      return;
    }
    const res = this.placeAtScreen(this.tool, clientX, clientY, Number($('height-input').value));
    if (!res) this.setStatus('Кликните по стене, перекрытию, панели или обшивке для размещения', true);
  }

  // Ручная прокладка кабеля между двумя существующими точками. Использует те
  // же ортогональные маршруты и настройки высоты, что и авторасчёт.
  connectPoints(fromId, toId) {
    const a = getPoint(this.state, fromId);
    const b = getPoint(this.state, toId);
    if (!a || !b) return null;
    const fromStorey = this._storeyElevation(a.storeyId);
    const toStorey = this._storeyElevation(b.storeyId);
    const cableHeight = this.cableSettings.cableHeightMm;
    const sameStorey = a.storeyId === b.storeyId;
    let route;
    if (sameStorey) {
      route = orthogonalRoute(a.position, b.position, fromStorey + cableHeight);
    } else {
      route = interStoreyRoute(a.position, b.position, {
        fromFloorMm: fromStorey, toFloorMm: toStorey, cableHeightMm: cableHeight,
      });
    }
    const lengthMm = Math.round(route.lengthMm);
    const slackPercent = Number(this.cableSettings.slackPercent) || 0;
    const existing = this.state.cables.find((c) =>
      (c.fromId === fromId && c.toId === toId) ||
      (c.fromId === toId && c.toId === fromId));
    let cable;
    if (existing) {
      existing.fromId = fromId; existing.toId = toId;
      existing.waypoints = route.waypoints;
      existing.lengthMm = lengthMm;
      existing.slackPercent = slackPercent;
      existing.withSlackMm = Math.round(lengthMm * (1 + slackPercent / 100));
      existing.interStorey = !sameStorey;
      existing.throughSlab = !sameStorey;
      existing.riserMm = route.riserMm || 0;
      existing.manual = true;
      cable = existing;
    } else {
      cable = {
        id: nextCableId(this.state.cables),
        fromId,
        toId,
        type: 'power',
        interStorey: !sameStorey,
        throughSlab: !sameStorey,
        riserMm: route.riserMm || 0,
        lengthMm,
        slackPercent,
        withSlackMm: Math.round(lengthMm * (1 + slackPercent / 100)),
        waypoints: route.waypoints,
        // Ручная связь не должна затираться авторасчётом при восстановлении сессии.
        manual: true,
      };
      this.state.cables.push(cable);
    }
    this.viewer.setCables(this.state.cables);
    this._renderPoints();
    this._renderSpec();
    return cable;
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
      // Разбор мог завершиться уже после dispose(): в уничтоженное приложение
      // не пишем в DOM и не оставляем сообщение в глобальном статусе.
      if (this._disposed) return false;
      const message = describeImportError(err);
      this.lastError = { code: err?.code || 'IMPORT_FAILED', message };
      document.body.dataset.lastError = message;
      this.setStatus('Ошибка импорта IFC: ' + message, true);
      return false;
    }
    const t1 = performance.now();

    // Отменённая загрузка: распарсенную модель нужно закрыть в WASM,
    // не добавляя её в сцену и не меняя состояние уничтоженного приложения.
    if (this._disposed) {
      disposeModel(model);
      return false;
    }

    // Успех: заменяем модель, освобождая предыдущую (WASM-модель и сцену Three.js).
    const previous = this.model;
    this.model = model;
    this.viewer.setModel(model); // внутри освобождает старые геометрию/материалы
    if (previous) disposeModel(previous);
    const t2 = performance.now();
    this.timings = { parseMs: Math.round(t1 - t0), buildMeshesMs: Math.round(t2 - t1) };

    this.ifcBytes = bytes; this.ifcName = fileName;
    this.state = createElectricalState({ modelName: fileName, schema: model.schema });
    this.activeStoreyId = 'all';
    this.viewer.setActiveStorey('all');
    this.selectedElementId = null; this.selectedPointId = null;
    this.viewer.selectElement(null); this.viewer.highlightPoint(null);
    this.viewer.setElectricalPoints([]); this.viewer.setCables([]);
    $('selection-card')?.classList.add('hidden');
    this.exitPlan();
    this.setTool('select');
    const title = $('model-title');
    if (title) title.textContent = model.modelName || fileName;
    const statusModel = $('status-model');
    if (statusModel) statusModel.textContent = `${model.schema} · ${model.stats.elementCount} эл.`;
    $('empty')?.classList.add('hidden');

    this._renderStoreys();
    this._renderCategories();
    this._renderInfo();
    this._renderPoints();
    this._renderSpec();
    this._syncViewButtons();

    // активный этаж — самый нижний
    // По умолчанию показываем весь дом. Раньше выбирался первый этаж, из-за
    // чего крыша и верхние стены выглядели «пропавшими».
    this.setActiveStorey('all');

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
    if (!wrap) return;
    clear(wrap);
    const unitName = m.units.lengthPrefix ? m.units.lengthPrefix + 'METRE' : 'METRE';
    const parts = [
      ['b', m.schema], ['', ' · '], ['b', unitName],
      ['', ` (×${m.units.scaleToMm}) · элементов: `], ['b', String(m.stats.elementCount)],
      ['', ' · треугольников: '], ['b', String(m.stats.triangleCount)],
      ['', ' · этажей: '], ['b', String(m.storeys.length)],
    ];
    for (const [tag, text] of parts) {
      wrap.appendChild(tag ? el(tag, null, text) : document.createTextNode(text));
    }
    const statusTri = $('status-triangles');
    if (statusTri) statusTri.textContent = `${m.stats.triangleCount.toLocaleString('ru-RU')} тр.`;
  }

  _renderTech() {
    const wrap = $('tech-content');
    if (!wrap) return;
    clear(wrap);
    const m = this.model;
    if (!m) { wrap.appendChild(el('div', 'muted', 'Модель не загружена.')); return; }
    const rows = [
      ['Файл', m.modelName || this.ifcName || '—'],
      ['Схема', m.schema],
      ['Единицы', `${m.units.lengthPrefix || ''}METRE × ${m.units.scaleToMm} → мм`],
      ['Элементов', String(m.stats.elementCount)],
      ['С геометрией', String(m.stats.withGeometry ?? m.stats.geometryProductCount ?? '—')],
      ['Сеток', String(m.stats.meshCount ?? '—')],
      ['Треугольников', String(m.stats.triangleCount)],
      ['Этажей', String(m.storeys.length)],
      ['Парсинг IFC', `${this.timings?.parseMs ?? '—'} мс`],
      ['Построение сцены', `${this.timings?.buildMeshesMs ?? '—'} мс`],
      ['Память JS', performance.memory ? `${Math.round(performance.memory.usedJSHeapSize / 1048576)} / ${Math.round(performance.memory.jsHeapSizeLimit / 1048576)} МБ` : 'недоступно'],
      ['Renderer', `${this.viewer.renderer.info.render.calls} draw calls · ${Math.round(this.viewer.getFps())} FPS`],
      ['Камера', `${this.viewer.getCameraState().projection}${this.planMode ? ' / план' : ''}`],
    ];
    const table = el('table', 'tech-table');
    for (const [k, v] of rows) {
      const tr = el('tr');
      tr.appendChild(el('th', null, k));
      tr.appendChild(el('td', null, v));
      table.appendChild(tr);
    }
    wrap.appendChild(table);
    const cats = el('div', 'tech-cats');
    for (const [k, n] of Object.entries(m.stats.categoryCounts)) {
      cats.appendChild(el('span', 'tech-chip', `${CATEGORY_LABELS[k] || k}: ${n}`));
    }
    wrap.appendChild(cats);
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
      const div = el('label', 'cat-row');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = this.viewer.categoryVisible[key] !== false;
      cb.dataset.category = key;
      cb.addEventListener('change', () => {
        this.viewer.setCategoryVisible(key, cb.checked);
      });
      div.appendChild(cb);
      const dot = el('span', 'dot ' + (CATEGORY_LABELS[key] ? key : ''));
      if (categoryMeta(key)) dot.style.background = '#' + categoryMeta(key).color.toString(16).padStart(6, '0');
      div.appendChild(dot);
      div.appendChild(document.createTextNode((CATEGORY_LABELS[key] || 'Прочее') + ' '));
      div.appendChild(el('b', null, String(n)));
      wrap.appendChild(div);
    }
  }

  setActiveStorey(storeyId) {
    this.activeStoreyId = storeyId;
    this.viewer.setActiveStorey(storeyId);
    this._renderStoreys();
    this._applyPointVisibility();
    if (this.planMode) {
      const s = this.model?.storeys.find((x) => x.id === storeyId);
      this.viewer.setPlanView(true, s?.elevationMm || 0);
    }
    const statusStorey = $('status-storey');
    if (statusStorey) statusStorey.textContent = this.model?.storeys.find((x) => x.id === storeyId)?.name || 'Все этажи';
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
    if (p) {
      $('height-input').value = Math.round(p.heightFromFloorMm);
      const corner = p.wall?.nearestCornerDistanceMm;
      const input = $('corner-distance-input');
      if (input) {
        input.disabled = !Number.isFinite(corner);
        input.value = Number.isFinite(corner) ? Math.round(corner) : '';
      }
      const card = $('selection-card');
      if (card) {
        card.classList.remove('hidden');
        clear(card);
        card.appendChild(el('h4', null, `${POINT_TYPES[p.type]?.label || p.type} ${p.id}`));
        const rows = [
          ['Этаж', p.storeyId || '—'],
          ['Высота от пола, мм', String(Math.round(p.heightFromFloorMm))],
          ['До угла, мм', Number.isFinite(corner) ? `${Math.round(corner)}${p.wall?.accuracy === 'exact' ? '' : ' (≈)'}` : '—'],
          ['Координаты, мм', `${Math.round(p.position.x)}; ${Math.round(p.position.y)}; ${Math.round(p.position.z)}`],
          ['Привязка', p.wall ? `${p.wall.elementId}${p.wall.accuracy === 'exact' ? '' : ' (AABB)'}` : 'поверхность'],
        ];
        for (const [k, v] of rows) {
          const row = el('div', 'kv', k + ': ');
          row.appendChild(el('b', null, v));
          card.appendChild(row);
        }
      }
    }
    this._syncToolPanel();
    this._renderPoints();
  }

  // Перемещение точки вдоль стены: сохраняем высоту и сторону от оси, меняем
  // расстояние до ближайшего угла. Для неточной (AABB) рамки помечаем (≈).
  updateSelectedCornerDistance(distanceMm) {
    const p = getPoint(this.state, this.selectedPointId);
    if (!p || !p.wall) return null;
    const element = this.model.elements.find((e) => e.id === p.wall.elementId);
    if (!element) return null;
    const plan = wallPlan(element);
    if (!plan) return null;
    const d = Math.max(0, Math.min(Number(distanceMm) || 0, plan.lengthMm));
    const dir = plan.dir || (plan.axis === 'x' ? { x: 1, y: 0 } : { x: 0, y: 1 });
    const normal = plan.normal || { x: -dir.y, y: dir.x };
    const offset = p.wall.offsetSignedMm || 0;
    const along = p.wall.nearestCorner === 'B' ? Math.max(0, plan.lengthMm - d) : d;
    const position = {
      x: plan.cornerA.x + dir.x * along + normal.x * offset,
      y: plan.cornerA.y + dir.y * along + normal.y * offset,
      z: p.position.z,
    };
    const detected = pointOnWallPlan(position, plan);
    const updated = {
      ...p,
      position,
      wall: { ...p.wall, alongMm: detected.alongMm, offsetSignedMm: detected.offsetSignedMm, nearestCornerDistanceMm: detected.nearestCornerDistanceMm },
    };
    updatePoint(this.state, p.id, { position: updated.position, wall: updated.wall });
    this._refreshElectrical({ rebuild: true });
    this.selectPoint(p.id);
    this.setStatus(`Точка ${p.id}: до угла ${Math.round(updated.wall.nearestCornerDistanceMm)} мм`);
    return updated;
  }

  clearSelection() {
    this.selectedElementId = null; this.selectedPointId = null;
    this.viewer.selectElement(null); this.viewer.highlightPoint(null);
    $('selection-card')?.classList.add('hidden');
    this._syncToolPanel();
    this._renderPoints();
  }

  _storeyElevation(storeyId) {
    const s = this.model?.storeys.find((x) => x.id === storeyId);
    return s ? s.elevationMm : 0;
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
    if (!SURFACE_CATEGORIES.has(element.category)) {
      throw new ImportError('BAD_SURFACE', `Электроточки размещаются только на элементах категорий: ${surfaceCategoryLabels().join(', ')}.`);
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
    this._refreshElectrical({ rebuild: true });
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
    if (!element || !SURFACE_CATEGORIES.has(element.category)) return null;
    try {
      const point = this.placePointSpec({
        type, elementId: element.id, x: hit.ifcPoint.x, y: hit.ifcPoint.y, heightMm,
        orientation: this._normalToIfc(hit.normal),
      });
      if (point) this.selectPoint(point.id);
      return point;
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
    this._refreshElectrical({ rebuild: true });
  }

  deleteSelectedPoint() {
    if (!this.selectedPointId) return;
    removePoint(this.state, this.selectedPointId);
    this.selectedPointId = null;
    this.viewer.highlightPoint(null);
    this._refreshElectrical({ rebuild: true });
  }

  buildCables(opts, { announce = true } = {}) {
    const options = {
      cableHeightMm: this.cableSettings.cableHeightMm,
      slackPercent: this.cableSettings.slackPercent,
      ...(opts || {}),
      storeyElevations: this.storeyElevationMap(),
    };
    let cables;
    try {
      // buildCablesModel сам сохраняет ручные кабели и продолжает нумерацию
      // после максимального ручного ID.
      cables = buildCablesModel(this.state, options);
    } catch (err) {
      this.setStatus(describeImportError(err), true);
      return [];
    }
    this.state.cables = cables;
    this.viewer.setCables(cables);
    this._applyPointVisibility();
    this._renderCableSummary();
    this._renderSpec();
    if (announce) {
      const skipped = this.state.routing?.skipped?.length || 0;
      const extra = skipped ? `, пропущено (нет отметки этажа): ${skipped}` : '';
      this.setStatus(`Построено кабельных участков: ${cables.length}${extra}`);
    }
    return cables;
  }

  _refreshElectrical({ rebuild = false } = {}) {
    this.viewer.setElectricalPoints(this.state.points);
    let rebuilt = false;
    // Авторасчёт запускаем только после изменения точек и без сообщения в
    // статусе: иначе размещение/правка точки затирались строкой «Построено…».
    // Загрузка/импорт сессии ничего не пересчитывают и не вызывают setCables дважды.
    if (rebuild && this.state.cables.length) {
      this.buildCables(
        {
          cableHeightMm: this.cableSettings.cableHeightMm,
          slackPercent: this.cableSettings.slackPercent,
        },
        { announce: false },
      );
      rebuilt = true;
    } else {
      this.viewer.setCables(this.state.cables);
    }
    this._applyPointVisibility();
    this._renderPoints();
    if (!rebuilt) this._renderSpec();
  }

  _renderPoints() {
    const wrap = $('points-list');
    if (!wrap) return;
    clear(wrap);
    const count = $('points-count');
    if (count) count.textContent = String(this.state.points.length);
    if (!this.state.points.length) {
      wrap.appendChild(el('div', 'hint', 'Нет точек. Выберите инструмент и кликните по стене или панели.'));
      this._renderCableSummary();
      return;
    }
    for (const p of this.state.points) {
      const div = el('div', 'list-item' + (p.id === this.selectedPointId ? ' active' : ''));
      div.appendChild(el('span', 'badge ' + (POINT_TYPES[p.type] ? p.type : ''), p.type));
      div.appendChild(el('span', 'id', p.id));
      const wallDist = p.wall?.nearestCornerDistanceMm;
      const wallInfo = p.wall && Number.isFinite(wallDist)
        ? ` · ${Math.round(wallDist)}${p.wall.accuracy === 'exact' ? '' : '≈'}`
        : '';
      div.appendChild(el('span', 'meta', `H ${Math.round(p.heightFromFloorMm)}${wallInfo}`));
      div.title = `${POINT_TYPES[p.type]?.label || p.type} ${p.id}`;
      div.addEventListener('click', () => this.selectPoint(p.id));
      wrap.appendChild(div);
    }
    this._renderCableSummary();
  }

  _renderCableSummary() {
    const elSummary = $('cable-summary');
    if (!elSummary) return;
    const cables = this.state.cables || [];
    const total = cables.reduce((sum, c) => sum + (c.lengthMm || 0), 0);
    elSummary.textContent = cables.length
      ? `${cables.length} кабелей · ${(total / 1000).toFixed(2)} м без запаса`
      : 'Кабели не рассчитаны. Инструмент «Кабель» или «Авторасчёт».';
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
    schedule(this, () => URL.revokeObjectURL(a.href), 1000);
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

  // Освободить все ресурсы приложения (WASM-модель, сцена, обработчики,
  // отложенные задачи и ожидающий requestAnimationFrame). Повторный вызов
  // безопасен: асинхронная загрузка может завершиться после dispose().
  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    try { window.removeEventListener('keydown', this._onKeyDown); } catch { /* ignore */ }
    try { if (this._onWindowResize) window.removeEventListener('resize', this._onWindowResize); } catch { /* ignore */ }
    if (this._hoverRaf) {
      try { cancelAnimationFrame(this._hoverRaf); } catch { /* ignore */ }
      this._hoverRaf = 0;
    }
    this._hoverEvent = null;
    for (const id of this._timers || []) {
      try { clearTimeout(id); } catch { /* ignore */ }
    }
    this._timers?.clear();
    this._resizeDebounce = 0;
    if (this._statusTimer) { clearInterval(this._statusTimer); this._statusTimer = null; }
    if (this.model) { disposeModel(this.model); this.model = null; }
    this.viewer.dispose();
    document.body.dataset.ready = '';
    try { if (window.__poc?.app === this) delete window.__poc; } catch { /* ignore */ }
  }

  setStatus(msg, isError = false) {
    if (this._disposed) return;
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
        while (!app._disposed && document.body.dataset.ready !== '1' && Date.now() - t0 < 30000) { await new Promise((r) => setTimeout(r, 30)); }
        if (app._disposed) throw new Error('app disposed');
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
          planMode: app.planMode,
          viewMode: app.viewer.viewMode,
          tool: app.tool,
          fps: app.viewer.getFps(),
          visibleCategories: app.viewer.getCategoryVisibility(),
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
      getVisibleElementCount() {
        let n = 0;
        for (const id of app.viewer._productIndex.keys()) if (app.viewer.isProductVisible(id)) n++;
        return n;
      },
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
      setPlanMode(enabled, storeyId) {
        if (storeyId) app.setActiveStorey(storeyId);
        return app.togglePlan(enabled);
      },
      setTool(tool) { app.setTool(tool); return app.tool; },
      setCategoryVisible(category, visible) { app.viewer.setCategoryVisible(category, visible); const cb = document.querySelector(`#categories input[data-category="${category}"]`); if (cb) cb.checked = !!visible; return category; },
      getCameraState() { return app.viewer.getCameraState(); },
      focus(idOrPoint) {
        if (typeof idOrPoint === 'string') return app.viewer.focusElement(Number(idOrPoint) || idOrPoint);
        return app.viewer.focusIfcPoint(idOrPoint);
      },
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
