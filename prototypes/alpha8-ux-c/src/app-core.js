/* ALPHA8-UX-C · Состояние, навигация, дерево проекта и инспектор. */

const App = (() => {
  'use strict';

  const initialW = (typeof window !== 'undefined' ? window.innerWidth : 1440);
  const layerDefaults = {};
  for (const l of Data.LAYER_DEFS) layerDefaults[l.id] = true;

  const state = {
    module: 'panel',
    subview: 'plan',
    routeView: 'plan',
    docTab: 'spec',
    catalogKind: 'all',
    buildingId: 'b1',
    panelId: 'p1',
    floorId: 'f1',
    sel: { kind: 'dev', id: 'd03' },
    zoom: 1,
    activeCircuit: null,
    layers: layerDefaults,
    density: 'standard',
    dirty: false,
    expanded: {
      root: true, b1: true, 'b1-panels': true, 'b1-floors': true,
      p1: true, pr1: true, f1: true,
    },
    ui: {
      railExpanded: initialW >= 1560,
      leftOpen: initialW >= 1140,
      rightOpen: initialW >= 1240,
      leftTab: 'tree',
      inspTab: 'props',
      inspectorFloating: false,
      leftW: initialW >= 1560 ? 276 : 236,
      rightW: initialW >= 1560 ? 308 : 272,
      focus: false,
      issuesOpen: false,
      registerOpen: true,
      userLeft: false,
      userRight: false,
      userRail: false,
    },
    paletteOpen: false,
  };

  const MODULES = [
    { id: 'panel', name: 'Щитовая', icon: 'panel' },
    { id: 'points', name: 'Электроточки', icon: 'points' },
    { id: 'model3d', name: '3D-модель здания', icon: 'model3d' },
    { id: 'routing', name: 'Трассировка', icon: 'routing' },
    { id: 'schematics', name: 'Электрические схемы', icon: 'schematics' },
    { id: 'documentation', name: 'Документация', icon: 'documentation' },
    { id: 'library', name: 'Библиотека оборудования', icon: 'library' },
  ];

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function moduleName(id) { const m = MODULES.find(x => x.id === (id || state.module)); return m ? m.name : id; }

  function findDevice(id) {
    for (const pid of Object.keys(Data.PANELS)) {
      const p = Data.PANELS[pid];
      for (const r of p.rails) for (const d of r.devices) if (d.id === id) return { dev: d, rail: r, panel: p };
    }
    return null;
  }
  function findPoint(id) { return Data.POINTS.find(p => p.id === id) || null; }
  function findCircuit(id) { return Data.CIRCUITS.find(c => c.id === id) || null; }
  function findFloorBuilding(fid) { return Data.BUILDINGS.find(b => b.floors.includes(fid)); }
  function pointCount(c) { return c ? c.points.length : 0; }

  function building() { return Data.BUILDINGS.find(b => b.id === state.buildingId) || Data.BUILDINGS[0]; }
  function panel() { return Data.PANELS[state.panelId] || Data.PANELS.p1; }
  function floor() { return Data.FLOORS[state.floorId] || Data.FLOORS.f1; }

  function ctx() {
    return {
      module: state.module,
      sel: state.sel,
      buildingId: state.buildingId,
      panelId: state.panelId,
      floorId: state.floorId,
      subview: state.subview,
      routeView: state.routeView,
      docTab: state.docTab,
      catalogKind: state.catalogKind,
      zoom: state.zoom,
      activeCircuit: state.activeCircuit,
      layers: state.layers,
      registerOpen: state.ui.registerOpen,
    };
  }

  function toast(msg, kind) {
    const box = document.getElementById('toasts');
    if (!box) return;
    const t = document.createElement('div');
    t.className = 'toast ' + (kind || '');
    t.textContent = msg;
    box.appendChild(t);
    setTimeout(() => t.remove(), 3200);
  }

  function selectionBelongsTo(sel, bid) {
    if (!sel) return true;
    if (sel.kind === 'dev') { const f = findDevice(sel.id); return !!(f && f.panel.buildingId === bid); }
    if (sel.kind === 'panel') { const p = Data.PANELS[sel.id]; return !!(p && p.buildingId === bid); }
    if (sel.kind === 'point') { const p = findPoint(sel.id); const b = p && findFloorBuilding(p.floorId); return !!(b && b.id === bid); }
    if (sel.kind === 'floor') { const b = findFloorBuilding(sel.id); return !!(b && b.id === bid); }
    if (sel.kind === 'circuit') { const c = findCircuit(sel.id); const p = c && Data.PANELS[c.panelId]; return !!(p && p.buildingId === bid); }
    return true;
  }

  function reveal(kind, id) {
    const ex = state.expanded;
    ex.root = true;
    if (kind === 'dev') {
      const f = findDevice(id);
      if (f) { ex[f.panel.buildingId] = true; ex[f.panel.buildingId + '-panels'] = true; ex[f.panel.id] = true; ex[f.rail.id] = true; }
    } else if (kind === 'panel') {
      const p = Data.PANELS[id];
      if (p) { ex[p.buildingId] = true; ex[p.buildingId + '-panels'] = true; ex[p.id] = true; }
    } else if (kind === 'point') {
      const p = findPoint(id);
      if (p) { const b = findFloorBuilding(p.floorId); if (b) { ex[b.id] = true; ex[b.id + '-floors'] = true; } ex[p.floorId] = true; }
    } else if (kind === 'floor') {
      const b = findFloorBuilding(id);
      if (b) { ex[b.id] = true; ex[b.id + '-floors'] = true; } ex[id] = true;
    } else if (kind === 'circuit') {
      const c = findCircuit(id);
      if (c) { const p = Data.PANELS[c.panelId]; if (p) { ex[p.buildingId] = true; ex[p.buildingId + '-panels'] = true; ex[p.id] = true; } }
    }
  }

  function applySelection(kind, id) {
    if (kind === 'dev') {
      const f = findDevice(id);
      if (!f) return;
      state.panelId = f.panel.id; state.buildingId = f.panel.buildingId;
      if (!Data.BUILDINGS.find(b => b.id === state.buildingId).floors.includes(state.floorId)) state.floorId = Data.BUILDINGS.find(b => b.id === state.buildingId).floors[0];
      if (f.dev.circuit) state.activeCircuit = f.dev.circuit;
    } else if (kind === 'point') {
      const p = findPoint(id);
      if (!p) return;
      const b = findFloorBuilding(p.floorId);
      state.floorId = p.floorId;
      if (b) {
        state.buildingId = b.id;
        const pp = Data.PANELS[state.panelId];
        if (!pp || pp.buildingId !== b.id) state.panelId = b.panels[0];
      }
      if (p.circuit) state.activeCircuit = p.circuit;
    } else if (kind === 'panel') {
      const p = Data.PANELS[id];
      if (!p) return;
      state.panelId = p.id; state.buildingId = p.buildingId;
      const b = building();
      if (!b.floors.includes(state.floorId)) state.floorId = b.floors[0];
    } else if (kind === 'floor') {
      const b = findFloorBuilding(id);
      if (!b) return;
      state.floorId = id; state.buildingId = b.id;
      if (!b.panels.includes(state.panelId)) state.panelId = b.panels[0];
    } else if (kind === 'circuit') {
      const c = findCircuit(id);
      if (!c) return;
      const p = Data.PANELS[c.panelId];
      state.activeCircuit = id;
      if (p) {
        state.panelId = p.id; state.buildingId = p.buildingId;
        const b = building();
        if (!b.floors.includes(state.floorId)) state.floorId = b.floors[0];
      }
    }
    state.sel = { kind, id };
    state.ui.inspTab = 'props';
    reveal(kind, id);
  }

  function select(kind, id) {
    applySelection(kind, id);
    api.rerender();
  }

  function navigateTo(kind, id, opts) {
    opts = opts || {};
    if (kind === 'issue') return goToIssue(id);
    if (kind === 'building') {
      setBuildingInternal(id);
      state.expanded[id] = true;
      state.expanded[id + '-panels'] = true;
      api.rerender();
      return;
    }
    applySelection(kind, id);
    if (kind === 'dev' || kind === 'panel') state.module = 'panel';
    else if (kind === 'point') { state.module = 'points'; state.subview = opts.subview || 'plan'; }
    else if (kind === 'floor') { state.module = opts.module || 'points'; if (state.module === 'points') state.subview = 'plan'; }
    else if (kind === 'circuit') { state.module = 'routing'; state.routeView = 'plan'; }
    else if (kind === 'catalog') state.module = 'library';
    api.rerender();
  }

  function goToIssue(id) {
    const iss = Data.ISSUES.find(x => x.id === id);
    if (!iss) return;
    if (iss.floorId && Data.FLOORS[iss.floorId]) state.floorId = iss.floorId;
    applySelection(iss.sel.kind, iss.sel.id);
    state.module = iss.module;
    if (iss.subview) state.subview = iss.subview;
    if (iss.routeView) state.routeView = iss.routeView;
    state.ui.issuesOpen = false;
    api.rerender();
  }

  function setBuildingInternal(bid) {
    const b = Data.BUILDINGS.find(x => x.id === bid);
    if (!b) return;
    state.buildingId = bid;
    if (!b.panels.includes(state.panelId)) state.panelId = b.panels[0];
    if (!b.floors.includes(state.floorId)) state.floorId = b.floors[0];
    if (!selectionBelongsTo(state.sel, bid)) state.sel = null;
    if (state.activeCircuit) {
      const c = findCircuit(state.activeCircuit);
      const p = c && Data.PANELS[c.panelId];
      if (p && p.buildingId !== bid) state.activeCircuit = null;
    }
  }
  function setPanelInternal(pid) {
    const p = Data.PANELS[pid];
    if (!p) return;
    state.panelId = pid; state.buildingId = p.buildingId;
    const b = building();
    if (!b.floors.includes(state.floorId)) state.floorId = b.floors[0];
    if (state.sel) {
      if (state.sel.kind === 'dev') { const f = findDevice(state.sel.id); if (!f || f.panel.id !== pid) state.sel = null; }
      else if (state.sel.kind === 'panel' && state.sel.id !== pid) state.sel = null;
      else if (state.sel.kind === 'circuit') { const c = findCircuit(state.sel.id); if (!c || c.panelId !== pid) state.sel = null; }
    }
    if (state.activeCircuit) { const c = findCircuit(state.activeCircuit); if (!c || c.panelId !== pid) state.activeCircuit = null; }
  }
  function setFloorInternal(fid) {
    const b = findFloorBuilding(fid);
    if (!b) return;
    state.floorId = fid; state.buildingId = b.id;
    if (!b.panels.includes(state.panelId)) state.panelId = b.panels[0];
    if (state.sel) {
      if (state.sel.kind === 'point') { const p = findPoint(state.sel.id); if (!p || p.floorId !== fid) state.sel = null; }
      else if (state.sel.kind === 'floor' && state.sel.id !== fid) state.sel = null;
    }
  }

  // ---------- Дерево проекта (иерархия без дублей этажей) ----------
  function treeNode(opts) {
    const selCls = opts.selected ? 'sel' : '';
    const ctxCls = opts.active ? 'active-ctx' : '';
    const caret = opts.hasChildren
      ? `<button class="caret-btn" data-tree-caret="${esc(opts.key)}" aria-label="${opts.open ? 'Свернуть' : 'Развернуть'}" aria-expanded="${opts.open ? 'true' : 'false'}">${Icons.get(opts.open ? 'chevronDown' : 'chevronRight', 12)}</button>`
      : '<span class="caret-sp"></span>';
    return `<div class="tree-row depth-${opts.depth}"><div class="t-node ${selCls} ${ctxCls}" data-tree-node="${esc(opts.kind)}" data-id="${esc(opts.id)}" title="${esc(opts.title || opts.name)}">
      ${caret}<span class="t-ico"${opts.color ? ` style="color:${opts.color}"` : ''}>${Icons.get(opts.icon || 'file', 13)}</span>
      <span class="nm">${esc(opts.name)}</span>${opts.meta ? `<span class="meta">${esc(opts.meta)}</span>` : ''}
    </div></div>`;
  }
  function renderTree() {
    const ex = state.expanded;
    const sel = state.sel;
    const parts = ['<div class="tree" role="tree" aria-label="Дерево проекта">'];
    parts.push(treeNode({ depth: 0, kind: 'project', id: 'project', key: 'root', icon: 'folder', name: Data.state.project.name, hasChildren: true, open: !!ex.root, selected: false }));
    if (ex.root) {
      for (const b of Data.BUILDINGS) {
        const bOpen = !!ex[b.id];
        parts.push(treeNode({ depth: 1, kind: 'building', id: b.id, key: b.id, icon: 'building', name: b.name, hasChildren: true, open: bOpen, active: b.id === state.buildingId, meta: String(b.panels.length + b.floors.length) }));
        if (!bOpen) continue;
        const pKey = b.id + '-panels';
        parts.push(treeNode({ depth: 2, kind: 'group', id: pKey, key: pKey, icon: 'panel', name: 'Щиты', meta: String(b.panels.length), hasChildren: true, open: !!ex[pKey] }));
        if (ex[pKey]) {
          for (const pid of b.panels) {
            const p = Data.PANELS[pid];
            const devCount = p.rails.reduce((a, r) => a + r.devices.length, 0);
            const pOpen = !!ex[pid];
            const selP = sel && sel.kind === 'panel' && sel.id === pid;
            parts.push(treeNode({ depth: 3, kind: 'panel', id: pid, key: pid, icon: 'panel', name: p.name, meta: String(devCount), hasChildren: p.rails.length > 0, open: pOpen, selected: selP, active: pid === state.panelId && state.buildingId === b.id }));
            if (!pOpen) continue;
            for (const r of p.rails) {
              const rOpen = !!ex[r.id];
              parts.push(treeNode({ depth: 4, kind: 'rail', id: r.id, key: r.id, icon: 'layers', name: r.name, meta: String(r.devices.length), hasChildren: r.devices.length > 0, open: rOpen }));
              if (!rOpen) continue;
              for (const d of r.devices) {
                const selD = sel && sel.kind === 'dev' && sel.id === d.id;
                parts.push(treeNode({ depth: 5, kind: 'dev', id: d.id, key: d.id, icon: 'grid', color: Data.KINDS[d.kind].color, name: (d.ref ? d.ref + ' · ' : '') + d.name, title: d.name + ' — ' + d.params, selected: selD }));
              }
            }
          }
        }
        const fKey = b.id + '-floors';
        parts.push(treeNode({ depth: 2, kind: 'group', id: fKey, key: fKey, icon: 'floor', name: 'Этажи', meta: String(b.floors.length), hasChildren: true, open: !!ex[fKey] }));
        if (ex[fKey]) {
          for (const fid of b.floors) {
            const fl = Data.FLOORS[fid];
            const pts = Data.POINTS.filter(p => p.floorId === fid);
            const fOpen = !!ex[fid];
            const selF = sel && sel.kind === 'floor' && sel.id === fid;
            parts.push(treeNode({ depth: 3, kind: 'floor', id: fid, key: fid, icon: 'floor', name: fl.name, meta: String(pts.length), hasChildren: true, open: fOpen, selected: selF, active: fid === state.floorId && state.buildingId === b.id }));
            if (!fOpen) continue;
            for (const pt of pts) {
              const selPt = sel && sel.kind === 'point' && sel.id === pt.id;
              const icon = pt.kind === 'lamp' ? 'points' : pt.kind === 'switch' ? 'schematics' : 'box';
              parts.push(treeNode({ depth: 4, kind: 'point', id: pt.id, key: pt.id, icon, name: pt.name, title: pt.name, selected: selPt }));
            }
          }
        }
      }
    }
    parts.push('</div>');
    return parts.join('');
  }

  // ---------- Инспектор ----------
  function field(label, control) {
    return `<label class="f-label">${esc(label)}</label><div class="f-ctl">${control}</div>`;
  }
  function inputHtml(fieldName, value, placeholder) {
    return `<input class="input" data-insp="${esc(fieldName)}" value="${esc(value || '')}" placeholder="${esc(placeholder || '')}">`;
  }
  function badges(text, cls) { return `<span class="badge ${cls || ''}">${esc(text)}</span>`; }
  function linkBtn(kind, id, label, icon) {
    return `<button class="link-btn" data-goto="${esc(kind)}" data-id="${esc(id)}">${Icons.get(icon || 'link', 13)}<span>${esc(label)}</span></button>`;
  }
  function demoNote(text) { return `<div class="demo-note">${esc(text || 'Демо-данные · изменения сохраняются только в памяти прототипа до перезагрузки.')}</div>`; }

  function propsEmpty() {
    const counts = {
      b: Data.BUILDINGS.length, p: Object.keys(Data.PANELS).length,
      f: Object.keys(Data.FLOORS).length, pt: Data.POINTS.length, c: Data.CIRCUITS.length,
    };
    return `<div class="inspector-section">
      <div class="insp-title">Проект «${esc(Data.state.project.name)}»</div>
      <div class="proj-stats">
        <div><b>${counts.b}</b><span>здания</span></div><div><b>${counts.p}</b><span>щита</span></div>
        <div><b>${counts.f}</b><span>этажа</span></div><div><b>${counts.pt}</b><span>точек</span></div>
        <div><b>${counts.c}</b><span>линии</span></div>
      </div>
      <p class="insp-hint">Выберите элемент в дереве, на полотне или в реестре линий — здесь появятся его свойства. Контекст выбора сохраняется при переключении модулей.</p>
      ${demoNote()}
    </div>`;
  }
  function inspectDev(f) {
    const d = f.dev;
    const circuits = Data.CIRCUITS.filter(c => c.panelId === f.panel.id);
    const c = Data.CIRCUITS.find(x => x.id === d.circuit);
    return `<div class="inspector-section">
      <div class="insp-title">${Icons.get('grid', 14)} ${esc(Data.KINDS[d.kind].label)}</div>
      <div class="fields">
        ${field('Обозначение', badges(d.ref || d.id))}
        ${field('Название', inputHtml('name', d.name))}
        ${field('Параметры', inputHtml('params', d.params))}
        ${field('Тип', badges(Data.KINDS[d.kind].short + ' · ' + d.mw + ' мод.'))}
        ${field('Расположение', badges(f.panel.name + ' · ' + f.rail.name))}
        ${field('Линия', `<select class="input" data-insp="circuit"><option value="">— не задана —</option>${circuits.map(x => `<option value="${x.id}" ${d.circuit === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>`)}
        ${field('Комментарий', `<textarea class="input" rows="2" data-insp="comment" placeholder="Демо-комментарий">${esc(d.comment || '')}</textarea>`)}
      </div>
      ${c ? `<div class="insp-block"><div class="h-label">Связь с линией</div>${linkBtn('circuit', c.id, c.name, 'routing')}<div class="insp-sub">Потребителей: ${c.points.length}${c.cable === '—' ? ' · кабель не задан (демо)' : ' · кабель ' + esc(c.cable) + ' (демо)'}</div></div>` : '<div class="insp-sub" style="margin-top:8px">Линия не назначена.</div>'}
      <div class="insp-actions"><button class="btn" data-open-module="schematics">${Icons.get('schematics', 13)} Схема</button><button class="btn" data-goto="panel" data-id="${f.panel.id}">${Icons.get('panel', 13)} Щит</button></div>
      ${demoNote()}
    </div>`;
  }
  function inspectPoint(p) {
    const fl = Data.FLOORS[p.floorId];
    const c = Data.CIRCUITS.find(x => x.id === p.circuit);
    const typeLabel = p.kind === 'lamp' ? 'Светильник' : p.kind === 'switch' ? 'Выключатель' : 'Розетка';
    const floorCircuits = Data.CIRCUITS.filter(x => x.points.includes(p.id));
    return `<div class="inspector-section">
      <div class="insp-title">${Icons.get('points', 14)} Электроточка</div>
      <div class="fields">
        ${field('Название', inputHtml('name', p.name))}
        ${field('Тип', badges(typeLabel))}
        ${field('Этаж', badges(fl ? fl.name : p.floorId))}
        ${field('Линия', `<select class="input" data-insp="circuit"><option value="">— не задана —</option>${floorCircuits.map(x => `<option value="${x.id}" ${p.circuit === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>`)}
        ${field('Комментарий', `<textarea class="input" rows="2" data-insp="comment" placeholder="Демо-комментарий">${esc(p.comment || '')}</textarea>`)}
      </div>
      ${p.kind === 'socket' ? `<div class="insp-block"><div class="h-label">Подрозетник</div><button class="btn" data-open-subview="box" data-floor="${p.floorId}">${Icons.get('box', 13)} Расключение подрозетника</button></div>` : ''}
      <div class="insp-actions"><button class="btn" data-open-subview="wall" data-floor="${p.floorId}">${Icons.get('points', 13)} Развёртка стены</button>${c ? `<button class="btn" data-goto="circuit" data-id="${c.id}">${Icons.get('routing', 13)} Трасса</button>` : ''}</div>
      ${demoNote('Координаты и высоты точек условные (демо); изменения — только в памяти.')}
    </div>`;
  }
  function inspectPanel(p) {
    const devCount = p.rails.reduce((a, r) => a + r.devices.length, 0);
    const circuits = Data.CIRCUITS.filter(c => c.panelId === p.id);
    return `<div class="inspector-section">
      <div class="insp-title">${Icons.get('panel', 14)} Щит</div>
      <div class="fields">
        ${field('Название', inputHtml('name', p.name))}
        ${field('Назначение', badges(p.kind))}
        ${field('Здание', badges((Data.BUILDINGS.find(b => b.panels.includes(p.id)) || {}).name || '—'))}
        ${field('Реек / аппаратов', badges(p.rails.length + ' / ' + devCount))}
        ${field('Линий', badges(String(circuits.length)))}
      </div>
      <div class="insp-block"><div class="h-label">Линии щита</div>${circuits.length ? circuits.map(c => `<button class="link-btn" data-sel="circuit" data-id="${c.id}">${Icons.get('routing', 13)}<span>${esc(c.name)}</span><em>${c.points.length}</em></button>`).join('') : '<div class="insp-sub">Группы не назначены (демо).</div>'}</div>
      <div class="insp-actions"><button class="btn primary" data-goto="panel" data-id="${p.id}">${Icons.get('panel', 13)} Открыть Щитовую</button><button class="btn" data-open-module="schematics">${Icons.get('schematics', 13)} Схема</button></div>
      ${demoNote('Демонстрационный щит; состав и параметры условные.')}
    </div>`;
  }
  function inspectFloor(id) {
    const fl = Data.FLOORS[id];
    if (!fl) return '';
    const b = findFloorBuilding(id);
    const pts = Data.POINTS.filter(p => p.floorId === id);
    return `<div class="inspector-section">
      <div class="insp-title">${Icons.get('floor', 14)} Этаж</div>
      <div class="fields">
        ${field('Название', badges(fl.name))}
        ${field('Здание', badges(b ? b.name : '—'))}
        ${field('Помещений', badges(String(fl.rooms.length)))}
        ${field('Электроточек', badges(String(pts.length)))}
      </div>
      <div class="insp-actions"><button class="btn primary" data-goto="floor" data-id="${id}">${Icons.get('points', 13)} План этажа</button><button class="btn" data-open-subview="wall" data-floor="${id}">${Icons.get('points', 13)} Развёртка</button><button class="btn" data-open-module="model3d" data-id="${id}">${Icons.get('model3d', 13)} 3D</button></div>
      ${demoNote('Геометрия помещений и высоты условные (демо).')}
    </div>`;
  }
  function inspectCircuit(c) {
    const p = Data.PANELS[c.panelId];
    const f = findDevice(c.fromDev);
    const dev = f ? f.dev : null;
    const pts = c.points.map(findPoint).filter(Boolean);
    return `<div class="inspector-section">
      <div class="insp-title">${Icons.get('routing', 14)} Линия группы</div>
      <div class="fields">
        ${field('Название', inputHtml('name', c.name))}
        ${field('Щит', badges(p ? p.name : '—'))}
        ${field('Аппарат', dev ? `<button class="link-btn compact" data-sel="dev" data-id="${dev.id}">${Icons.get('grid', 13)}<span>${esc((dev.ref || dev.id) + ' · ' + dev.name)}</span></button>` : badges('—'))}
        ${field('Кабель (демо)', inputHtml('cable', c.cable === '—' ? '' : c.cable, 'не задано'))}
        ${field('Длина, м (демо)', `<input class="input" type="number" min="0" step="1" data-insp="len" value="${c.len != null ? c.len : ''}">`)}
        ${field('Фаза / нагрузка', badges(c.phase + ' · ' + c.load.toFixed(1) + ' кВт'))}
      </div>
      <div class="insp-block"><div class="h-label">Потребители (${pts.length})</div>
        ${pts.map(pt => `<button class="link-btn" data-sel="point" data-id="${pt.id}">${Icons.get('points', 13)}<span>${esc(pt.name)}</span></button>`).join('')}
      </div>
      <div class="insp-actions"><button class="btn primary" data-goto="panel" data-id="${c.panelId}">${Icons.get('panel', 13)} Щит</button><button class="btn" data-goto="circuit" data-id="${c.id}">${Icons.get('routing', 13)} Трассировка</button></div>
      ${demoNote('Параметры линии условные (демо); отсутствие кабеля помечено в реестре.')}
    </div>`;
  }
  function inspectCatalog(c) {
    const k = Data.KINDS[c.kind];
    return `<div class="inspector-section">
      <div class="insp-title">${Icons.get('library', 14)} Позиция каталога</div>
      <div class="fields">
        ${field('Название', badges(c.name))}
        ${field('Тип', badges(k.label))}
        ${field('Параметры', badges(c.params))}
      </div>
      <p class="insp-hint">Демонстрационная позиция каталога. Добавление в проект и подбор по характеристикам в прототипе не реализованы.</p>
      ${demoNote('Каталог условный: без артикулов, производителей и подтверждённых SKU.')}
    </div>`;
  }

  function renderRelations() {
    const sel = state.sel;
    if (!sel) {
      return `<div class="inspector-section"><div class="insp-title">${Icons.get('link', 14)} Связи проекта</div>
        <p class="insp-hint">Выберите аппарат, точку или линию — здесь появятся связи: щит, линия, потребители и переходы между модулями.</p>
        <div class="insp-block"><div class="h-label">Линии проекта</div>${Data.CIRCUITS.map(c => `<button class="link-btn" data-goto="circuit" data-id="${c.id}">${Icons.get('routing', 13)}<span>${esc(c.name)}</span><em>${c.points.length}</em></button>`).join('')}</div>${demoNote()}</div>`;
    }
    if (sel.kind === 'dev') {
      const f = findDevice(sel.id);
      if (!f) return '';
      const c = Data.CIRCUITS.find(x => x.id === f.dev.circuit);
      return `<div class="inspector-section"><div class="insp-title">${Icons.get('link', 14)} Связи аппарата</div>
        <div class="rel-node"><b>${esc((f.dev.ref || f.dev.id) + ' · ' + f.dev.name)}</b><span>${esc(f.panel.name)} · ${esc(f.rail.name)}</span></div>
        ${c ? `<div class="rel-arrow">${Icons.get('link', 14)} Линия</div><button class="rel-card" data-goto="circuit" data-id="${c.id}"><b>${esc(c.name)}</b><span>${c.points.length} потребителей · ${c.cable === '—' ? 'кабель не задан' : esc(c.cable)}</span></button>
        <div class="h-label">Потребители</div>${c.points.map(pid => { const p = findPoint(pid); return p ? `<button class="link-btn" data-goto="point" data-id="${p.id}">${Icons.get('points', 13)}<span>${esc(p.name)}</span></button>` : ''; }).join('')}` : '<p class="insp-hint">Линия не назначена — связи с потребителями не заданы (демо).</p>'}
        <div class="insp-actions"><button class="btn" data-goto="panel" data-id="${f.panel.id}">${Icons.get('panel', 13)} Щит</button></div></div>`;
    }
    if (sel.kind === 'point') {
      const p = findPoint(sel.id);
      if (!p) return '';
      const c = Data.CIRCUITS.find(x => x.id === p.circuit);
      const dev = c ? findDevice(c.fromDev) : null;
      return `<div class="inspector-section"><div class="insp-title">${Icons.get('link', 14)} Связи точки</div>
        <div class="rel-node"><b>${esc(p.name)}</b><span>${esc((Data.FLOORS[p.floorId] || {}).name || '')}</span></div>
        ${c ? `<div class="rel-arrow">${Icons.get('link', 14)} Линия</div><button class="rel-card" data-goto="circuit" data-id="${c.id}"><b>${esc(c.name)}</b><span>${dev ? esc('Аппарат ' + (dev.dev.ref || dev.dev.id)) : 'Аппарат не задан'} · ${esc(Data.PANELS[c.panelId].name)}</span></button>` : '<p class="insp-hint">Линия не назначена (демо).</p>'}
        <div class="insp-actions"><button class="btn" data-open-subview="wall" data-floor="${p.floorId}">${Icons.get('points', 13)} Развёртка</button>${c ? `<button class="btn" data-goto="circuit" data-id="${c.id}">${Icons.get('routing', 13)} Трасса</button>` : ''}</div></div>`;
    }
    if (sel.kind === 'circuit') {
      const c = findCircuit(sel.id);
      if (!c) return '';
      const p = Data.PANELS[c.panelId];
      const f = findDevice(c.fromDev);
      return `<div class="inspector-section"><div class="insp-title">${Icons.get('link', 14)} Связи линии</div>
        <div class="rel-node"><b>${esc(c.name)}</b><span>${esc(p ? p.name : '')} · ${c.points.length} потребителей</span></div>
        ${f ? `<div class="h-label">Источник</div><button class="rel-card" data-goto="dev" data-id="${f.dev.id}"><b>${esc((f.dev.ref || f.dev.id) + ' · ' + f.dev.name)}</b><span>${esc(f.rail.name)}</span></button>` : ''}
        <div class="h-label">Потребители</div>${c.points.map(pid => { const pt = findPoint(pid); return pt ? `<button class="link-btn" data-goto="point" data-id="${pt.id}">${Icons.get('points', 13)}<span>${esc(pt.name)}</span></button>` : ''; }).join('')}
        <div class="insp-actions"><button class="btn" data-goto="panel" data-id="${c.panelId}">${Icons.get('panel', 13)} Щит</button><button class="btn" data-goto="circuit" data-id="${c.id}">${Icons.get('routing', 13)} В трассировку</button></div></div>`;
    }
    if (sel.kind === 'panel') {
      const p = Data.PANELS[sel.id];
      if (!p) return '';
      const circuits = Data.CIRCUITS.filter(c => c.panelId === p.id);
      const floors = (Data.BUILDINGS.find(b => b.panels.includes(p.id)) || { floors: [] }).floors;
      return `<div class="inspector-section"><div class="insp-title">${Icons.get('link', 14)} Связи щита</div>
        <div class="rel-node"><b>${esc(p.name)}</b><span>${esc(p.kind)}</span></div>
        <div class="h-label">Линии (${circuits.length})</div>${circuits.length ? circuits.map(c => `<button class="link-btn" data-goto="circuit" data-id="${c.id}">${Icons.get('routing', 13)}<span>${esc(c.name)}</span><em>${c.points.length}</em></button>`).join('') : '<div class="insp-sub">Группы не назначены (демо).</div>'}
        <div class="h-label">Этажи здания</div>${floors.map(fid => `<button class="link-btn" data-goto="floor" data-id="${fid}">${Icons.get('floor', 13)}<span>${esc(Data.FLOORS[fid].name)}</span></button>`).join('')}
      </div>`;
    }
    if (sel.kind === 'floor') {
      const fl = Data.FLOORS[sel.id];
      if (!fl) return '';
      return `<div class="inspector-section"><div class="insp-title">${Icons.get('link', 14)} Связи этажа</div>
        <div class="rel-node"><b>${esc(fl.name)}</b><span>${esc((findFloorBuilding(sel.id) || {}).name || '')}</span></div>
        <div class="insp-actions"><button class="btn" data-goto="floor" data-id="${sel.id}">${Icons.get('points', 13)} План</button><button class="btn" data-open-subview="wall" data-floor="${sel.id}">${Icons.get('points', 13)} Развёртка</button><button class="btn" data-open-module="model3d">${Icons.get('model3d', 13)} 3D</button></div>
        <div class="h-label">Точки этажа (${Data.POINTS.filter(p => p.floorId === sel.id).length})</div>
        ${Data.POINTS.filter(p => p.floorId === sel.id).map(p => `<button class="link-btn" data-goto="point" data-id="${p.id}">${Icons.get('points', 13)}<span>${esc(p.name)}</span></button>`).join('')}
      </div>`;
    }
    if (sel.kind === 'catalog') return inspectCatalog(Data.CATALOG.find(c => c.id === sel.id) || { kind: 'breaker', name: '', params: '' });
    return '';
  }

  function renderLayers() {
    return `<div class="inspector-section"><div class="insp-title">${Icons.get('layers', 14)} Слои полотна</div>
      <div class="layer-list">${Data.LAYER_DEFS.map(l => `<label class="layer-row"><input type="checkbox" data-layer="${l.id}" ${state.layers[l.id] ? 'checked' : ''}><span class="layer-text"><b>${esc(l.label)}</b><em>${esc(l.hint)}</em></span></label>`).join('')}</div>
      <p class="insp-hint">Слои применяются к рабочему полотну активного модуля (демо). Скрытие слоя не удаляет данные.</p>
      ${demoNote('Видимость слоёв — реальное взаимодействие прототипа; настройки не сохраняются после перезагрузки.')}
    </div>`;
  }

  function renderInspector() {
    const tab = state.ui.inspTab;
    if (tab === 'layers') return renderLayers();
    if (tab === 'relations') return renderRelations();
    const sel = state.sel;
    if (!sel) return propsEmpty();
    if (sel.kind === 'dev') { const f = findDevice(sel.id); return f ? inspectDev(f) : propsEmpty(); }
    if (sel.kind === 'point') { const p = findPoint(sel.id); return p ? inspectPoint(p) : propsEmpty(); }
    if (sel.kind === 'panel') { const p = Data.PANELS[sel.id]; return p ? inspectPanel(p) : propsEmpty(); }
    if (sel.kind === 'floor') return inspectFloor(sel.id) || propsEmpty();
    if (sel.kind === 'circuit') { const c = findCircuit(sel.id); return c ? inspectCircuit(c) : propsEmpty(); }
    if (sel.kind === 'catalog') { const c = Data.CATALOG.find(x => x.id === sel.id); return c ? inspectCatalog(c) : propsEmpty(); }
    return propsEmpty();
  }

  function selLabel() {
    const sel = state.sel;
    if (!sel) return 'Ничего не выбрано';
    if (sel.kind === 'dev') { const f = findDevice(sel.id); return f ? (f.dev.name + ' · ' + f.panel.name) : sel.id; }
    if (sel.kind === 'point') { const p = findPoint(sel.id); return p ? p.name : sel.id; }
    if (sel.kind === 'panel') { const p = Data.PANELS[sel.id]; return p ? 'Щит ' + p.name : sel.id; }
    if (sel.kind === 'floor') { const f = Data.FLOORS[sel.id]; return f ? f.name : sel.id; }
    if (sel.kind === 'circuit') { const c = findCircuit(sel.id); return c ? c.name : sel.id; }
    if (sel.kind === 'catalog') { const c = Data.CATALOG.find(x => x.id === sel.id); return c ? c.name : sel.id; }
    return sel.id;
  }

  // ---------- Поиск ----------
  function searchItems(q) {
    const s = (q || '').trim().toLowerCase();
    if (!s) return [];
    const out = [];
    for (const b of Data.BUILDINGS) if (b.name.toLowerCase().includes(s)) out.push({ kind: 'Здание', label: b.name, go: () => navigateTo('building', b.id) });
    for (const fid of Object.keys(Data.FLOORS)) {
      const fl = Data.FLOORS[fid];
      if (fl.name.toLowerCase().includes(s)) out.push({ kind: 'Этаж', label: fl.name, go: () => navigateTo('floor', fid) });
    }
    for (const pid of Object.keys(Data.PANELS)) {
      const p = Data.PANELS[pid];
      if (p.name.toLowerCase().includes(s) || p.kind.toLowerCase().includes(s)) out.push({ kind: 'Щит', label: p.name + ' · ' + p.kind, go: () => navigateTo('panel', pid) });
      for (const r of p.rails) for (const d of r.devices) {
        if ((d.name + ' ' + d.params + ' ' + (d.ref || '')).toLowerCase().includes(s)) {
          out.push({ kind: 'Аппарат', label: (d.ref ? d.ref + ' · ' : '') + d.name + ' · ' + p.name, go: () => navigateTo('dev', d.id) });
        }
      }
    }
    for (const pt of Data.POINTS) if (pt.name.toLowerCase().includes(s)) out.push({ kind: 'Точка', label: pt.name + ' · ' + (Data.FLOORS[pt.floorId] || {}).name, go: () => navigateTo('point', pt.id) });
    for (const c of Data.CIRCUITS) if ((c.name + ' ' + c.cable).toLowerCase().includes(s)) out.push({ kind: 'Линия', label: c.name + ' · ' + c.cable, go: () => navigateTo('circuit', c.id) });
    for (const c of Data.CATALOG) if ((c.name + ' ' + c.params + ' ' + Data.KINDS[c.kind].label).toLowerCase().includes(s)) out.push({ kind: 'Каталог', label: c.name + ' · ' + c.params, go: () => navigateTo('catalog', c.id) });
    return out.slice(0, 16);
  }

  const api = {
    state, MODULES, esc, moduleName, ctx, toast,
    findDevice, findPoint, findCircuit, findFloorBuilding, building, panel, floor,
    applySelection, select, navigateTo, goToIssue, setBuildingInternal, setPanelInternal, setFloorInternal,
    renderTree, renderInspector, selLabel, searchItems,
  };
  return api;
})();
