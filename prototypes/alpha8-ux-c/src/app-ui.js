/* ALPHA8-UX-C · Оболочка приложения: компоновка, события, поиск, панели, адаптивность.
   Экспериментальный прототип. Данные условные, изменения — только в памяти до перезагрузки. */

(() => {
  'use strict';

  const state = App.state;
  const esc = App.esc;
  let palItems = [];
  let palIdx = 0;
  let lastWidth = window.innerWidth;

  // ---------- Вспомогательные ----------
  function el(id) { return document.getElementById(id); }

  function moduleTitle(id) {
    const m = App.MODULES.find(x => x.id === id);
    return m ? m.name : id;
  }
  function captureScroll() {
    const out = {};
    for (const id of ['leftBody', 'rightBody', 'canvasScroll']) {
      const n = el(id);
      if (n) out[id] = { top: n.scrollTop, left: n.scrollLeft };
    }
    return out;
  }
  function restoreScroll(st, resetCanvas) {
    if (!st) return;
    for (const id of ['leftBody', 'rightBody']) {
      const s = st[id]; const n = el(id);
      if (s && n) n.scrollTop = s.top;
    }
    const c = el('canvasScroll'); const cs = st.canvasScroll;
    if (c && cs) {
      if (resetCanvas) { c.scrollTop = 0; c.scrollLeft = 0; }
      else { c.scrollTop = cs.top; c.scrollLeft = cs.left; }
    }
  }

  // ---------- Разметка оболочки ----------
  function leftContent() {
    if (state.ui.leftTab === 'catalog') {
      const g = state.catalogKind || 'all';
      return `<div class="pane-toolbar"><span class="pane-title">Каталог оборудования</span><span class="demo-chip">ДЕМО</span></div>
        <div class="pane-filter"><select class="input" data-catalog-kind aria-label="Категория каталога">
          ${Data.CATALOG_GROUPS.map(gr => `<option value="${gr.id}" ${gr.id === g ? 'selected' : ''}>${esc(gr.label)}</option>`).join('')}
        </select></div>
        ${Views.library(App.ctx(), true)}
        <p class="pane-hint">Условные позиции без артикулов и производителей. Добавление в проект не реализовано.</p>`;
    }
    return `<div class="pane-toolbar"><span class="pane-title">Структура проекта</span><span class="pane-note">демо-проект</span></div>
      ${App.renderTree()}`;
  }

  function issuesPanelHtml() {
    const errors = Data.ISSUES.filter(i => i.sev === 'error').length;
    const warns = Data.ISSUES.filter(i => i.sev === 'warn').length;
    return `<div class="issues-panel" role="dialog" aria-label="Замечания прототипа">
      <div class="issues-head">
        <span class="issues-title">${Icons.get('warning', 14)} Замечания прототипа <span class="demo-chip">ДЕМО</span></span>
        <span class="issues-sub">${errors} ошибка · ${warns} предупреждения · условные демонстрационные замечания, не электрический расчёт</span>
        <button class="icon-btn" data-action="issue-close" title="Закрыть замечания" aria-label="Закрыть замечания">${Icons.get('close', 14)}</button>
      </div>
      <div class="issues-list">${Data.ISSUES.map(iss => `<button class="issue-row ${iss.sev}" data-goto="issue" data-id="${iss.id}">
        <span class="issue-ico">${Icons.get(iss.sev === 'error' ? 'error' : 'warning', 15)}</span>
        <span class="issue-main"><b>${esc(iss.title)}</b><em>${esc(iss.detail)}</em></span>
        <span class="issue-go">${Icons.get('chevronRight', 13)}</span>
      </button>`).join('')}</div>
    </div>`;
  }

  function shellHtml() {
    const ui = state.ui;
    const ctx = App.ctx();
    const focus = ui.focus;
    const errors = Data.ISSUES.filter(i => i.sev === 'error').length;
    const warns = Data.ISSUES.filter(i => i.sev === 'warn').length;
    const railW = ui.railExpanded ? 176 : 48;
    const styleVars = `--rail-w:${railW}px;--left-w:${ui.leftOpen ? ui.leftW : 0}px;--right-w:${ui.rightOpen && !ui.inspectorFloating ? ui.rightW : 0}px;`;

    const rail = `<nav class="rail ${ui.railExpanded ? 'expanded' : ''}" aria-label="Модули проекта">
      <div class="rail-items">
        ${App.MODULES.map(m => `<button class="rail-btn ${state.module === m.id ? 'active' : ''}" data-module="${m.id}" title="${esc(m.name)}${m.id === 'panel' ? '' : ' · демо Alpha 9–11'}" aria-pressed="${state.module === m.id ? 'true' : 'false'}">
          <span class="rail-ico">${Icons.get(m.icon, 18)}</span>
          <span class="rail-lbl">${esc(m.name)}</span>
          ${m.id === 'panel' ? '' : '<span class="rail-demo">ДЕМО</span>'}
        </button>`).join('')}
      </div>
      <div class="rail-foot">
        <button class="rail-toggle" data-rail-toggle title="${ui.railExpanded ? 'Свернуть меню модулей' : 'Развернуть меню модулей'}" aria-label="${ui.railExpanded ? 'Свернуть меню модулей' : 'Развернуть меню модулей'}">
          ${Icons.get(ui.railExpanded ? 'chevronLeft' : 'chevronRight', 14)}
          <span class="rail-lbl">Свернуть меню</span>
        </button>
      </div>
    </nav>`;

    const left = ui.leftOpen ? `<aside class="dock left" id="leftDock" style="flex-basis:${ui.leftW}px;width:${ui.leftW}px" aria-label="Панель проекта">
      <div class="dock-head">
        <div class="dock-tabs" role="tablist" aria-label="Разделы левой панели">
          <button class="dock-tab ${ui.leftTab === 'tree' ? 'active' : ''}" data-left-tab="tree" role="tab" aria-selected="${ui.leftTab === 'tree'}">${Icons.get('tree', 13)}<span>Проект</span></button>
          <button class="dock-tab ${ui.leftTab === 'catalog' ? 'active' : ''}" data-left-tab="catalog" role="tab" aria-selected="${ui.leftTab === 'catalog'}">${Icons.get('library', 13)}<span>Каталог</span></button>
        </div>
        <button class="icon-btn" data-collapse="left" title="Свернуть панель проекта" aria-label="Свернуть панель проекта">${Icons.get('chevronLeft', 14)}</button>
      </div>
      <div class="dock-body" id="leftBody">${leftContent()}</div>
      <div class="resize-handle" data-resize="left" title="Изменить ширину панели" role="separator" aria-orientation="vertical"></div>
    </aside>` : '';

    const rightStyle = ui.inspectorFloating
      ? (() => {
          if (!ui.floatPos) ui.floatPos = { x: Math.max(12, window.innerWidth - ui.rightW - 24), y: 64 };
          return `left:${ui.floatPos.x}px;top:${ui.floatPos.y}px;width:${Math.max(280, ui.rightW)}px`;
        })()
      : `flex-basis:${ui.rightW}px;width:${ui.rightW}px`;
    const right = ui.rightOpen ? `<aside class="dock right ${ui.inspectorFloating ? 'floating' : ''}" id="rightDock" style="${rightStyle}" aria-label="Инспектор">
      <div class="dock-head" ${ui.inspectorFloating ? 'data-drag-float title="Перетащите панель за заголовок"' : ''}>
        <div class="dock-tabs" role="tablist" aria-label="Разделы инспектора">
          <button class="dock-tab ${ui.inspTab === 'props' ? 'active' : ''}" data-insp-tab="props" role="tab" aria-selected="${ui.inspTab === 'props'}">${Icons.get('inspector', 13)}<span>Свойства</span></button>
          <button class="dock-tab ${ui.inspTab === 'relations' ? 'active' : ''}" data-insp-tab="relations" role="tab" aria-selected="${ui.inspTab === 'relations'}">${Icons.get('link', 13)}<span>Связи</span></button>
          <button class="dock-tab ${ui.inspTab === 'layers' ? 'active' : ''}" data-insp-tab="layers" role="tab" aria-selected="${ui.inspTab === 'layers'}">${Icons.get('layers', 13)}<span>Слои</span></button>
        </div>
        <div class="dock-head-actions">
          <button class="icon-btn" data-insp-mode title="${ui.inspectorFloating ? 'Закрепить инспектор справа' : 'Открепить инспектор (плавающая панель)'}" aria-label="${ui.inspectorFloating ? 'Закрепить инспектор справа' : 'Открепить инспектор'}">${Icons.get(ui.inspectorFloating ? 'dock' : 'float', 14)}</button>
          <button class="icon-btn" data-collapse="right" title="Свернуть инспектор" aria-label="Свернуть инспектор">${Icons.get('chevronRight', 14)}</button>
        </div>
      </div>
      <div class="dock-body inspector" id="rightBody">${App.renderInspector()}</div>
      ${ui.inspectorFloating ? '' : '<div class="resize-handle right" data-resize="right" title="Изменить ширину инспектора" role="separator" aria-orientation="vertical"></div>'}
    </aside>` : '';

    const edgeLeft = (!ui.leftOpen && !focus) ? `<button class="edge-restore left" data-restore="left" title="Показать панель проекта" aria-label="Показать панель проекта">${Icons.get('tree', 14)}<span>Проект</span></button>` : '';
    const edgeRight = (!ui.rightOpen && !focus) ? `<button class="edge-restore right" data-restore="right" title="Показать инспектор" aria-label="Показать инспектор">${Icons.get('inspector', 14)}<span>Инспектор</span></button>` : '';
    const edgeRail = (!ui.railExpanded && !focus) ? '' : '';

    const topbar = `<header class="topbar">
      <div class="brand" title="Точно · DIN Studio · прототип ALPHA8-UX-C">
        <span class="brand-mark">${Icons.get('panel', 16)}</span>
        <b>Точно</b><span class="brand-sub">DIN Studio · прототип ALPHA8-UX-C</span>
      </div>
      <button class="search-trigger" data-action="palette" title="Поиск по проекту и каталогу (Ctrl+K)">
        ${Icons.get('search', 14)}<span class="stxt">Поиск по проекту и каталогу…</span><kbd>Ctrl K</kbd>
      </button>
      <div class="top-actions">
        <button class="top-btn ${ui.issuesOpen ? 'active' : ''}" data-action="issues" title="Демонстрационные замечания прототипа">
          ${Icons.get('warning', 14)}<span>${errors}</span><span class="top-div">/</span><span>${warns}</span><span class="top-lbl">замечания</span>
        </button>
        <button class="top-btn ${focus ? 'active' : ''}" data-action="focus" title="Режим фокусировки: скрыть панели, оставить рабочее полотно">
          ${Icons.get(focus ? 'exitFocus' : 'focus', 14)}<span>${focus ? 'Выйти из фокуса' : 'Фокус'}</span>
        </button>
      </div>
    </header>`;

    const main = `<div class="main">
      <div class="module-bar" id="moduleBar">${Views.toolbar(state.module, ctx)}</div>
      <div class="canvas-wrap" id="canvasWrap">
        <div class="canvas-scroll" id="canvasScroll">
          <div class="canvas-host">${Views.render(state.module, ctx)}</div>
        </div>
        ${ui.issuesOpen ? issuesPanelHtml() : ''}
      </div>
    </div>`;

    const b = App.building();
    const p = App.panel();
    const f = App.floor();
    const status = `<footer class="statusbar">
      <span class="st">${Icons.get('folder', 12)} ${esc(Data.state.project.name)}</span>
      <span class="st">${esc(moduleTitle(state.module))}</span>
      <span class="st">${esc(b.name)} · ${esc(p.name)} · ${esc(f.name)}</span>
      <span class="st grow">${Icons.get('link', 12)} ${esc(App.selLabel())}</span>
      <span class="st dirty ${state.dirty ? '' : 'hidden'}" id="dirtyFlag">изменения не сохранены (демо)</span>
      <span class="st demo">ДЕМО · данные условные</span>
    </footer>`;

    return `<div class="app ${focus ? 'focus' : ''}" style="${styleVars}">
      ${topbar}
      <div class="shell">
        ${edgeRail}${rail}${edgeLeft}${left}${main}${right}${edgeRight}
      </div>
      ${status}
    </div>`;
  }

  function applyLayers() {
    const wrap = el('canvasWrap');
    if (!wrap) return;
    const L = state.layers;
    wrap.classList.toggle('hide-labels', !L.labels);
    wrap.classList.toggle('hide-dimensions', !L.dimensions);
    wrap.classList.toggle('hide-wires', !L.wires);
    wrap.classList.toggle('hide-routes', !L.routes);
    wrap.classList.toggle('hide-issues', !L.issues);
  }

  function updateDirtyFlag() {
    const d = el('dirtyFlag');
    if (!d) return;
    d.classList.toggle('hidden', !state.dirty);
  }

  function renderAll(opts) {
    const app = el('app');
    if (!app) return;
    const prev = captureScroll();
    app.innerHTML = shellHtml();
    restoreScroll(prev, opts && opts.resetCanvas);
    applyLayers();
  }
  App.rerender = renderAll;

  // ---------- Навигация ----------
  function setModule(id) {
    if (state.module === id) return;
    state.module = id;
    renderAll({ resetCanvas: true });
  }

  function handleTreeClick(node) {
    const kind = node.dataset.treeNode;
    const id = node.dataset.id;
    const ex = state.expanded;
    if (kind === 'project') { ex.root = !ex.root; renderAll(); return; }
    if (kind === 'building') { App.navigateTo('building', id); return; }
    if (kind === 'group' || kind === 'rail') { ex[id] = !ex[id]; renderAll(); return; }
    if (kind === 'panel') { App.select('panel', id); return; }
    if (kind === 'floor') { App.select('floor', id); return; }
    if (kind === 'dev') { App.select('dev', id); return; }
    if (kind === 'point') { App.select('point', id); return; }
  }

  function openPalette() {
    state.paletteOpen = true;
    const root = el('paletteRoot');
    if (!root) return;
    root.innerHTML = `<div class="palette-mask">
      <div class="palette" role="dialog" aria-modal="true" aria-label="Поиск по проекту и каталогу">
        <div class="palette-top">${Icons.get('search', 15)}
          <input id="paletteInput" placeholder="Поиск: щиты, аппараты, точки, линии, каталог…" autocomplete="off" spellcheck="false" aria-label="Поисковый запрос">
          <kbd>Esc</kbd>
        </div>
        <div class="plist" id="paletteList"></div>
        <div class="palette-foot">Демо-поиск по условным данным · ${Data.POINTS.length} точек · ${Data.CIRCUITS.length} линий · ${Data.CATALOG.length} позиций каталога</div>
      </div>
    </div>`;
    renderPaletteResults('');
    const input = el('paletteInput');
    if (input) input.focus();
  }
  function closePalette() {
    state.paletteOpen = false;
    const root = el('paletteRoot');
    if (root) root.innerHTML = '';
  }
  const PAL_ICONS = { 'Модуль': 'grid', 'Здание': 'building', 'Этаж': 'floor', 'Щит': 'panel', 'Аппарат': 'grid', 'Точка': 'points', 'Линия': 'routing', 'Каталог': 'library' };
  function getPaletteItems(q) {
    if (!q.trim()) {
      return App.MODULES.map(m => ({ kind: 'Модуль', label: m.name + (m.id === 'panel' ? '' : ' · демо Alpha 9–11'), go: () => setModule(m.id) }));
    }
    return App.searchItems(q);
  }
  function paletteListHtml(q) {
    if (!palItems.length) {
      return `<div class="p-empty">Ничего не найдено по запросу «${esc(q)}». Попробуйте «ГРЩ», «розетка», «Г1», «автомат».</div>`;
    }
    return palItems.map((it, i) => `<button class="pitem ${i === palIdx ? 'active' : ''}" data-pal-index="${i}" role="option">
      <span class="p-ico">${Icons.get(PAL_ICONS[it.kind] || 'search', 14)}</span>
      <span class="p-label">${esc(it.label)}</span>
      <span class="p-kind">${esc(it.kind)}</span>
    </button>`).join('');
  }
  function renderPaletteResults(q) {
    palItems = getPaletteItems(q);
    if (palIdx >= palItems.length) palIdx = 0;
    const list = el('paletteList');
    if (list) list.innerHTML = paletteListHtml(q);
  }
  function runPaletteItem(i) {
    const it = palItems[i];
    closePalette();
    if (it && typeof it.go === 'function') it.go();
  }
  function updatePaletteActive() {
    const list = el('paletteList');
    if (!list) return;
    const nodes = list.querySelectorAll('.pitem');
    nodes.forEach((n, i) => n.classList.toggle('active', i === palIdx));
    const cur = nodes[palIdx];
    if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: 'nearest' });
  }

  function fitToWidth() {
    const host = document.querySelector('.canvas-host');
    const svg = host && host.querySelector('svg.sheet');
    const scroll = el('canvasScroll');
    if (!svg || !scroll) return;
    const base = parseFloat(svg.dataset.baseW);
    const avail = scroll.clientWidth - 56;
    if (!(base > 0) || !(avail > 0)) return;
    const z = Math.min(1.6, Math.max(0.5, Math.round((avail / base) * 20) / 20));
    if (z !== state.zoom) { state.zoom = z; renderAll(); }
  }

  // ---------- Обработчики ----------
  function onClick(e) {
    const t = e.target;
    if (t.classList && t.classList.contains('palette-mask')) { closePalette(); return; }
    const palItem = t.closest('[data-pal-index]');
    if (palItem) { runPaletteItem(Number(palItem.dataset.palIndex)); return; }

    const caret = t.closest('[data-tree-caret]');
    if (caret) {
      const key = caret.dataset.treeCaret;
      state.expanded[key] = !state.expanded[key];
      renderAll();
      return;
    }
    const act = t.closest('[data-action]');
    if (act) {
      const a = act.dataset.action;
      if (a === 'palette') { openPalette(); return; }
      if (a === 'focus') { state.ui.focus = !state.ui.focus; renderAll({ resetCanvas: false }); return; }
      if (a === 'issues') { state.ui.issuesOpen = !state.ui.issuesOpen; renderAll(); return; }
      if (a === 'issue-close') { state.ui.issuesOpen = false; renderAll(); return; }
    }
    const restore = t.closest('[data-restore]');
    if (restore) {
      const side = restore.dataset.restore;
      if (side === 'left') { state.ui.leftOpen = true; state.ui.userLeft = true; }
      if (side === 'right') { state.ui.rightOpen = true; state.ui.userRight = true; }
      renderAll();
      return;
    }
    const collapse = t.closest('[data-collapse]');
    if (collapse) {
      const side = collapse.dataset.collapse;
      if (side === 'left') { state.ui.leftOpen = false; state.ui.userLeft = true; }
      if (side === 'right') { state.ui.rightOpen = false; state.ui.inspectorFloating = false; state.ui.userRight = true; }
      renderAll();
      return;
    }
    if (t.closest('[data-rail-toggle]')) {
      state.ui.railExpanded = !state.ui.railExpanded;
      state.ui.userRail = true;
      renderAll();
      return;
    }
    const modBtn = t.closest('[data-module]');
    if (modBtn) { setModule(modBtn.dataset.module); return; }
    const lt = t.closest('[data-left-tab]');
    if (lt) { state.ui.leftTab = lt.dataset.leftTab; renderAll(); return; }
    const itab = t.closest('[data-insp-tab]');
    if (itab) { state.ui.inspTab = itab.dataset.inspTab; renderAll(); return; }
    if (t.closest('[data-insp-mode]')) {
      state.ui.inspectorFloating = !state.ui.inspectorFloating;
      if (state.ui.inspectorFloating && !state.ui.rightOpen) { state.ui.rightOpen = true; state.ui.userRight = true; }
      renderAll();
      return;
    }
    const tnode = t.closest('[data-tree-node]');
    if (tnode) { handleTreeClick(tnode); return; }

    const goto = t.closest('[data-goto]');
    if (goto) { App.navigateTo(goto.dataset.goto, goto.dataset.id); return; }

    const openSub = t.closest('[data-open-subview]');
    if (openSub) {
      const fid = openSub.dataset.floor;
      if (fid && Data.FLOORS[fid]) App.setFloorInternal(fid);
      state.module = 'points';
      state.subview = openSub.dataset.openSubview;
      renderAll({ resetCanvas: true });
      return;
    }
    const openMod = t.closest('[data-open-module]');
    if (openMod) {
      const id = openMod.dataset.id;
      if (id && Data.FLOORS[id]) { App.applySelection('floor', id); }
      state.module = openMod.dataset.openModule;
      renderAll({ resetCanvas: true });
      return;
    }
    const selEl = t.closest('[data-sel]');
    if (selEl) { App.select(selEl.dataset.sel, selEl.dataset.id); return; }

    const zoom = t.closest('[data-zoom]');
    if (zoom) {
      const mode = zoom.dataset.zoom;
      if (mode === 'in') state.zoom = Math.min(2, Math.round((state.zoom + 0.1) * 100) / 100);
      else if (mode === 'out') state.zoom = Math.max(0.5, Math.round((state.zoom - 0.1) * 100) / 100);
      else state.zoom = 1;
      renderAll();
      return;
    }
    if (t.closest('[data-fit]')) { fitToWidth(); return; }

    const sub = t.closest('[data-subview]');
    if (sub) { state.subview = sub.dataset.subview; renderAll({ resetCanvas: true }); return; }
    const rv = t.closest('[data-route-view]');
    if (rv) { state.routeView = rv.dataset.routeView; renderAll({ resetCanvas: true }); return; }
    const dt = t.closest('[data-doc-tab]');
    if (dt) { state.docTab = dt.dataset.docTab; renderAll({ resetCanvas: true }); return; }
    const reg = t.closest('[data-toggle="register"]');
    if (reg) { state.ui.registerOpen = !state.ui.registerOpen; renderAll(); return; }

    // Клик по пустому месту полотна снимает выбор.
    if (t.closest && t.closest('#canvasWrap') && !t.closest('[data-sel],[data-goto],[data-toggle],[data-layer],[data-insp],.issues-panel')) {
      if (state.sel) {
        state.sel = null;
        state.ui.inspTab = 'props';
        renderAll();
      }
    }
  }

  function onInput(e) {
    const t = e.target;
    if (t.id === 'paletteInput') {
      palIdx = 0;
      renderPaletteResults(t.value);
      return;
    }
    const insp = t.closest && t.closest('[data-insp]');
    if (insp) applyInspectorField(insp, false);
  }

  function onChange(e) {
    const t = e.target;
    if (t.matches && t.matches('[data-layer]')) {
      state.layers[t.dataset.layer] = t.checked;
      applyLayers();
      return;
    }
    if (t.matches && t.matches('[data-catalog-kind]')) {
      state.catalogKind = t.value;
      renderAll();
      return;
    }
    if (t.matches && t.matches('[data-panel-select]')) {
      App.setPanelInternal(t.value);
      renderAll();
      return;
    }
    if (t.matches && t.matches('[data-floor-select]')) {
      App.setFloorInternal(t.value);
      renderAll();
      return;
    }
    const insp = t.closest && t.closest('[data-insp]');
    if (insp) { applyInspectorField(insp, true); return; }
  }

  function applyInspectorField(insp, commit) {
    const sel = state.sel;
    if (!sel) return;
    const key = insp.dataset.insp;
    const val = insp.value;
    let changed = false;

    if (sel.kind === 'dev') {
      const f = App.findDevice(sel.id);
      if (!f) return;
      const d = f.dev;
      if (key === 'name') { d.name = val.trim() || d.name; changed = true; }
      else if (key === 'params') { d.params = val.trim() || d.params; changed = true; }
      else if (key === 'comment') { d.comment = val; changed = true; }
      else if (key === 'circuit') {
        const old = d.circuit;
        if (old && old !== val) { const oc = App.findCircuit(old); if (oc) oc.fromDev = null; }
        d.circuit = val || undefined;
        if (val) {
          const nc = App.findCircuit(val);
          if (nc) { nc.fromDev = d.id; nc.panelId = f.panel.id; }
          state.activeCircuit = val;
        } else if (state.activeCircuit === old) state.activeCircuit = null;
        changed = true;
      }
    } else if (sel.kind === 'point') {
      const p = App.findPoint(sel.id);
      if (!p) return;
      if (key === 'name') { p.name = val.trim() || p.name; changed = true; }
      else if (key === 'comment') { p.comment = val; changed = true; }
      else if (key === 'circuit') {
        for (const c of Data.CIRCUITS) {
          const i = c.points.indexOf(p.id);
          if (i >= 0 && c.id !== val) c.points.splice(i, 1);
        }
        p.circuit = val || undefined;
        if (val) {
          const nc = App.findCircuit(val);
          if (nc && !nc.points.includes(p.id)) nc.points.push(p.id);
          state.activeCircuit = val;
        }
        changed = true;
      }
    } else if (sel.kind === 'circuit') {
      const c = App.findCircuit(sel.id);
      if (!c) return;
      if (key === 'name') { c.name = val.trim() || c.name; changed = true; }
      else if (key === 'cable') { c.cable = val.trim() ? val.trim() : '—'; changed = true; }
      else if (key === 'len') {
        if (val === '') { if (c.len !== null) { c.len = null; changed = true; } }
        else { const n = Number(val); if (Number.isFinite(n) && n >= 0 && n !== c.len) { c.len = n; changed = true; } }
      }
    } else if (sel.kind === 'panel') {
      const p = Data.PANELS[sel.id];
      if (!p) return;
      if (key === 'name') { p.name = val.trim() || p.name; changed = true; }
    }
    if (changed) {
      state.dirty = true;
      if (!commit) updateDirtyFlag();
    }
    if (changed && commit) renderAll();
  }

  function onKeyDown(e) {
    if (state.paletteOpen) {
      const input = el('paletteInput');
      if (e.key === 'Escape') { e.preventDefault(); closePalette(); return; }
      if (input && document.activeElement === input) {
        if (e.key === 'ArrowDown') { e.preventDefault(); if (palItems.length) { palIdx = (palIdx + 1) % palItems.length; updatePaletteActive(); } return; }
        if (e.key === 'ArrowUp') { e.preventDefault(); if (palItems.length) { palIdx = (palIdx - 1 + palItems.length) % palItems.length; updatePaletteActive(); } return; }
        if (e.key === 'Enter') { e.preventDefault(); if (palItems.length && input.value.trim()) runPaletteItem(palIdx); return; }
      }
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); return; }
    if (e.key === 'Escape') {
      if (state.ui.issuesOpen) { state.ui.issuesOpen = false; renderAll(); return; }
      if (state.ui.focus) { state.ui.focus = false; renderAll(); return; }
      if (state.sel) { state.sel = null; state.ui.inspTab = 'props'; renderAll(); return; }
    }
  }

  // ---------- Ресайз и перетаскивание ----------
  function onPointerDown(e) {
    const handle = e.target.closest && e.target.closest('[data-resize]');
    if (handle) {
      e.preventDefault();
      const side = handle.dataset.resize;
      const dock = el(side === 'left' ? 'leftDock' : 'rightDock');
      if (!dock) return;
      const startX = e.clientX;
      const startW = side === 'left' ? state.ui.leftW : state.ui.rightW;
      const onMove = (ev) => {
        const dx = ev.clientX - startX;
        let w = side === 'left' ? startW + dx : startW - dx;
        w = Math.max(200, Math.min(460, w));
        if (side === 'left') { state.ui.leftW = w; dock.style.flexBasis = w + 'px'; dock.style.width = w + 'px'; }
        else { state.ui.rightW = w; dock.style.flexBasis = w + 'px'; dock.style.width = w + 'px'; }
      };
      const onUp = () => {
        document.removeEventListener('pointermove', onMove);
        document.removeEventListener('pointerup', onUp);
        if (side === 'left') state.ui.userLeft = true; else state.ui.userRight = true;
        renderAll();
      };
      document.addEventListener('pointermove', onMove);
      document.addEventListener('pointerup', onUp);
      return;
    }
    const drag = e.target.closest && e.target.closest('[data-drag-float]');
    if (drag && state.ui.inspectorFloating) {
      const dock = el('rightDock');
      if (!dock) return;
      e.preventDefault();
      const rect = dock.getBoundingClientRect();
      const offX = e.clientX - rect.left;
      const offY = e.clientY - rect.top;
      const onMove = (ev) => {
        const x = Math.max(8, Math.min(window.innerWidth - 120, ev.clientX - offX));
        const y = Math.max(8, Math.min(window.innerHeight - 60, ev.clientY - offY));
        state.ui.floatPos = { x, y };
        dock.style.left = x + 'px';
        dock.style.top = y + 'px';
      };
      const onUp = () => {
        document.removeEventListener('pointermove', onMove);
        document.removeEventListener('pointerup', onUp);
      };
      document.addEventListener('pointermove', onMove);
      document.addEventListener('pointerup', onUp);
    }
  }

  function onResize() {
    const w = window.innerWidth;
    if (w === lastWidth) return;
    lastWidth = w;
    const ui = state.ui;
    if (!ui.userLeft) ui.leftOpen = w >= 1140;
    if (!ui.userRight) ui.rightOpen = w >= 1240;
    if (!ui.userRail) ui.railExpanded = w >= 1560;
    if (ui.floatPos) {
      ui.floatPos.x = Math.max(8, Math.min(w - 140, ui.floatPos.x));
      ui.floatPos.y = Math.max(8, Math.min(window.innerHeight - 60, ui.floatPos.y));
    }
    renderAll();
  }

  function init() {
    const app = el('app');
    if (!app) return;
    renderAll();
    if (state.paletteOpen) openPalette();
    document.addEventListener('click', onClick);
    document.addEventListener('input', onInput);
    document.addEventListener('change', onChange);
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    let resizeTimer = null;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(onResize, 80);
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
