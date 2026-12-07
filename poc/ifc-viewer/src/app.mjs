// Оркестратор PoC: IFC-загрузка, 3D-просмотр, электротехнический слой, UI.
import { Viewer } from './viewer.mjs';
import { loadIfcModel } from './ifc-loader.mjs';
import {
  createElectricalState, addPoint, removePoint, updatePoint, getPoint,
  buildCables as buildCablesModel, computeSpecification, exportElectricalData, importElectricalData,
  POINT_TYPES, pointTypeConfig,
} from './electrical.mjs';
import { wallPlan, pointOnWallPlan, ifcToGraphics, graphicsToIfc } from './geometry-math.mjs';
import { packElectricalAsDinprojEntries } from './dinproj-compat.mjs';
import { HOUSE_IFC_BASE64 } from './house-ifc-data.mjs';

function b64ToBytes(b64) {
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return arr;
}
const $ = (id) => document.getElementById(id);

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
    this._wireUi();
    this._wireCanvas();
    this._exposeApi();
  }

  // ---- UI -------------------------------------------------------------------
  _wireUi() {
    $('btn-open').addEventListener('click', () => $('file-input').click());
    $('file-input').addEventListener('change', async (e) => {
      const f = e.target.files?.[0];
      if (f) { const buf = new Uint8Array(await f.arrayBuffer()); await this.loadModelBytes(buf, f.name); }
    });
    $('btn-import').addEventListener('click', () => $('json-input').click());
    $('json-input').addEventListener('change', async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      try { const data = JSON.parse(await f.text()); this.loadElectrical(data); }
      catch (err) { this.setStatus('Ошибка импорта JSON: ' + err.message, true); }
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
    $('height-input').addEventListener('input', () => {
      if (this.selectedPointId && this.state.points.some((p) => p.id === this.selectedPointId)) {
        this.updateSelectedHeight(Number($('height-input').value));
      }
    });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Delete' && this.selectedPointId) this.deleteSelectedPoint();
    });
    this._buildTools();
  }

  _buildTools() {
    const tools = [
      ['select', 'Указатель'], ['socket', 'Розетка'], ['switch', 'Выключатель'],
      ['light', 'Светильник'], ['junction', 'Коробка'], ['panel', 'Щит'],
    ];
    const wrap = $('tools');
    wrap.innerHTML = '';
    for (const [key, label] of tools) {
      const b = document.createElement('button');
      b.className = 'tool' + (key === this.tool ? ' active' : '');
      b.dataset.tool = key; b.textContent = label;
      b.addEventListener('click', () => this.setTool(key));
      wrap.appendChild(b);
    }
  }

  setTool(tool) {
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
  async loadModelBytes(bytes, fileName) {
    this.setStatus('Загрузка IFC…');
    const t0 = performance.now();
    const model = await loadIfcModel(bytes, { fileName });
    const t1 = performance.now();
    this.model = model;
    this.viewer.setModel(model);
    const t2 = performance.now();
    this.timings = { parseMs: Math.round(t1 - t0), buildMeshesMs: Math.round(t2 - t1) };

    this.state = createElectricalState({ modelName: fileName, schema: model.schema });
    this.selectedElementId = null; this.selectedPointId = null;
    this.viewer.selectElement(null); this.viewer.highlightPoint(null);
    this.viewer.setElectricalPoints([]); this.viewer.setCables([]);

    this._renderStoreys();
    this._renderCategories();
    this._renderInfo();
    this._renderPoints();
    this._renderSpec();
    this._syncViewButtons();

    // активный этаж — самый нижний
    if (model.storeys.length) {
      const first = model.storeys[0];
      this.setActiveStorey(first.id);
    } else {
      this.setActiveStorey('all');
    }
    document.body.dataset.ready = '1';
    this.setStatus(`Загружено: ${fileName} — ${model.schema}, элементов ${model.elements.length}`);
  }

  async loadDefaultModel() {
    await this.loadModelBytes(b64ToBytes(HOUSE_IFC_BASE64), 'house.ifc');
  }

  _floorZForElement(productId) {
    const el = this.model?.elements.find((e) => e.id === productId);
    return this._floorZ(el);
  }
  _floorZ(el) {
    if (!el) return 0;
    const s = this.model.storeys.find((x) => x.id === el.storeyId);
    return s ? s.elevationMm : 0;
  }

  // ---- Панели ---------------------------------------------------------------
  _renderInfo() {
    const m = this.model;
    const u = m.units;
    const lenUnit = u.lengthPrefix ? u.lengthPrefix + 'METRE' : 'METRE';
    $('model-info').innerHTML =
      `<b>${m.schema}</b> · единицы длины: <b>${lenUnit}</b> (×${u.scaleToMm} → мм) · ` +
      `элементов: <b>${m.stats.elementCount}</b> · треугольников: <b>${m.stats.triangleCount}</b> · ` +
      `этажей: <b>${m.storeys.length}</b>`;
  }

  _renderStoreys() {
    const wrap = $('storeys'); wrap.innerHTML = '';
    const allBtn = document.createElement('button');
    allBtn.className = 'storey' + (this.activeStoreyId === 'all' ? ' active' : '');
    allBtn.textContent = `Все этажи`;
    allBtn.addEventListener('click', () => this.setActiveStorey('all'));
    wrap.appendChild(allBtn);
    for (const s of this.model.storeys) {
      const b = document.createElement('button');
      b.className = 'storey' + (this.activeStoreyId === s.id ? ' active' : '');
      b.textContent = `${s.name} (${Math.round(s.elevationMm)} мм)`;
      b.addEventListener('click', () => this.setActiveStorey(s.id));
      wrap.appendChild(b);
    }
  }

  _renderCategories() {
    const wrap = $('categories'); wrap.innerHTML = '';
    const counts = this.model.stats.categoryCounts;
    const labels = { wall: 'Стены', slab: 'Перекрытия', window: 'Окна', door: 'Двери', space: 'Помещения', roof: 'Крыша', column: 'Колонны', beam: 'Балки', stair: 'Лестницы' };
    for (const [key, n] of Object.entries(counts)) {
      const div = document.createElement('div');
      div.className = 'cat-row';
      div.innerHTML = `<span class="dot ${key}"></span> ${labels[key] || key}: <b>${n}</b>`;
      wrap.appendChild(div);
    }
  }

  setActiveStorey(storeyId) {
    this.activeStoreyId = storeyId;
    this.viewer.setActiveStorey(storeyId);
    document.querySelectorAll('#storeys .storey').forEach((b, i) => {
      const isAll = i === 0;
      b.classList.toggle('active', isAll ? storeyId === 'all' : false);
    });
    // точная подсветка кнопок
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
    const el = this.model.elements.find((e) => e.id === productId);
    const card = $('selection-card');
    if (!el) { card.classList.add('hidden'); return; }
    const d = el.bboxIFC ? el.bboxIFC.dims : { x: 0, y: 0, z: 0 };
    const st = this.model.storeys.find((s) => s.id === el.storeyId);
    card.classList.remove('hidden');
    card.innerHTML =
      `<h4>${el.name || el.typeName}</h4>` +
      `<div class="kv">Тип: <b>${el.typeName}</b></div>` +
      `<div class="kv">Категория: <b>${el.category}</b></div>` +
      `<div class="kv">expressID: <b>${el.id}</b></div>` +
      `<div class="kv">GlobalId: <b>${el.globalId || '—'}</b></div>` +
      `<div class="kv">Этаж: <b>${st ? st.name : '—'}</b></div>` +
      `<div class="kv">Габариты, мм: <b>${Math.round(d.x)} × ${Math.round(d.y)} × ${Math.round(d.z)}</b></div>`;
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

  // Детерминированное размещение по спецификации (используется тестами и API).
  placePointSpec(spec) {
    const el = this.model.elements.find((e) => e.id === spec.elementId);
    if (!el) throw new Error('Элемент не найден: ' + spec.elementId);
    const storey = this.model.storeys.find((s) => s.id === el.storeyId);
    const floorZ = storey ? storey.elevationMm : 0;
    let position;
    if (spec.position) position = { ...spec.position };
    else {
      const heightMm = spec.heightMm ?? pointTypeConfig(spec.type).defaultHeightMm;
      position = { x: spec.x, y: spec.y, z: floorZ + heightMm };
    }
    let wall = null;
    if (el.category === 'wall' && el.bboxIFC) {
      const plan = wallPlan(el.bboxIFC);
      wall = pointOnWallPlan({ x: position.x, y: position.y, z: position.z }, plan);
    }
    const heightFromFloorMm = spec.heightMm ?? (position.z - floorZ);
    const point = addPoint(this.state, {
      type: spec.type, position, elementId: el.id, elementGlobalId: el.globalId,
      elementCategory: el.category, storeyId: el.storeyId, storeyName: storey ? storey.name : null,
      heightFromFloorMm, wall, orientation: spec.orientation || null,
    });
    this._refreshElectrical();
    return exportElectricalData(this.state).points.find((x) => x.id === point.id);
  }

  placeAtScreen(type, clientX, clientY, heightMm) {
    const hit = this.viewer.pick(clientX, clientY);
    if (!hit || hit.kind !== 'element') return null;
    const el = this.model.elements.find((e) => e.id === hit.productId);
    if (!el || (el.category !== 'wall' && el.category !== 'slab')) return null;
    try {
      return this.placePointSpec({
        type, elementId: el.id, x: hit.ifcPoint.x, y: hit.ifcPoint.y, heightMm,
        orientation: this._normalToIfc(hit.normal),
      });
    } catch (e) { return null; }
  }

  updateSelectedHeight(heightMm) {
    const p = getPoint(this.state, this.selectedPointId);
    if (!p) return;
    const storey = this.model.storeys.find((s) => s.id === p.storeyId);
    const floorZ = storey ? storey.elevationMm : 0;
    updatePoint(this.state, p.id, { heightFromFloorMm: heightMm, position: { x: p.position.x, y: p.position.y, z: floorZ + heightMm } });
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
    const cables = buildCablesModel(this.state, opts || { cableHeightMm: 2300, slackPercent: 10 });
    this.viewer.setCables(cables);
    this._renderSpec();
    this.setStatus(`Построено кабельных участков: ${cables.length}`);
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
    const wrap = $('points-list'); wrap.innerHTML = '';
    if (!this.state.points.length) { wrap.innerHTML = '<div class="muted">Нет точек. Выберите инструмент и кликните по стене.</div>'; return; }
    for (const p of this.state.points) {
      const div = document.createElement('div');
      div.className = 'pt-row' + (p.id === this.selectedPointId ? ' active' : '');
      const wallInfo = p.wall ? ` · до угла ${Math.round(p.wall.nearestCornerDistanceMm)} мм` : '';
      div.innerHTML = `<span class="badge ${p.type}">${p.type}</span> <b>${p.id}</b> · H ${Math.round(p.heightFromFloorMm)} мм${wallInfo}`;
      div.addEventListener('click', () => this.selectPoint(p.id));
      wrap.appendChild(div);
    }
  }

  _renderSpec() {
    const spec = computeSpecification(this.state);
    const wrap = $('spec');
    let html = '<table class="spec"><thead><tr><th>Тип</th><th>Кол-во</th></tr></thead><tbody>';
    for (const row of spec.points) html += `<tr><td>${row.label}</td><td>${row.count}</td></tr>`;
    html += '</tbody></table>';
    html += `<div class="totals">Точек: <b>${spec.totals.points}</b> · Кабелей: <b>${spec.totals.cables}</b> · ` +
      `Длина: <b>${(spec.totals.cableLengthMm / 1000).toFixed(2)} м</b> (с запасом ${(spec.totals.cableLengthWithSlackMm / 1000).toFixed(2)} м)</div>`;
    if (spec.cables.length) {
      html += '<table class="spec small"><thead><tr><th>Кабель</th><th>От</th><th>До</th><th>Длина, м</th></tr></thead><tbody>';
      for (const c of spec.cables) html += `<tr><td>${c.id}</td><td>${c.fromId}</td><td>${c.toId}</td><td>${(c.lengthMm / 1000).toFixed(2)}</td></tr>`;
      html += '</tbody></table>';
    }
    wrap.innerHTML = html;
  }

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

  loadElectrical(data) {
    const st = importElectricalData(data);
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
      out = document.createElement('pre'); out.id = 'dinproj-out'; out.className = 'dinproj-out';
      $('right').appendChild(out);
    }
    out.textContent =
      `Структура фрагмента DINPROJ:\n` +
      Object.keys(entries).map((k) => '  ' + k + (k === 'manifest.json' ? '  → ' + JSON.stringify(entries[k].electrical) : `  (${entries[k].points?.length ?? '?'} точек)`)).join('\n');
    console.log('DINPROJ fragment', entries);
    this.lastDinproj = entries;
    return entries;
  }

  setStatus(msg, isError = false) {
    const el = $('status');
    if (el) { el.textContent = msg; el.classList.toggle('error', isError); }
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
        };
      },
      getStoreys() { return app.model?.storeys.map((s) => ({ id: s.id, name: s.name, elevationMm: s.elevationMm })); },
      getElements(category) { return (app.model?.elements || []).filter((e) => !category || e.category === category).map((e) => ({ id: e.id, globalId: e.globalId, typeName: e.typeName, category: e.category, storeyId: e.storeyId, dims: e.bboxIFC?.dims, center: e.bboxIFC?.center })); },
      setActiveStorey(id) { app.setActiveStorey(id); return app.activeStoreyId; },
      getVisibleElementCount() { let n = 0; for (const meshes of app.viewer.elementMeshes.values()) if (meshes.some((m) => m.visible)) n++; return n; },
      selectElement(id) { app.selectElement(id); return app.selectedElementId; },
      getSelectedElement() { return app.selectedElementId; },
      placePoint(spec) { return app.placePointSpec(spec); },
      pickAtScreen(x, y) { const h = app.viewer.pick(x, y); return h ? { kind: h.kind, productId: h.productId, category: h.category, ifcPoint: h.ifcPoint } : null; },
      placeAtScreen(type, x, y, h) { return app.placeAtScreen(type, x, y, h); },
      getElectrical() { return exportElectricalData(app.state); },
      importElectrical(data) { return exportElectricalData(app.loadElectrical(data)); },
      clearElectrical() { app.state = createElectricalState({ modelName: app.model.modelName, schema: app.model.schema }); app._refreshElectrical(); },
      buildCables(opts) { return app.buildCables(opts); },
      getSpecification() { const s = computeSpecification(app.state); s.cables = s.cables; return s; },
      setProjection(kind) { app.viewer.setProjection(kind); return app.viewer.projection; },
      toggleProjection() { return app.viewer.toggleProjection(); },
      setTopView() { app.viewer.setTopView(); return app.viewer.viewMode; },
      setRoomsVisible(v) { return app.toggleRooms(v); },
      getCamera() { const c = app.viewer.camera; return { type: c.isOrthographicCamera ? 'ortho' : 'persp', position: { x: c.position.x, y: c.position.y, z: c.position.z } }; },
      ifcToGraphics(p) { return ifcToGraphics(p); },
      graphicsToIfc(g) { return graphicsToIfc(g); },
      pointWorld(pointId) { const p = app.state.points.find((x) => x.id === pointId); if (!p) return null; const g = ifcToGraphics(p.position); return g; },
      getStats() { return { ...app.timings, triangles: app.model?.stats.triangleCount, elementCount: app.model?.elements.length, fps: app.viewer.getFps() }; },
      showDinproj() { return app.showDinproj(); },
    };
  }
}
