/* ALPHA8-UX-E · Оболочка приложения: компоновка, события, поиск, панели, адаптивность.
   Экспериментальный прототип. Данные условные, изменения — только в памяти до перезагрузки. */

(() => {
  'use strict';

  const state = App.state;
  const esc = App.esc;
  let palItems = [];
  let palIdx = 0;
  let lastWidth = window.innerWidth;

  function el(id) { return document.getElementById(id); }

  function moduleTitle(id) {
    const m = App.MODULES.find(x => x.id === id);
    return m ? m.name : id;
  }

  // Логотип «Точно»: самодостаточный SVG-знак (см. отчёт: исходный файл логотипа
  // в репозитории не найден; знак — согласуемая заглушка в фирменной стилистике).
  const LOGO_MARK = `<svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
    <rect width="22" height="22" rx="5" fill="var(--accent)"/>
    <rect x="4.6" y="5.6" width="12.8" height="2.7" rx="1.35" fill="#fff"/>
    <rect x="9.65" y="5.6" width="2.7" height="10.8" rx="1.35" fill="#fff"/>
    <circle cx="16.2" cy="15.6" r="2.6" fill="none" stroke="#fff" stroke-width="1.3"/>
    <path d="M16.2 14.1v3M14.7 15.6h3" stroke="#fff" stroke-width="1.1" stroke-linecap="round"/>
  </svg>`;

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
      return `<div class="pane-toolbar"><span class="pane-title">Каталог оборудования</span><span class="demo-badge">ДЕМО</span></div>
        ${Views.library(App.ctx(), true)}
        <p class="pane-hint">Условные позиции без артикулов и производителей. Добавление в проект не реализовано.</p>`;
    }
    return `<div class="pane-toolbar"><span class="pane-title">Структура проекта</span><span class="pane-note">демо-проект</span></div>
      <div class="tree-filter-wrap tree-filter">${Icons.get('search', 13)}<input class="input" id="treeQuery" placeholder="Фильтр дерева…" value="${esc(state.treeQuery || '')}" aria-label="Фильтр дерева проекта"></div>
      ${App.renderTree()}`;
  }

  function shellHtml() {
    const ui = state.ui;
    const ctx = App.ctx();
    const focus = ui.focus;
    const railW = ui.railExpanded ? 184 : 48;
    const styleVars = `--rail-w:${railW}px;--left-w:${ui.leftOpen ? ui.leftW : 0}px;--right-w:${ui.rightOpen ? ui.rightW : 0}px;`;

    const rail = `<nav class="rail ${ui.railExpanded ? 'expanded' : ''}" aria-label="Модули проекта">
      <div class="rail-items">
        ${App.MODULES.map(m => `<button class="rail-btn ${state.module === m.id ? 'active' : ''}" data-module="${m.id}" data-tip="${esc(m.name)}${m.demo ? ' · демо Alpha 9–11' : ''}" aria-pressed="${state.module === m.id ? 'true' : 'false'}">
          <span class="rail-ico">${Icons.get(m.icon, 18)}</span>
          <span class="rail-lbl">${esc(m.short || m.name)}</span>
          ${m.demo ? '<span class="rail-demo">ДЕМО</span>' : ''}
        </button>`).join('')}
      </div>
      <div class="rail-foot">
        <button class="rail-toggle" data-rail-toggle aria-label="${ui.railExpanded ? 'Свернуть меню модулей' : 'Развернуть меню модулей'}">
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
        <button class="icon-btn" data-collapse="left" data-tip="Свернуть панель проекта" aria-label="Свернуть панель проекта">${Icons.get('chevronLeft', 14)}</button>
      </div>
      <div class="dock-body" id="leftBody">${leftContent()}</div>
      <div class="resize-handle" data-resize="left" title="Изменить ширину панели" role="separator" aria-orientation="vertical"></div>
    </aside>` : '';

    const right = ui.rightOpen ? `<aside class="dock right" id="rightDock" style="flex-basis:${ui.rightW}px;width:${ui.rightW}px" aria-label="Инспектор">
      <div class="dock-head">
        <div class="dock-tabs" role="tablist" aria-label="Разделы инспектора">
          <button class="dock-tab ${ui.inspTab === 'props' ? 'active' : ''}" data-insp-tab="props" role="tab" aria-selected="${ui.inspTab === 'props'}">${Icons.get('inspector', 13)}<span>Свойства</span></button>
          <button class="dock-tab ${ui.inspTab === 'relations' ? 'active' : ''}" data-insp-tab="relations" role="tab" aria-selected="${ui.inspTab === 'relations'}">${Icons.get('link', 13)}<span>Связи</span></button>
          <button class="dock-tab ${ui.inspTab === 'layers' ? 'active' : ''}" data-insp-tab="layers" role="tab" aria-selected="${ui.inspTab === 'layers'}">${Icons.get('layers', 13)}<span>Слои</span></button>
        </div>
        <div class="dock-head-actions">
          <button class="icon-btn" data-collapse="right" data-tip="Свернуть инспектор" aria-label="Свернуть инспектор">${Icons.get('chevronRight', 14)}</button>
        </div>
      </div>
      <div class="dock-body inspector" id="rightBody">${App.renderInspector()}</div>
      <div class="resize-handle right" data-resize="right" title="Изменить ширину инспектора" role="separator" aria-orientation="vertical"></div>
    </aside>` : '';

    const edgeLeft = (!ui.leftOpen && !focus) ? `<button class="edge-restore left" data-restore="left" aria-label="Показать панель проекта">${Icons.get('tree', 14)}<span>Проект</span></button>` : '';
    const edgeRight = (!ui.rightOpen && !focus) ? `<button class="edge-restore right" data-restore="right" aria-label="Показать инспектор">${Icons.get('inspector', 14)}<span>Инспектор</span></button>` : '';

    const topbar = `<header class="topbar">
      <div class="brand" title="Точно · DIN Studio · прототип ALPHA8-UX-E">
        ${LOGO_MARK}
        <span class="brand-name">Точно</span>
        <span class="brand-sub">DIN Studio · ALPHA8-UX-E</span>
      </div>
      <button class="search-trigger" data-action="palette" title="Поиск по проекту и каталогу (Ctrl+K)">
        ${Icons.get('search', 14)}<span class="stxt">Поиск: шкафы, аппараты, линии, каталог…</span><kbd>Ctrl K</kbd>
      </button>
      <div class="top-actions">
        <span class="seg" role="group" aria-label="Вариант дизайн-системы">
          <button class="seg-btn ${ui.variant === 'e1' ? 'active' : ''}" data-variant="e1" data-tip="Вариант E1 · светлый минималистичный инженерный" aria-pressed="${ui.variant === 'e1'}">E1<span class="seg-lbl"> · миним.</span></button>
          <button class="seg-btn ${ui.variant === 'e2' ? 'active' : ''}" data-variant="e2" data-tip="Вариант E2 · светлый контрастный профессиональный" aria-pressed="${ui.variant === 'e2'}">E2<span class="seg-lbl"> · контр.</span></button>
        </span>
        <span class="seg" role="group" aria-label="Плотность интерфейса">
          <button class="seg-btn ${ui.density === 'standard' ? 'active' : ''}" data-density="standard" data-tip="Стандартный режим" aria-pressed="${ui.density === 'standard'}">${Icons.get('density', 13)}<span class="seg-lbl"> Стандарт</span></button>
          <button class="seg-btn ${ui.density === 'compact' ? 'active' : ''}" data-density="compact" data-tip="Компактный режим" aria-pressed="${ui.density === 'compact'}">${Icons.get('density', 13)}<span class="seg-lbl"> Компакт</span></button>
        </span>
        <button class="top-btn ${focus ? 'active' : ''}" data-action="focus" data-tip="Режим фокусировки: скрыть панели">${Icons.get(focus ? 'exitFocus' : 'focus', 14)}<span>${focus ? 'Выйти из фокуса' : 'Фокус'}</span></button>
        <button class="top-btn" data-action="about" data-tip="О прототипе" aria-label="О прототипе">${Icons.get('info', 14)}</button>
      </div>
    </header>`;

    const main = `<div class="main">
      <div class="module-bar" id="moduleBar">${Views.toolbar(state.module, ctx)}</div>
      <div class="canvas-wrap" id="canvasWrap">
        <div class="canvas-scroll" id="canvasScroll">
          <div class="canvas-host">${Views.render(state.module, ctx)}</div>
        </div>
      </div>
    </div>`;

    const cab = App.cabinet();
    const status = `<footer class="statusbar">
      <span class="st">${Icons.get('folder', 12)} ${esc(Data.state.project.name)}</span>
      <span class="st"><span class="st-strong">${esc(moduleTitle(state.module))}</span></span>
      <span class="st">${esc(cab.name)} · ${Views.cabinetUsed(cab)}/${Views.cabinetSlots(cab)} мод.</span>
      <span class="st grow">${Icons.get('link', 12)} ${esc(App.selLabel())}</span>
      <span class="st mono">масштаб ${Math.round(state.zoom * 100)}% · 1 мод. = 17,5 мм</span>
      <span class="st demo">ДЕМО · данные условные</span>
    </footer>`;

    return `<div class="app ${focus ? 'focus' : ''}" style="${styleVars}">
      ${topbar}
      <div class="shell">
        ${rail}${edgeLeft}${left}${main}${right}${edgeRight}
      </div>
      ${status}
    </div>`;
  }

  function applyVariant() {
    document.documentElement.dataset.variant = state.ui.variant;
    document.documentElement.dataset.density = state.ui.density;
  }

  function applyLayers() {
    const wrap = el('canvasWrap');
    if (!wrap) return;
    const L = state.layers;
    wrap.classList.toggle('hide-grid', !L.grid);
    wrap.classList.toggle('hide-guides', !L.guides);
    wrap.classList.toggle('hide-rulers', !L.rulers);
    wrap.classList.toggle('hide-labels', !L.labels);
    wrap.classList.toggle('hide-wires', !L.wires);
    wrap.classList.toggle('hide-ducts', !L.ducts);
  }

  function renderAll(opts) {
    const app = el('app');
    if (!app) return;
    applyVariant();
    const prev = captureScroll();
    app.innerHTML = shellHtml();
    restoreScroll(prev, opts && opts.resetCanvas);
    applyLayers();
    if (state.dialog) renderDialog();
    if (state.ctxMenu) renderCtxMenu();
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
    if (kind === 'cabinet') { App.select('cabinet', id); return; }
    if (kind === 'rail') {
      // Рейка: определить шкаф по id
      for (const cab of Object.values(Data.CABINETS)) {
        if (cab.rails.some(r => r.id === id)) { App.select('rail', id); return; }
      }
      return;
    }
    if (kind === 'dev') { App.select('dev', id); return; }
  }

  // ---------- Палитра поиска ----------
  function openPalette() {
    state.paletteOpen = true;
    const root = el('paletteRoot');
    if (!root) return;
    root.innerHTML = `<div class="palette-mask">
      <div class="palette" role="dialog" aria-modal="true" aria-label="Поиск по проекту и каталогу">
        <div class="palette-top">${Icons.get('search', 15)}
          <input id="paletteInput" placeholder="Поиск: шкафы, аппараты, линии, каталог…" autocomplete="off" spellcheck="false" aria-label="Поисковый запрос">
          <kbd>Esc</kbd>
        </div>
        <div class="plist" id="paletteList"></div>
        <div class="palette-foot"><span>Демо-поиск по условным данным</span><span>${Data.CIRCUITS.length} линий · ${Data.CATALOG.length} позиций каталога</span><span>↑↓ выбор · Enter переход</span></div>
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
  const PAL_ICONS = { 'Модуль': 'grid', 'Шкаф': 'cabinet', 'Рейка': 'duct', 'Аппарат': 'module', 'Линия': 'routing', 'Каталог': 'library' };
  function getPaletteItems(q) {
    if (!q.trim()) {
      return App.MODULES.map(m => ({ kind: 'Модуль', label: m.name + (m.demo ? ' · демо Alpha 9–11' : ''), go: () => setModule(m.id) }));
    }
    return App.searchItems(q);
  }
  function paletteListHtml(q) {
    if (!palItems.length) {
      return `<div class="p-empty">Ничего не найдено по запросу «${esc(q)}». Попробуйте «ША-120», «QF», «Г1», «УЗО».</div>`;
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

  // ---------- Контекстное меню ----------
  function openCtxMenu(x, y, target) {
    const devEl = target.closest ? target.closest('[data-sel="dev"]') : null;
    if (!devEl) return;
    const id = devEl.dataset.id;
    const f = App.findDev(id);
    if (!f) return;
    App.applySelection('dev', id);
    renderAll();
    state.ctxMenu = { x, y, id };
    renderCtxMenu();
  }
  function closeCtxMenu() {
    if (!state.ctxMenu) return;
    state.ctxMenu = null;
    const m = document.querySelector('.ctx-menu');
    if (m) m.remove();
  }
  function renderCtxMenu() {
    closeCtxMenuDom();
    if (!state.ctxMenu) return;
    const f = App.findDev(state.ctxMenu.id);
    if (!f) { state.ctxMenu = null; return; }
    const d = f.dev;
    const c = d.circuit ? App.findCircuit(d.circuit) : null;
    const m = document.createElement('div');
    m.className = 'ctx-menu';
    m.style.left = Math.min(state.ctxMenu.x, window.innerWidth - 240) + 'px';
    m.style.top = Math.min(state.ctxMenu.y, window.innerHeight - 260) + 'px';
    m.innerHTML = `<div class="ctx-title">${esc((d.ref || d.id) + ' · ' + d.name)}</div>
      <button class="ctx-item" data-ctx-action="inspector">${Icons.get('inspector', 14)} Свойства в инспекторе</button>
      ${c ? `<button class="ctx-item" data-ctx-action="circuit">${Icons.get('routing', 14)} Перейти к линии «${esc(c.name)}»</button>` : ''}
      <button class="ctx-item" data-ctx-action="dialog">${Icons.get('pencil', 14)} Редактировать обозначение…</button>
      <button class="ctx-item" data-ctx-action="copy">${Icons.get('copy', 14)} Копировать обозначение</button>
      <div class="ctx-sep"></div>
      <button class="ctx-item" disabled data-tip="Не реализовано (Alpha 9+)">${Icons.get('trash', 14)} Удалить <kbd>Alpha 9</kbd></button>`;
    document.body.appendChild(m);
  }
  function closeCtxMenuDom() {
    const m = document.querySelector('.ctx-menu');
    if (m) m.remove();
  }

  // ---------- Диалоги ----------
  function openDialog(title, bodyHtml, footHtml) {
    state.dialog = { title, bodyHtml, footHtml };
    renderDialog();
  }
  function closeDialog() {
    state.dialog = null;
    const d = document.querySelector('.dialog-mask');
    if (d) d.remove();
  }
  function renderDialog() {
    closeDialogDom();
    if (!state.dialog) return;
    const dg = state.dialog;
    const mask = document.createElement('div');
    mask.className = 'dialog-mask';
    mask.innerHTML = `<div class="dialog" role="dialog" aria-modal="true" aria-label="${esc(dg.title)}">
      <div class="dialog-head">${Icons.get('info', 15)}<b>${esc(dg.title)}</b>
        <button class="icon-btn" data-dialog-close aria-label="Закрыть">${Icons.get('close', 14)}</button></div>
      <div class="dialog-body">${dg.bodyHtml}</div>
      <div class="dialog-foot">${dg.footHtml || '<button class="btn" data-dialog-close>Закрыть</button>'}</div>
    </div>`;
    document.body.appendChild(mask);
  }
  function closeDialogDom() {
    const d = document.querySelector('.dialog-mask');
    if (d) d.remove();
  }
  function aboutDialog() {
    openDialog('О прототипе ALPHA8-UX-E', `
      <p style="margin:0 0 10px">Визуальная модернизация интерфейса «Точно»: два варианта одной оболочки на общей функциональной архитектуре (концепция C, ALPHA8-UX-C):</p>
      <ul style="margin:0 0 10px;padding-left:18px;line-height:1.6">
        <li><b>E1</b> — светлый минималистичный инженерный;</li>
        <li><b>E2</b> — светлый контрастный профессиональный (графитовый хром).</li>
      </ul>
      <p style="margin:0 0 10px">Демонстрационный шкаф ША-120: ${Views.cabinetUsed(Data.CABINETS.sha120)}/${Views.cabinetSlots(Data.CABINETS.sha120)} DIN-модулей, ${Views.cabinetDevCount(Data.CABINETS.sha120)} аппаратов.</p>
      <p class="demo-note" style="margin:0">Экспериментальный прототип. Продуктовый код, Project Core, DINPROJ и библиотека оборудования не изменялись. Данные условны; функции Alpha 9–11 не реализованы и не имитируются. Геометрия и спецификация не являются проверкой электробезопасности.</p>`);
  }
  function editRefDialog(id) {
    const f = App.findDev(id);
    if (!f) return;
    openDialog('Редактирование обозначения (демо)', `
      <div class="fields">
        <label class="f-label">Обозначение</label><div class="f-ctl"><input class="input" id="dlgRef" value="${esc(f.dev.ref || '')}"></div>
        <label class="f-label">Название</label><div class="f-ctl"><input class="input" id="dlgName" value="${esc(f.dev.name)}"></div>
      </div>
      <p class="insp-hint">Изменения дейтвуют только в памяти прототипа до перезагрузки.</p>`,
      `<button class="btn" data-dialog-close>Отмена</button><button class="btn primary" data-dialog-save-ref="${esc(id)}">Сохранить</button>`);
  }

  function fitToWidth() {
    const host = document.querySelector('.canvas-host');
    const svgNode = host && host.querySelector('svg.sheet');
    const scroll = el('canvasScroll');
    if (!svgNode || !scroll) return;
    const base = parseFloat(svgNode.dataset.baseW);
    const avail = scroll.clientWidth - 64;
    if (!(base > 0) || !(avail > 0)) return;
    const z = Math.min(1.6, Math.max(0.5, Math.round((avail / base) * 20) / 20));
    if (z !== state.zoom) { state.zoom = z; renderAll(); }
  }

  // ---------- Обработчики ----------
  function onClick(e) {
    const t = e.target;
    if (t.classList && t.classList.contains('palette-mask')) { closePalette(); return; }
    if (t.classList && t.classList.contains('dialog-mask')) { closeDialog(); return; }
    const palItem = t.closest('[data-pal-index]');
    if (palItem) { runPaletteItem(Number(palItem.dataset.palIndex)); return; }

    const ctxAction = t.closest('[data-ctx-action]');
    if (ctxAction && state.ctxMenu) {
      const a = ctxAction.dataset.ctxAction;
      const id = state.ctxMenu.id;
      closeCtxMenu();
      if (a === 'inspector') { state.ui.inspTab = 'props'; if (!state.ui.rightOpen) { state.ui.rightOpen = true; } renderAll(); }
      else if (a === 'circuit') { const f = App.findDev(id); if (f && f.dev.circuit) App.navigateTo('circuit', f.dev.circuit); }
      else if (a === 'dialog') editRefDialog(id);
      else if (a === 'copy') {
        const f = App.findDev(id);
        const ref = f ? (f.dev.ref || f.dev.id) : id;
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(ref).catch(() => {});
        App.toast('Обозначение скопировано: ' + ref);
      }
      return;
    }
    if (state.ctxMenu && !t.closest('.ctx-menu')) closeCtxMenu();

    const dialogClose = t.closest('[data-dialog-close]');
    if (dialogClose) { closeDialog(); return; }
    const saveRef = t.closest('[data-dialog-save-ref]');
    if (saveRef) {
      const id = saveRef.dataset.dialogSaveRef;
      const f = App.findDev(id);
      const refIn = el('dlgRef'), nameIn = el('dlgName');
      if (f && refIn && nameIn) {
        f.dev.ref = refIn.value.trim() || f.dev.ref;
        f.dev.name = nameIn.value.trim() || f.dev.name;
        state.dirty = true;
      }
      closeDialog();
      App.toast('Изменения применены (только в памяти прототипа)');
      renderAll();
      return;
    }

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
      if (a === 'about') { aboutDialog(); return; }
    }
    // Только кнопки: атрибут data-variant также стоит на <html> (тема варианта).
    const variantBtn = t.closest('button[data-variant]');
    if (variantBtn) {
      state.ui.variant = variantBtn.dataset.variant;
      App.toast('Вариант дизайн-системы: ' + (state.ui.variant === 'e1' ? 'E1 · светлый минималистичный' : 'E2 · светлый контрастный профессиональный'));
      renderAll();
      return;
    }
    const densityBtn = t.closest('button[data-density]');
    if (densityBtn) {
      state.ui.density = densityBtn.dataset.density;
      App.toast('Режим: ' + (state.ui.density === 'compact' ? 'компактный' : 'стандартный'));
      renderAll();
      return;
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
      if (side === 'right') { state.ui.rightOpen = false; state.ui.userRight = true; }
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
    const tnode = t.closest('[data-tree-node]');
    if (tnode) { handleTreeClick(tnode); return; }

    const goto = t.closest('[data-goto]');
    if (goto) {
      const kind = goto.dataset.goto;
      if (kind === 'rail') {
        const cabId = goto.dataset.cab;
        if (cabId) App.setCabinetInternal(cabId);
      }
      App.navigateTo(kind, goto.dataset.id);
      return;
    }
    const docAction = t.closest('[data-doc-action]');
    if (docAction) {
      if (docAction.dataset.docAction === 'spec') { state.module = 'documentation'; renderAll({ resetCanvas: true }); }
      return;
    }
    const selEl = t.closest('[data-sel]');
    if (selEl && !selEl.closest('.ctx-menu')) { App.select(selEl.dataset.sel, selEl.dataset.id); return; }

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
    const layerToggle = t.closest('[data-layer-toggle]');
    if (layerToggle) {
      const id = layerToggle.dataset.layerToggle;
      state.layers[id] = !state.layers[id];
      applyLayers();
      renderAll();
      return;
    }
    const libGroup = t.closest('[data-lib-group]');
    if (libGroup) {
      Views.setLibFilter(state.libGroup === libGroup.dataset.libGroup ? 'all' : libGroup.dataset.libGroup, state.libQuery);
      renderAll({ resetCanvas: false });
      return;
    }

    // Клик по пустому месту полотна снимает выбор.
    if (t.closest && t.closest('#canvasWrap') && !t.closest('[data-sel],[data-goto],[data-toggle],[data-layer],.issues-panel')) {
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
    if (t.id === 'treeQuery') {
      state.treeQuery = t.value;
      const body = el('leftBody');
      if (body) {
        const treeHost = body.querySelector('.tree');
        if (treeHost) treeHost.outerHTML = App.renderTree();
      }
      return;
    }
    if (t.id === 'libQuery') {
      state.libQuery = t.value;
      Views.setLibFilter(state.libGroup, t.value);
      const host = document.querySelector('.canvas-host');
      if (host) host.innerHTML = Views.render('library', App.ctx());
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
    if (t.matches && t.matches('[data-cabinet-select]')) {
      App.setCabinetInternal(t.value);
      renderAll({ resetCanvas: true });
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
      const f = App.findDev(sel.id);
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
          if (nc) { nc.fromDev = d.id; }
          state.activeCircuit = val;
        } else if (state.activeCircuit === old) state.activeCircuit = null;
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
    }
    if (changed) {
      state.dirty = true;
      if (commit) renderAll();
    }
  }

  function onContextmenu(e) {
    const devEl = e.target.closest ? e.target.closest('[data-sel="dev"]') : null;
    if (devEl) {
      e.preventDefault();
      openCtxMenu(e.clientX, e.clientY, e.target);
    }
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
    if (state.dialog) {
      if (e.key === 'Escape') { e.preventDefault(); closeDialog(); }
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); return; }
    if (e.key === 'Escape') {
      if (state.ctxMenu) { closeCtxMenu(); return; }
      if (state.ui.focus) { state.ui.focus = false; renderAll(); return; }
      if (state.sel) { state.sel = null; state.ui.inspTab = 'props'; renderAll(); return; }
    }
  }

  // ---------- Ресайз ----------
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
    renderAll();
  }

  function init() {
    const app = el('app');
    if (!app) return;
    renderAll();
    document.addEventListener('click', onClick);
    document.addEventListener('input', onInput);
    document.addEventListener('change', onChange);
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('contextmenu', onContextmenu);
    let resizeTimer = null;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(onResize, 80);
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
