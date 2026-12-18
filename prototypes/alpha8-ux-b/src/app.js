/* ALPHA8-UX-B · Общее состояние и взаимодействия прототипа.
   Реальные интерактивные возможности помечены в README; имитации помечены
   в UI тегом «демо». Все данные демонстрационные. */

const App = (() => {
  'use strict';

  const state = {
    concept: 'A',
    module: 'panel',            // panel | points | model3d | routing | schematics | documentation | library
    subview: 'plan',            // подвиды модуля «Электроточки»: plan | wall | box
    buildingId: 'b1',
    panelId: 'p1',
    floorId: 'f1',
    sel: null,                  // { kind:'dev'|'point'|'floor3d'|'panel', id }
    zoom: 1,
    density: 'standard',
    catalogFilter: '',
    dirty: false,
    expanded: { root: true, b1: true, p1: true, pr1: true },
    ui: {
      caLeftW: 260, caRightW: 300,
      bTreeOpen: false, bInspOpen: false, bFocus: false,
      ccRailExpanded: false, ccTreeCollapsed: false, ccInspFloating: false, ccTreeAuto: false,
    },
    paletteOpen: false,
  };

  const MODULES = [
    { id: 'panel', name: 'Щитовая', icon: '▦' },
    { id: 'points', name: 'Электроточки', icon: '◉' },
    { id: 'model3d', name: '3D-модель', icon: '⛰' },
    { id: 'routing', name: 'Трассировка', icon: '↭' },
    { id: 'schematics', name: 'Схемы', icon: '⌁' },
    { id: 'documentation', name: 'Документация', icon: '≣' },
    { id: 'library', name: 'Библиотека', icon: '⊞' },
  ];

  // ---------- Поиск сущностей ----------
  function findDevice(id) {
    for (const pid of Object.keys(Data.PANELS)) {
      const p = Data.PANELS[pid];
      for (const r of p.rails) for (const d of r.devices) if (d.id === id) return { dev: d, rail: r, panel: p };
    }
    return null;
  }
  function findPoint(id) { return Data.POINTS.find(p => p.id === id) || null; }
  function buildingOfPanel(pid) { return Data.BUILDINGS.find(b => b.panels.includes(pid)); }

  function ctx() {
    const sel = state.sel;
    let selObj = null;
    if (sel) {
      if (sel.kind === 'dev') { const f = findDevice(sel.id); selObj = f && f.dev; }
      else if (sel.kind === 'point') selObj = findPoint(sel.id);
      else if (sel.kind === 'panel') selObj = Data.PANELS[sel.id];
    }
    const panel = Data.PANELS[state.panelId];
    const floor = Data.FLOORS[state.floorId];
    return {
      panelId: state.panelId,
      panelName: panel ? panel.name : '',
      subview: state.subview,
      floorId: state.floorId,
      floorName: floor ? floor.name : '',
      floors: (buildingOfPanel(state.panelId) ? Data.BUILDINGS.find(b => b.id === state.buildingId).floors : []).map(id => Data.FLOORS[id]),
      sel: selObj,
      zoom: state.zoom,
      catalogFilter: state.catalogFilter,
    };
  }

  // ---------- Уведомления ----------
  function toast(msg, kind) {
    const box = document.getElementById('toasts');
    const t = document.createElement('div');
    t.className = 'toast ' + (kind || '');
    t.textContent = msg;
    box.appendChild(t);
    setTimeout(() => t.remove(), 3500);
  }
  function demo(label) { toast(`Демо-действие: «${label}» — не реализовано в прототипе`, 'demo'); }

  // ---------- Действия ----------
  function setConcept(c) { state.concept = c; syncExpbar(); rerender(); }
  function setModule(m) {
    state.module = m;
    if (m === 'points') {
      const b = Data.BUILDINGS.find(x => x.id === state.buildingId);
      if (b && !b.floors.includes(state.floorId)) state.floorId = b.floors[0];
    }
    rerender();
  }
  function setPanel(bid, pid) {
    state.buildingId = bid; state.panelId = pid;
    if (state.sel && state.sel.kind === 'dev') {
      const f = findDevice(state.sel.id);
      if (f && f.panel.id !== pid) state.sel = null;
    }
    rerender();
  }
  function setFloor(fid) { state.floorId = fid; rerender(); }
  function select(kind, id) {
    state.sel = { kind, id };
    if (kind === 'dev') {
      const f = findDevice(id);
      if (f) { state.panelId = f.panel.id; state.buildingId = f.panel.buildingId; state.module = 'panel'; }
    } else if (kind === 'point') {
      const p = findPoint(id);
      if (p) { state.floorId = p.floorId; state.module = 'points'; }
    } else if (kind === 'floor3d') {
      if (id !== 'fg') state.module = 'model3d';
    }
    rerender();
  }
  function setZoom(z) { state.zoom = Math.min(2, Math.max(0.5, Math.round(z * 100) / 100)); rerenderCanvas(); }
  function toggleDensity() {
    state.density = state.density === 'standard' ? 'compact' : 'standard';
    document.body.classList.toggle('density-compact', state.density === 'compact');
    syncExpbar();
    toast(`Плотность интерфейса: ${state.density === 'compact' ? 'компактная' : 'обычная'}`);
  }
  function resetAll() { location.reload(); }

  // ---------- Рендер ----------
  function syncExpbar() {
    document.querySelectorAll('#expbar [data-concept]').forEach(b =>
      b.setAttribute('aria-pressed', String(b.dataset.concept === state.concept)));
    const d = document.getElementById('exp-density');
    if (d) d.textContent = state.density === 'compact' ? 'Плотность: компактная' : 'Плотность: обычная';
  }

  function renderCanvasInto(el) {
    const c = ctx();
    el.innerHTML = Views.head(state.module, c) +
      `<div class="canvas-body" data-canvas>${Views.render(state.module, c)}</div>` +
      `<div class="zoom-ctl">
        <button class="btn icon" data-zoom="out" title="Уменьшить">−</button>
        <button class="btn icon" data-zoom="reset" title="Масштаб 100%">${Math.round(state.zoom * 100)}%</button>
        <button class="btn icon" data-zoom="in" title="Увеличить">+</button>
      </div>`;
  }
  function rerenderCanvas() {
    const el = document.querySelector('[data-canvas-host]');
    if (el) renderCanvasInto(el);
  }
  function rerender() {
    const root = document.getElementById('app');
    const concept = Concepts[state.concept];
    root.innerHTML = '';
    const holder = document.createElement('div');
    holder.className = 'concept-root';
    root.appendChild(holder);
    holder.innerHTML = concept.layout(state);
    concept.bind(holder);
    renderCanvasInto(document.querySelector('[data-canvas-host]'));
    syncExpbar();
  }

  // ---------- Дерево проекта ----------
  function renderTree() {
    const ex = state.expanded;
    const parts = ['<div class="tree">'];
    parts.push(`<div class="depth-0"><div class="t-node ${state.sel === null ? '' : ''}" data-tree-node="project"><span class="caret">▼</span><span class="glyph">⌂</span><span class="nm"><b>${esc(Data.state.project.name)}</b></span></div></div>`);
    for (const b of Data.BUILDINGS) {
      const openB = ex[b.id];
      parts.push(`<div class="depth-1"><div class="t-node ${state.sel && state.sel.kind === 'panel' && false ? 'sel' : ''}" data-tree-node="building" data-id="${b.id}">
        <span class="caret" data-tree-caret="${b.id}">${openB ? '▼' : '▶'}</span><span class="glyph">🏠</span><span class="nm">${esc(b.name)}</span></div></div>`);
      if (!openB) continue;
      for (const pid of b.panels) {
        const p = Data.PANELS[pid];
        const devCount = p.rails.reduce((a, r) => a + r.devices.length, 0);
        const openP = ex[pid];
        const selP = state.sel && state.sel.kind === 'panel' && state.sel.id === pid;
        parts.push(`<div class="depth-2"><div class="t-node ${selP ? 'sel' : ''}" data-tree-node="panel" data-id="${pid}">
          <span class="caret" data-tree-caret="${pid}">${openP ? '▼' : '▶'}</span><span class="glyph">▦</span><span class="nm">${esc(p.name)}</span><span class="meta">${devCount}</span></div></div>`);
        if (!openP) continue;
        for (const r of p.rails) {
          const openR = ex[r.id];
          parts.push(`<div class="depth-3"><div class="t-node" data-tree-node="rail" data-id="${r.id}">
            <span class="caret" data-tree-caret="${r.id}">${openR ? '▼' : '▶'}</span><span class="glyph">≡</span><span class="nm">${esc(r.name)}</span></div></div>`);
          if (!openR) continue;
          for (const d of r.devices) {
            const selD = state.sel && state.sel.kind === 'dev' && state.sel.id === d.id;
            parts.push(`<div class="depth-4"><div class="t-node ${selD ? 'sel' : ''}" data-tree-node="dev" data-id="${d.id}">
              <span class="caret"></span><span class="glyph" style="color:${Data.KINDS[d.kind].color}">${Data.KINDS[d.kind].short}</span><span class="nm">${esc(d.name)}</span></div></div>`);
          }
        }
        for (const fid of b.floors) {
          const fl = Data.FLOORS[fid];
          const openF = ex[fid];
          const pts = Data.POINTS.filter(p => p.floorId === fid);
          parts.push(`<div class="depth-2"><div class="t-node" data-tree-node="floor" data-id="${fid}">
            <span class="caret" data-tree-caret="${fid}">${openF ? '▼' : '▶'}</span><span class="glyph">▤</span><span class="nm">${esc(fl.name)}</span><span class="meta">${pts.length}</span></div></div>`);
          if (!openF) continue;
          for (const pt of pts) {
            const selPt = state.sel && state.sel.kind === 'point' && state.sel.id === pt.id;
            parts.push(`<div class="depth-3"><div class="t-node ${selPt ? 'sel' : ''}" data-tree-node="point" data-id="${pt.id}">
              <span class="caret"></span><span class="glyph">${pt.kind === 'lamp' ? '⊙' : pt.kind === 'switch' ? '○' : '◇'}</span><span class="nm">${esc(pt.name)}</span></div></div>`);
          }
        }
      }
    }
    parts.push('</div>');
    return parts.join('');
  }

  // ---------- Инспектор ----------
  function renderInspector(tab) {
    const sel = state.sel;
    if (!sel) return `<div class="inspector"><div class="empty">Ничего не выбрано.<br>Выберите аппарат на щите, точку на плане<br>или элемент в дереве проекта.</div>
      <div class="demo-note">Прототип ALPHA8-UX-B: все данные демонстрационные, изменения не сохраняются.</div></div>`;
    if (sel.kind === 'dev') {
      const f = findDevice(sel.id);
      if (!f) return '';
      const d = f.dev;
      const circuits = Data.CIRCUITS.filter(c => c.panelId === f.panel.id);
      const wires = Data.CIRCUITS.filter(c => c.id === d.circuit);
      return `<div class="inspector" style="padding:10px">
        <div class="h-label">Свойства · ${esc(Data.KINDS[d.kind].label)}</div>
        <div class="fields">
          <label>Название</label><input class="input" data-insp="name" value="${esc(d.name)}">
          <label>Параметры</label><input class="input" data-insp="params" value="${esc(d.params)}">
          <label>Тип</label><span class="badge">${esc(Data.KINDS[d.kind].short)} · ${d.mw} мод.</span>
          <label>Расположение</label><span class="badge">${esc(f.panel.name)} · ${esc(f.rail.name)}</span>
          <label>Группа</label><select class="input" data-insp="circuit">
            <option value="">— без группы —</option>
            ${circuits.map(c => `<option value="${c.id}" ${d.circuit === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
          </select>
          <label>Комментарий</label><textarea class="input" rows="2" data-insp="comment">${esc(d.comment || '')}</textarea>
        </div>
        ${wires.length ? `<div class="h-label">Проводные соединения (демо)</div>
        <ul class="wire-list">${wires[0].points.map(pid => {
          const pt = findPoint(pid);
          return `<li><span class="wk">кабель</span> ${esc(f.panel.name)} → ${esc(pt ? pt.name : pid)} <span class="wk">3×2,5 (демо)</span></li>`;
        }).join('')}</ul>` : ''}
        <div style="margin-top:10px;display:flex;gap:6px">
          <button class="btn" data-demo="Удаление аппарата">Удалить…</button>
          <button class="btn" data-demo="Дублирование аппарата">Дублировать…</button>
        </div>
        <div class="demo-note">Изменения работают только в памяти прототипа (до перезагрузки).</div></div>`;
    }
    if (sel.kind === 'point') {
      const p = findPoint(sel.id);
      if (!p) return '';
      const fl = Data.FLOORS[p.floorId];
      return `<div class="inspector" style="padding:10px">
        <div class="h-label">Свойства · электроточка</div>
        <div class="fields">
          <label>Название</label><input class="input" data-insp="name" value="${esc(p.name)}">
          <label>Тип</label><span class="badge">${p.kind === 'lamp' ? 'Лампа' : p.kind === 'switch' ? 'Выключатель' : 'Розетка'}</span>
          <label>Этаж</label><span class="badge">${esc(fl.name)}</span>
          <label>Группа</label><span class="badge">${esc((Data.CIRCUITS.find(c => c.id === p.circuit) || {}).name || '—')}</span>
        </div>
        <div class="demo-note">Координаты точки — условные (демо).</div></div>`;
    }
    if (sel.kind === 'floor3d') {
      const names = { f1: 'Этаж 1', f2: 'Этаж 2', fg: 'Гостевой дом' };
      return `<div class="inspector" style="padding:10px">
        <div class="h-label">3D-модель</div>
        <div class="fields"><label>Объект</label><span class="badge">${esc(names[sel.id] || sel.id)}</span></div>
        <div class="demo-note">Упрощённое изометрическое представление, не BIM-модель (демо).</div></div>`;
    }
    if (sel.kind === 'panel') {
      const p = Data.PANELS[sel.id];
      if (!p) return '';
      const devCount = p.rails.reduce((a, r) => a + r.devices.length, 0);
      return `<div class="inspector" style="padding:10px">
        <div class="h-label">Свойства · щит</div>
        <div class="fields">
          <label>Название</label><span class="badge">${esc(p.name)}</span>
          <label>Назначение</label><span class="badge">${esc(p.kind)}</span>
          <label>Реек</label><span class="badge">${p.rails.length}</span>
          <label>Аппаратов</label><span class="badge">${devCount}</span>
        </div>
        <div style="margin-top:10px"><button class="btn primary" data-open-panel="${p.id}">Открыть Щитовую</button></div>
        <div class="demo-note">Демонстрационный щит, не проектные данные.</div></div>`;
    }
    return '';
  }

  // ---------- Поиск ----------
  function search(q) {
    const s = (q || '').toLowerCase();
    if (!s) return [];
    const out = [];
    for (const pid of Object.keys(Data.PANELS)) {
      const p = Data.PANELS[pid];
      if (p.name.toLowerCase().includes(s)) out.push({ kind: 'Щит', label: p.name, go: () => { setPanel(p.buildingId, pid); select('panel', pid); } });
      for (const r of p.rails) for (const d of r.devices)
        if (d.name.toLowerCase().includes(s) || d.params.toLowerCase().includes(s))
          out.push({ kind: 'Аппарат', label: `${d.name} · ${p.name}`, go: () => select('dev', d.id) });
    }
    for (const pt of Data.POINTS) if (pt.name.toLowerCase().includes(s))
      out.push({ kind: 'Точка', label: pt.name, go: () => select('point', pt.id) });
    for (const c of Data.CATALOG) if (c.name.toLowerCase().includes(s))
      out.push({ kind: 'Каталог', label: c.name, go: () => { state.module = 'library'; state.catalogFilter = c.name; rerender(); } });
    return out.slice(0, 12);
  }

  // ---------- Палитра команд ----------
  function commands() {
    const cmds = [];
    for (const m of MODULES) cmds.push({ label: `Модуль: ${m.name}`, grp: 'Навигация', run: () => setModule(m.id) });
    cmds.push({ label: 'Масштаб: увеличить', grp: 'Вид', run: () => setZoom(state.zoom + 0.25) });
    cmds.push({ label: 'Масштаб: уменьшить', grp: 'Вид', run: () => setZoom(state.zoom - 0.25) });
    cmds.push({ label: 'Масштаб: 100%', grp: 'Вид', run: () => setZoom(1) });
    cmds.push({ label: 'Плотность: переключить', grp: 'Интерфейс', run: toggleDensity });
    cmds.push({ label: 'Концепция: A · Инженерная', grp: 'Интерфейс', run: () => setConcept('A') });
    cmds.push({ label: 'Концепция: B · Рабочее полотно', grp: 'Интерфейс', run: () => setConcept('B') });
    cmds.push({ label: 'Концепция: C · Адаптивная', grp: 'Интерфейс', run: () => setConcept('C') });
    for (const b of Data.BUILDINGS) {
      cmds.push({ label: `Здание: ${b.name}`, grp: 'Проект', run: () => { state.buildingId = b.id; state.floorId = b.floors[0]; rerender(); } });
      for (const pid of b.panels) cmds.push({ label: `Щит: ${Data.PANELS[pid].name}`, grp: 'Проект', run: () => setPanel(b.id, pid) });
    }
    return cmds;
  }

  function openPalette() {
    if (state.paletteOpen) return;
    state.paletteOpen = true;
    const mask = document.createElement('div');
    mask.className = 'palette-mask';
    mask.innerHTML = `<div class="palette" role="dialog" aria-label="Палитра команд">
      <input placeholder="Команда или раздел…" data-palette-input>
      <div class="plist" data-palette-list></div>
      <div class="phint">Enter — выполнить · Esc — закрыть</div></div>`;
    document.body.appendChild(mask);
    const input = mask.querySelector('[data-palette-input]');
    const list = mask.querySelector('[data-palette-list]');
    const all = commands();
    function draw() {
      const q = input.value.toLowerCase();
      const items = all.filter(c => !q || c.label.toLowerCase().includes(q));
      list.innerHTML = items.map((c, i) =>
        `<button class="pitem ${i === 0 ? 'active' : ''}" data-pi="${i}"><span>${esc(c.label)}</span><span class="grp">${esc(c.grp)}</span></button>`).join('') ||
        '<div class="empty" style="padding:10px;color:var(--secondary)">Ничего не найдено</div>';
      list.onclick = e => {
        const b = e.target.closest('[data-pi]');
        if (b) { closePalette(); items[Number(b.dataset.pi)].run(); }
      };
    }
    draw();
    input.oninput = draw;
    input.onkeydown = e => {
      if (e.key === 'Enter') { const b = list.querySelector('.pitem'); if (b) { closePalette(); b.click(); } }
      if (e.key === 'Escape') closePalette();
    };
    mask.onclick = e => { if (e.target === mask) closePalette(); };
    input.focus();
  }
  function closePalette() {
    state.paletteOpen = false;
    const m = document.querySelector('.palette-mask');
    if (m) m.remove();
  }

  // ---------- Контекстное меню ----------
  function showCtx(x, y, target) {
    closeCtx();
    const menu = document.createElement('div');
    menu.className = 'ctxmenu';
    menu.id = 'ctxmenu';
    const kind = target ? target.dataset.sel : null;
    let items;
    if (kind === 'dev') {
      const f = findDevice(target.dataset.id);
      items = [
        { label: 'Свойства', run: () => select('dev', target.dataset.id) },
        { sep: true },
        { label: 'Присоединить провод', hint: 'демо', run: () => demo('Присоединение провода') },
        { label: 'Дублировать', hint: 'демо', run: () => demo('Дублирование') },
        { label: 'Удалить', hint: 'демо', run: () => demo('Удаление') },
        { sep: true },
        { label: `Щит: ${f ? f.panel.name : '—'}`, hint: 'открыть', run: () => { if (f) { setPanel(f.panel.buildingId, f.panel.id); } } },
      ];
    } else if (kind === 'point') {
      const p = findPoint(target.dataset.id);
      items = [
        { label: 'Свойства', run: () => select('point', target.dataset.id) },
        { sep: true },
        { label: 'Перейти к группе', hint: 'демо', run: () => demo('Переход к группе') },
        { label: 'Изменить тип', hint: 'демо', run: () => demo('Изменение типа точки') },
      ];
    } else if (kind === 'floor3d') {
      items = [
        { label: 'Свойства этажа', run: () => select('floor3d', target.dataset.id) },
        { sep: true },
        { label: 'Развёртка стены', run: () => { state.module = 'points'; state.subview = 'wall'; rerender(); } },
      ];
    } else {
      items = [
        { label: 'Палитра команд', hint: 'Ctrl+K', run: openPalette },
        { label: 'Масштаб: 100%', run: () => setZoom(1) },
        { sep: true },
        { label: 'Вставить', hint: 'демо', run: () => demo('Вставка') },
        { label: 'Настроить полотно', hint: 'демо', run: () => demo('Настройка полотна') },
      ];
    }
    menu.innerHTML = items.map((it, i) => it.sep ? '<div class="sep"></div>' :
      `<button data-ci="${i}">${esc(it.label)}${it.hint ? `<span class="hint">${esc(it.hint)}</span>` : ''}</button>`).join('');
    document.body.appendChild(menu);
    const mw = menu.offsetWidth, mh = menu.offsetHeight;
    menu.style.left = Math.min(x, innerWidth - mw - 8) + 'px';
    menu.style.top = Math.min(y, innerHeight - mh - 8) + 'px';
    menu.onclick = e => {
      const b = e.target.closest('[data-ci]');
      if (b) { closeCtx(); items[Number(b.dataset.ci)].run(); }
    };
  }
  function closeCtx() { const m = document.getElementById('ctxmenu'); if (m) m.remove(); }

  // ---------- Делегированные события ----------
  function bindGlobal() {
    const app = document.getElementById('app');

    app.addEventListener('click', e => {
      closeCtx();
      const caret = e.target.closest('[data-tree-caret]');
      if (caret) {
        const id = caret.dataset.treeCaret;
        state.expanded[id] = !state.expanded[id];
        rerender(); e.stopPropagation(); return;
      }
      const conceptBtn = e.target.closest('[data-concept]');
      if (conceptBtn) { setConcept(conceptBtn.dataset.concept); return; }
      const modBtn = e.target.closest('[data-module]');
      if (modBtn) { setModule(modBtn.dataset.module); return; }
      const node = e.target.closest('[data-tree-node]');
      if (node) {
        const kind = node.dataset.treeNode, id = node.dataset.id;
        if (kind === 'building') { state.expanded[id] = !state.expanded[id]; rerender(); }
        else if (kind === 'panel') { select('panel', id); }
        else if (kind === 'dev') { select('dev', id); }
        else if (kind === 'point') { select('point', id); }
        else if (kind === 'floor') { state.expanded[id] = !state.expanded[id]; setFloor(id); }
        else if (kind === 'rail') { state.expanded[id] = !state.expanded[id]; rerender(); }
        return;
      }
      const selEl = e.target.closest('[data-sel]');
      if (selEl) { select(selEl.dataset.sel, selEl.dataset.id); return; }
      const svBtn = e.target.closest('[data-subview]');
      if (svBtn) { state.subview = svBtn.dataset.subview; rerender(); return; }
      const floorBtn = e.target.closest('[data-floor]');
      if (floorBtn) { setFloor(floorBtn.dataset.floor); return; }
      const openPanel = e.target.closest('[data-open-panel]');
      if (openPanel) { const p = Data.PANELS[openPanel.dataset.openPanel]; setPanel(p.buildingId, p.id); return; }
      const zoomBtn = e.target.closest('[data-zoom]');
      if (zoomBtn) {
        const z = zoomBtn.dataset.zoom;
        if (z === 'in') setZoom(state.zoom + 0.25);
        else if (z === 'out') setZoom(state.zoom - 0.25);
        else setZoom(1);
        return;
      }
      const demoBtn = e.target.closest('[data-demo]');
      if (demoBtn) { demo(demoBtn.dataset.demo); return; }
      const toggle = e.target.closest('[data-toggle]');
      if (toggle) { handleToggle(toggle.dataset.toggle); return; }
    });

    app.addEventListener('change', e => {
      const mSel = e.target.closest('[data-module-select]');
      if (mSel) { setModule(mSel.value); return; }
      const bSel = e.target.closest('[data-building-select]');
      if (bSel) {
        const b = Data.BUILDINGS.find(x => x.id === bSel.value);
        if (b) setPanel(b.id, b.panels[0]);
        return;
      }
      const pSel = e.target.closest('[data-panel-select]');
      if (pSel) { setPanel(state.buildingId, pSel.value); return; }
      const insp = e.target.closest('[data-insp]');
      if (insp && state.sel) {
        const field = insp.dataset.insp;
        if (state.sel.kind === 'dev') {
          const f = findDevice(state.sel.id);
          if (f) {
            if (field === 'name' || field === 'params' || field === 'comment') f.dev[field] = insp.value;
            if (field === 'circuit') f.dev.circuit = insp.value || undefined;
            state.dirty = true;
            toast(`Свойство изменено (демо, в памяти): ${fieldLabel(field)}`);
            rerender();
          }
        } else if (state.sel.kind === 'point' && field === 'name') {
          const p = findPoint(state.sel.id);
          if (p) { p.name = insp.value; state.dirty = true; toast('Свойство изменено (демо, в памяти)'); rerender(); }
        }
      }
    });

    app.addEventListener('input', e => {
      const cf = e.target.closest('[data-catalog-filter]');
      if (cf) {
        state.catalogFilter = cf.value;
        rerenderCanvas();
        const again = document.querySelector('[data-catalog-filter]');
        if (again) { again.focus(); again.setSelectionRange(again.value.length, again.value.length); }
        return;
      }
      const si = e.target.closest('[data-search-input]');
      if (si) renderSearchDrop(si);
    });

    app.addEventListener('wheel', e => {
      const canvas = e.target.closest('.canvas-body');
      if (!canvas) return;
      if (e.ctrlKey) { e.preventDefault(); setZoom(state.zoom + (e.deltaY < 0 ? 0.1 : -0.1)); }
    }, { passive: false });

    app.addEventListener('contextmenu', e => {
      const target = e.target.closest('[data-sel]');
      const canvas = e.target.closest('.canvas-body');
      if (target || canvas) {
        e.preventDefault();
        showCtx(e.clientX, e.clientY, target);
      }
    });

    app.addEventListener('mousedown', e => {
      const sp = e.target.closest('[data-splitter]');
      if (sp) startResize(sp, e);
    });

    document.addEventListener('keydown', e => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); }
      if (e.key === 'Escape') { closeCtx(); closePalette(); }
    });

    document.addEventListener('click', e => {
      if (!e.target.closest('[data-search-input]') && !e.target.closest('.search-drop')) {
        const d = document.querySelector('.search-drop');
        if (d) d.remove();
      }
    });

    window.addEventListener('resize', () => {
      if (state.concept === 'C') {
        const auto = window.innerWidth < 1400;
        if (auto !== state.ui.ccTreeAuto) { state.ui.ccTreeAuto = auto; rerender(); }
      }
    });

    // expbar
    document.getElementById('expbar').addEventListener('click', e => {
      const c = e.target.closest('[data-concept]');
      if (c) { setConcept(c.dataset.concept); return; }
      const d = e.target.closest('[data-exp-density]');
      if (d) { toggleDensity(); return; }
      const r = e.target.closest('[data-exp-reset]');
      if (r) resetAll();
    });
  }

  function fieldLabel(f) {
    return { name: 'название', params: 'параметры', circuit: 'группа', comment: 'комментарий' }[f] || f;
  }

  function handleToggle(t) {
    const ui = state.ui;
    if (t === 'palette') { openPalette(); return; }
    if (t === 'density') { toggleDensity(); return; }
    if (t === 'deselect') { state.sel = null; rerender(); return; }
    if (t === 'a-tab-tree') { ui.aLeftTab = 'tree'; rerender(); return; }
    if (t === 'a-tab-catalog') { ui.aLeftTab = 'catalog'; rerender(); return; }
    if (t === 'a-tab-props') { ui.aRightTab = 'props'; rerender(); return; }
    if (t === 'a-tab-wires') { ui.aRightTab = 'wires'; rerender(); return; }
    if (t === 'a-tab-groups') { ui.aRightTab = 'groups'; rerender(); return; }
    if (t === 'b-tree') { ui.bTreeOpen = !ui.bTreeOpen; }
    else if (t === 'b-insp') { ui.bInspOpen = !ui.bInspOpen; }
    else if (t === 'b-focus') { ui.bFocus = !ui.bFocus; }
    else if (t === 'cc-tree') { ui.ccTreeCollapsed = !ui.ccTreeCollapsed; ui.ccTreeAuto = false; }
    else if (t === 'cc-insp-float') { ui.ccInspFloating = !ui.ccInspFloating; }
    else if (t === 'cc-rail') { ui.ccRailExpanded = !ui.ccRailExpanded; }
    else if (t === 'a-left') { ui.aLeftCollapsed = !ui.aLeftCollapsed; }
    else if (t === 'a-right') { ui.aRightCollapsed = !ui.aRightCollapsed; }
    rerender();
  }

  function startResize(sp, e) {
    const side = sp.dataset.splitter; // left | right | cc-left
    const startX = e.clientX;
    const sel = side === 'left' ? '.ca-left' : side === 'right' ? '.ca-right' : '.cc-tree';
    const panelEl = document.querySelector(sel);
    if (!panelEl) return;
    const startW = panelEl.offsetWidth;
    const growRight = side === 'left' || side === 'cc-left';
    const move = ev => {
      const dx = ev.clientX - startX;
      const w = growRight ? startW + dx : startW - dx;
      const clamped = Math.min(420, Math.max(200, w));
      panelEl.style.width = clamped + 'px';
      panelEl.style.flexBasis = clamped + 'px';
      if (side === 'left') state.ui.caLeftW = clamped;
      else if (side === 'cc-left') state.ui.ccTreeW = clamped;
      else state.ui.caRightW = clamped;
    };
    const up = () => { document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up); };
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
    e.preventDefault();
  }

  function renderSearchDrop(input) {
    let drop = input.parentElement.querySelector('.search-drop');
    if (!drop) {
      drop = document.createElement('div');
      drop.className = 'search-drop';
      input.parentElement.appendChild(drop);
    }
    const res = search(input.value);
    if (!input.value) { drop.remove(); return; }
    drop.innerHTML = res.length ? res.map((r, i) =>
      `<button class="sitem" data-si="${i}"><span>${esc(r.label)}</span><span class="kind">${r.kind}</span></button>`).join('')
      : '<div class="empty">Ничего не найдено</div>';
    drop.onclick = e => {
      const b = e.target.closest('[data-si]');
      if (b) { drop.remove(); input.value = ''; res[Number(b.dataset.si)].go(); }
    };
  }

  function init() {
    bindGlobal();
    rerender();
    toast('Прототип ALPHA8-UX-B: три концепции интерфейса «Точно». Данные демонстрационные.', 'demo');
  }

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  return { state, MODULES, ctx, toast, demo, setConcept, setModule, setPanel, setFloor, select, setZoom, toggleDensity, renderTree, renderInspector, renderCanvasInto, rerenderCanvas, rerender, init, search, openPalette };
})();