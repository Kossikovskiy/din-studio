/* ALPHA8-UX-E · Состояние, навигация, дерево проекта и инспектор.
   Архитектура унаследована от концепции C (ALPHA8-UX-C), данные — шкаф автоматики. */

const App = (() => {
  'use strict';

  const initialW = (typeof window !== 'undefined' ? window.innerWidth : 1440);
  const layerDefaults = {};
  for (const l of Data.LAYER_DEFS) layerDefaults[l.id] = true;

  const state = {
    module: 'panel',
    cabinetId: 'sha120',
    sel: { kind: 'dev', id: 'q10' },
    zoom: 1,
    activeCircuit: null,
    layers: layerDefaults,
    dirty: false,
    expanded: { root: true, sha120: true, 'sha120:r1': true },
    ui: {
      variant: 'e1',
      density: 'standard',
      railExpanded: initialW >= 1560,
      leftOpen: initialW >= 1140,
      rightOpen: initialW >= 1240,
      leftTab: 'tree',
      inspTab: 'props',
      leftW: initialW >= 1560 ? 288 : 240,
      rightW: initialW >= 1560 ? 316 : 276,
      focus: false,
      userLeft: false,
      userRight: false,
      userRail: false,
    },
    paletteOpen: false,
    dialog: null,
    ctxMenu: null,
    treeQuery: '',
    libQuery: '',
    libGroup: 'all',
  };

  const MODULES = [
    { id: 'panel', name: 'Щитовая', short: 'Щитовая', icon: 'cabinet' },
    { id: 'library', name: 'Библиотека оборудования', short: 'Библиотека', icon: 'library' },
    { id: 'documentation', name: 'Документация', short: 'Документация', icon: 'documentation' },
    { id: 'uikit', name: 'UI-кит · дизайн-система', short: 'UI-кит', icon: 'uikit' },
    { id: 'points', name: 'Электроточки', short: 'Электроточки', icon: 'points', demo: true },
    { id: 'model3d', name: '3D-модель', short: '3D-модель', icon: 'model3d', demo: true },
    { id: 'routing', name: 'Трассировка', short: 'Трассировка', icon: 'routing', demo: true },
    { id: 'schematics', name: 'Электрические схемы', short: 'Схемы', icon: 'schematics', demo: true },
  ];

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function moduleName(id) { const m = MODULES.find(x => x.id === (id || state.module)); return m ? m.name : id; }

  function cabinet() { return Data.CABINETS[state.cabinetId] || Data.CABINETS.sha120; }
  function findDev(id) { return Views.findDevAnywhere(id); }
  function findCircuit(id) { return Data.CIRCUITS.find(c => c.id === id) || null; }

  function ctx() {
    return {
      module: state.module,
      sel: state.sel,
      cabinetId: state.cabinetId,
      zoom: state.zoom,
      activeCircuit: state.activeCircuit,
      layers: state.layers,
    };
  }

  function toast(msg, kind) {
    const box = document.getElementById('toasts');
    if (!box) return;
    const t = document.createElement('div');
    t.className = 'toast ' + (kind || '');
    t.innerHTML = Icons.get(kind === 'error' ? 'error' : 'check', 14) + '<span></span>';
    t.lastChild.textContent = msg;
    box.appendChild(t);
    setTimeout(() => t.remove(), 3400);
  }

  function applySelection(kind, id) {
    if (kind === 'dev') {
      const f = findDev(id);
      if (!f) return;
      state.cabinetId = f.cabinet.id;
      if (f.dev.circuit) state.activeCircuit = f.dev.circuit;
    } else if (kind === 'cabinet') {
      if (Data.CABINETS[id]) state.cabinetId = id;
    } else if (kind === 'rail') {
      for (const cab of Object.values(Data.CABINETS)) {
        if (cab.rails.some(r => r.id === id)) { state.cabinetId = cab.id; break; }
      }
    } else if (kind === 'circuit') {
      const c = findCircuit(id);
      if (!c) return;
      state.activeCircuit = id;
      if (Data.CABINETS[c.cabinet]) state.cabinetId = c.cabinet;
    }
    state.sel = { kind, id };
    state.ui.inspTab = 'props';
    reveal(kind, id);
  }

  function reveal(kind, id) {
    const ex = state.expanded;
    ex.root = true;
    if (kind === 'dev') {
      const f = findDev(id);
      if (f) { ex[f.cabinet.id] = true; ex[f.cabinet.id + ':' + f.rail.id] = true; }
    } else if (kind === 'cabinet') { ex[id] = true; }
    else if (kind === 'rail') {
      for (const cab of Object.values(Data.CABINETS)) {
        if (cab.rails.some(r => r.id === id)) { ex[cab.id] = true; ex[cab.id + ':' + id] = true; break; }
      }
    }
    else if (kind === 'circuit') {
      const c = findCircuit(id);
      const f = c && findDev(c.fromDev);
      if (f) { ex[f.cabinet.id] = true; ex[f.cabinet.id + ':' + f.rail.id] = true; }
    }
  }

  function select(kind, id) {
    applySelection(kind, id);
    api.rerender();
  }

  function navigateTo(kind, id, opts) {
    opts = opts || {};
    if (kind === 'building') return;
    applySelection(kind, id);
    if (kind === 'dev' || kind === 'cabinet' || kind === 'rail' || kind === 'circuit') state.module = 'panel';
    else if (kind === 'catalog') state.module = 'library';
    api.rerender();
  }

  function setCabinetInternal(cid) {
    const cab = Data.CABINETS[cid];
    if (!cab) return;
    state.cabinetId = cid;
    if (state.sel) {
      if (state.sel.kind === 'dev' && !Views.findDev(cid, state.sel.id)) state.sel = null;
      else if (state.sel.kind === 'cabinet' && state.sel.id !== cid) state.sel = null;
      else if (state.sel.kind === 'circuit') {
        const c = findCircuit(state.sel.id);
        if (!c || c.cabinet !== cid) state.sel = null;
      }
    }
    if (state.activeCircuit) {
      const c = findCircuit(state.activeCircuit);
      if (!c || c.cabinet !== cid) state.activeCircuit = null;
    }
  }

  // ---------- Дерево проекта ----------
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
    const q = (state.treeQuery || '').trim().toLowerCase();
    const match = (s) => !q || String(s).toLowerCase().includes(q);
    const parts = ['<div class="tree" role="tree" aria-label="Дерево проекта">'];
    parts.push(treeNode({ depth: 0, kind: 'project', id: 'project', key: 'root', icon: 'folder', name: Data.state.project.name, hasChildren: true, open: !!ex.root }));
    if (ex.root) {
      for (const cab of Object.values(Data.CABINETS)) {
        const cabOpen = !!ex[cab.id];
        const devCount = Views.cabinetDevCount(cab);
        const cabMatch = match(cab.name) || match(cab.kind) || cab.rails.some(r => match(r.name) || r.devices.some(d => match(d.ref) || match(d.name) || match(d.params)));
        if (q && !cabMatch) continue;
        parts.push(treeNode({ depth: 1, kind: 'cabinet', id: cab.id, key: cab.id, icon: 'cabinet', name: cab.name, meta: `${Views.cabinetUsed(cab)}/${Views.cabinetSlots(cab)}`, hasChildren: true, open: cabOpen || !!q, active: cab.id === state.cabinetId, title: cab.kind }));
        if (!(cabOpen || !!q)) continue;
        for (const rail of cab.rails) {
          const rKey = cab.id + ':' + rail.id;
          const rOpen = !!ex[rKey] || !!q;
          const railMatch = match(rail.name) || rail.devices.some(d => match(d.ref) || match(d.name) || match(d.params));
          if (q && !railMatch) continue;
          const used = rail.devices.reduce((a, d) => a + d.mw, 0);
          parts.push(treeNode({ depth: 2, kind: 'rail', id: rail.id, key: rKey, icon: 'duct', name: rail.name, meta: `${used}/${rail.slots}`, hasChildren: rail.devices.length > 0, open: rOpen }));
          if (!rOpen) continue;
          for (const d of rail.devices) {
            if (q && !(match(d.ref) || match(d.name) || match(d.params))) continue;
            const selD = sel && sel.kind === 'dev' && sel.id === d.id;
            const k = Data.KINDS[d.kind] || Data.KINDS.breaker;
            parts.push(treeNode({ depth: 3, kind: 'dev', id: d.id, key: d.id, icon: 'module', color: k.color, name: (d.ref ? d.ref + ' · ' : '') + d.name, title: d.name + ' — ' + d.params, selected: selD, meta: d.mw + 'м' }));
          }
        }
      }
      if (!parts.some((p, i) => i > 1 && p.includes('depth-1'))) {
        parts.push('<div class="pane-hint" style="padding:8px 4px">Ничего не найдено по фильтру.</div>');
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
    const cabs = Object.values(Data.CABINETS);
    const totalSlots = cabs.reduce((a, c) => a + Views.cabinetSlots(c), 0);
    const totalUsed = cabs.reduce((a, c) => a + Views.cabinetUsed(c), 0);
    return `<div class="inspector-section">
      <div class="insp-title">Проект «${esc(Data.state.project.name)}»</div>
      <div class="proj-stats">
        <div><b>${cabs.length}</b><span>шкафа</span></div><div><b>${totalUsed}</b><span>модулей занято</span></div>
        <div><b>${totalSlots}</b><span>ёмкость</span></div>
        <div><b>${Data.CIRCUITS.length}</b><span>линий</span></div><div><b>${Data.CATALOG.length}</b><span>каталог</span></div>
        <div><b>${Data.KINDS ? Object.keys(Data.KINDS).length : 0}</b><span>типов аппаратов</span></div>
      </div>
      <p class="insp-hint">Выберите аппарат, рейку, шкаф или линию в дереве либо на полотне — здесь появятся его свойства. Контекст выбора сохраняется при переключении модулей.</p>
      ${demoNote()}
    </div>`;
  }

  function inspectDev(f) {
    const d = f.dev;
    const k = Data.KINDS[d.kind] || Data.KINDS.breaker;
    const c = d.circuit ? findCircuit(d.circuit) : null;
    const circuits = Data.CIRCUITS.filter(x => x.cabinet === f.cabinet.id);
    return `<div class="inspector-section">
      <div class="insp-title">${Icons.get('module', 14)} ${esc(k.label)}</div>
      <div class="fields">
        ${field('Обозначение', badges(d.ref || d.id, 'accent'))}
        ${field('Название', inputHtml('name', d.name))}
        ${field('Параметры', inputHtml('params', d.params))}
        ${field('Тип', badges(k.short + ' · ' + d.mw + ' мод.'))}
        ${field('Полюсов', badges(String(d.pole || 1)))}
        ${field('Расположение', badges(f.cabinet.name + ' · ' + f.rail.name.replace(/^Рейка \d+ · /, '')))}
        ${field('Линия', `<select class="input" data-insp="circuit"><option value="">— не задана —</option>${circuits.map(x => `<option value="${x.id}" ${d.circuit === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>`)}
        ${field('Комментарий', `<textarea class="input" rows="2" data-insp="comment" placeholder="Демо-комментарий">${esc(d.comment || '')}</textarea>`)}
      </div>
      <div class="insp-block"><div class="h-label">Визуализация</div><div style="display:flex;justify-content:center;padding:6px;background:var(--surface-2);border:1px solid var(--line);border-radius:var(--r-ctl)">${Views.deviceIllustration(d.kind, 96)}</div></div>
      ${c ? `<div class="insp-block"><div class="h-label">Связь с линией</div>${linkBtn('circuit', c.id, c.name, 'routing')}<div class="insp-sub">Кабель: ${esc(c.cable === '—' ? 'не задан' : c.cable)} · длина ${c.len != null ? c.len + ' м' : '—'} · нагрузка ${c.load.toFixed(1)} кВт (демо)</div></div>` : '<div class="insp-sub" style="margin-top:8px">Линия не назначена.</div>'}
      <div class="insp-actions">
        <button class="btn" data-goto="cabinet" data-id="${f.cabinet.id}">${Icons.get('cabinet', 13)} Шкаф</button>
        <button class="btn" data-doc-action="spec">${Icons.get('documentation', 13)} В спецификацию</button>
      </div>
      ${demoNote()}
    </div>`;
  }

  function inspectCabinet(cab) {
    const circuits = Data.CIRCUITS.filter(c => c.cabinet === cab.id);
    const used = Views.cabinetUsed(cab), slots = Views.cabinetSlots(cab);
    return `<div class="inspector-section">
      <div class="insp-title">${Icons.get('cabinet', 14)} Шкаф</div>
      <div class="fields">
        ${field('Название', badges(cab.name, 'accent'))}
        ${field('Назначение', badges(cab.kind))}
        ${field('Ёмкость', badges(slots + ' DIN-модулей'))}
        ${field('Занято', badges(used + ' мод. · ' + Math.round(used / slots * 100) + '%'))}
        ${field('Реек / аппаратов', badges(cab.rails.length + ' / ' + Views.cabinetDevCount(cab)))}
        ${field('Линий', badges(String(circuits.length)))}
      </div>
      <div class="insp-block"><div class="h-label">Линии шкафа</div>${circuits.length ? circuits.map(c => `<button class="link-btn" data-sel="circuit" data-id="${c.id}">${Icons.get('routing', 13)}<span>${esc(c.name)}</span><em>${esc(c.phase || '')}</em></button>`).join('') : '<div class="insp-sub">Линии не заданы (демо).</div>'}</div>
      <div class="insp-actions"><button class="btn primary" data-goto="cabinet" data-id="${cab.id}">${Icons.get('cabinet', 13)} Открыть Щитовую</button><button class="btn" data-doc-action="spec">${Icons.get('documentation', 13)} Спецификация</button></div>
      ${demoNote('Демонстрационный шкаф; состав и параметры условные.')}
    </div>`;
  }

  function inspectRail(cab, rail) {
    const used = rail.devices.reduce((a, d) => a + d.mw, 0);
    return `<div class="inspector-section">
      <div class="insp-title">${Icons.get('duct', 14)} Рейка</div>
      <div class="fields">
        ${field('Название', badges(rail.name, 'accent'))}
        ${field('Шкаф', badges(cab.name))}
        ${field('Ёмкость', badges(rail.slots + ' мод. · ' + Math.round(rail.slots * 17.5) + ' мм'))}
        ${field('Занято', badges(used + ' мод.'))}
        ${field('Аппаратов', badges(String(rail.devices.length)))}
        ${field('Проводка', badges(rail.wiring === 'comb' ? 'гребёнка' : rail.wiring === 'bus' ? 'шина фаз' : 'точечная (демо)'))}
      </div>
      <div class="insp-block"><div class="h-label">Аппараты (${rail.devices.length})</div>
        ${rail.devices.map(d => `<button class="link-btn" data-sel="dev" data-id="${d.id}">${Icons.get('module', 13)}<span>${esc((d.ref || d.id) + ' · ' + d.name)}</span><em>${d.mw}м</em></button>`).join('')}
      </div>
      ${demoNote('Рейка DIN 35 мм, условное исполнение (демо).')}
    </div>`;
  }

  function inspectCircuit(c) {
    const cab = Data.CABINETS[c.cabinet];
    const f = c.fromDev ? findDev(c.fromDev) : null;
    const dev = f ? f.dev : null;
    return `<div class="inspector-section">
      <div class="insp-title">${Icons.get('routing', 14)} Линия группы</div>
      <div class="fields">
        ${field('Название', inputHtml('name', c.name))}
        ${field('Шкаф', badges(cab ? cab.name : '—'))}
        ${field('Аппарат', dev ? `<button class="link-btn compact" data-sel="dev" data-id="${dev.id}">${Icons.get('module', 13)}<span>${esc((dev.ref || dev.id) + ' · ' + dev.name)}</span></button>` : badges('—'))}
        ${field('Кабель (демо)', inputHtml('cable', c.cable === '—' ? '' : c.cable, 'не задано'))}
        ${field('Длина, м (демо)', `<input class="input" type="number" min="0" step="1" data-insp="len" value="${c.len != null ? c.len : ''}">`)}
        ${field('Фаза / нагрузка', badges((c.phase || '—') + ' · ' + c.load.toFixed(1) + ' кВт'))}
      </div>
      <div class="insp-actions"><button class="btn primary" data-goto="cabinet" data-id="${c.cabinet}">${Icons.get('cabinet', 13)} Шкаф</button></div>
      ${demoNote('Параметры линии условные (демо).')}
    </div>`;
  }

  function inspectCatalog(c) {
    const k = Data.KINDS[c.kind] || Data.KINDS.breaker;
    const specRows = Object.entries(c.specs || {}).map(([key, val]) => field(key, badges(val))).join('');
    return `<div class="inspector-section">
      <div class="insp-title">${Icons.get('library', 14)} Позиция каталога</div>
      <div style="display:flex;justify-content:center;padding:8px;background:var(--surface-2);border:1px solid var(--line);border-radius:var(--r-ctl);margin-bottom:10px">${Views.deviceIllustration(c.kind, 108)}</div>
      <div class="fields">
        ${field('Название', badges(c.name))}
        ${field('Тип', badges(k.label))}
        ${field('Параметры', badges(c.params))}
        ${specRows}
      </div>
      <p class="insp-hint">Демонстрационная позиция каталога. Добавление в проект и подбор по характеристикам не реализованы.</p>
      ${demoNote('Каталог условный: без артикулов, производителей и подтверждённых SKU.')}
    </div>`;
  }

  function renderRelations() {
    const sel = state.sel;
    if (!sel) {
      return `<div class="inspector-section"><div class="insp-title">${Icons.get('link', 14)} Связи проекта</div>
        <p class="insp-hint">Выберите аппарат, шкаф или линию — здесь появятся связи: шкаф, рейка, линия и переходы между модулями.</p>
        <div class="insp-block"><div class="h-label">Линии проекта</div>${Data.CIRCUITS.map(c => `<button class="link-btn" data-goto="circuit" data-id="${c.id}">${Icons.get('routing', 13)}<span>${esc(c.name)}</span><em>${esc(c.phase || '')}</em></button>`).join('')}</div>${demoNote()}</div>`;
    }
    if (sel.kind === 'dev') {
      const f = findDev(sel.id);
      if (!f) return '';
      const c = f.dev.circuit ? findCircuit(f.dev.circuit) : null;
      return `<div class="inspector-section"><div class="insp-title">${Icons.get('link', 14)} Связи аппарата</div>
        <div class="rel-node"><b>${esc((f.dev.ref || f.dev.id) + ' · ' + f.dev.name)}</b><span>${esc(f.cabinet.name)} · ${esc(f.rail.name)}</span></div>
        <div class="h-label">Рейка</div>${linkBtn('rail', f.rail.id, f.rail.name, 'duct')}
        ${c ? `<div class="rel-arrow">${Icons.get('link', 14)} Линия</div><button class="rel-card" data-goto="circuit" data-id="${c.id}"><b>${esc(c.name)}</b><span>${esc(c.cable)} · ${c.phase || ''} · ${c.load.toFixed(1)} кВт</span></button>` : '<p class="insp-hint">Линия не назначена (демо).</p>'}
        <div class="insp-actions"><button class="btn" data-goto="cabinet" data-id="${f.cabinet.id}">${Icons.get('cabinet', 13)} Шкаф</button></div></div>`;
    }
    if (sel.kind === 'cabinet') {
      const cab = Data.CABINETS[sel.id];
      if (!cab) return '';
      return `<div class="inspector-section"><div class="insp-title">${Icons.get('link', 14)} Связи шкафа</div>
        <div class="rel-node"><b>${esc(cab.name)}</b><span>${esc(cab.kind)}</span></div>
        <div class="h-label">Рейки (${cab.rails.length})</div>
        ${cab.rails.map(r => `<button class="link-btn" data-goto="rail" data-id="${r.id}" data-cab="${cab.id}">${Icons.get('duct', 13)}<span>${esc(r.name)}</span><em>${r.devices.length}</em></button>`).join('')}
        <div class="h-label">Линии (${Data.CIRCUITS.filter(c => c.cabinet === cab.id).length})</div>
        ${Data.CIRCUITS.filter(c => c.cabinet === cab.id).map(c => `<button class="link-btn" data-goto="circuit" data-id="${c.id}">${Icons.get('routing', 13)}<span>${esc(c.name)}</span><em>${esc(c.phase || '')}</em></button>`).join('')}
      </div>`;
    }
    if (sel.kind === 'rail') {
      for (const cab of Object.values(Data.CABINETS)) {
        const rail = cab.rails.find(r => r.id === sel.id);
        if (rail) {
          return `<div class="inspector-section"><div class="insp-title">${Icons.get('link', 14)} Связи рейки</div>
            <div class="rel-node"><b>${esc(rail.name)}</b><span>${esc(cab.name)}</span></div>
            <div class="insp-actions"><button class="btn" data-goto="cabinet" data-id="${cab.id}">${Icons.get('cabinet', 13)} Шкаф</button></div></div>`;
        }
      }
    }
    if (sel.kind === 'circuit') {
      const c = findCircuit(sel.id);
      if (!c) return '';
      const f = c.fromDev ? findDev(c.fromDev) : null;
      return `<div class="inspector-section"><div class="insp-title">${Icons.get('link', 14)} Связи линии</div>
        <div class="rel-node"><b>${esc(c.name)}</b><span>${esc((Data.CABINETS[c.cabinet] || {}).name || '')} · ${esc(c.cable || 'кабель не задан')}</span></div>
        ${f ? `<div class="h-label">Источник</div><button class="rel-card" data-goto="dev" data-id="${f.dev.id}"><b>${esc((f.dev.ref || f.dev.id) + ' · ' + f.dev.name)}</b><span>${esc(f.rail.name)}</span></button>` : ''}
        <div class="insp-actions"><button class="btn" data-goto="cabinet" data-id="${c.cabinet}">${Icons.get('cabinet', 13)} Шкаф</button></div></div>`;
    }
    if (sel.kind === 'catalog') {
      const c = Data.CATALOG.find(x => x.id === sel.id);
      if (c) return inspectCatalog(c);
    }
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
    if (sel.kind === 'dev') { const f = findDev(sel.id); return f ? inspectDev(f) : propsEmpty(); }
    if (sel.kind === 'cabinet') { const cab = Data.CABINETS[sel.id]; return cab ? inspectCabinet(cab) : propsEmpty(); }
    if (sel.kind === 'circuit') { const c = findCircuit(sel.id); return c ? inspectCircuit(c) : propsEmpty(); }
    if (sel.kind === 'catalog') { const c = Data.CATALOG.find(x => x.id === sel.id); return c ? inspectCatalog(c) : propsEmpty(); }
    if (sel.kind === 'rail') {
      for (const cab of Object.values(Data.CABINETS)) {
        const rail = cab.rails.find(r => r.id === sel.id);
        if (rail) return inspectRail(cab, rail);
      }
    }
    return propsEmpty();
  }

  function selLabel() {
    const sel = state.sel;
    if (!sel) return 'Ничего не выбрано';
    if (sel.kind === 'dev') { const f = findDev(sel.id); return f ? (f.dev.name + ' · ' + f.cabinet.name) : sel.id; }
    if (sel.kind === 'cabinet') { const c = Data.CABINETS[sel.id]; return c ? 'Шкаф ' + c.name : sel.id; }
    if (sel.kind === 'circuit') { const c = findCircuit(sel.id); return c ? c.name : sel.id; }
    if (sel.kind === 'catalog') { const c = Data.CATALOG.find(x => x.id === sel.id); return c ? c.name : sel.id; }
    if (sel.kind === 'rail') return 'Рейка ' + sel.id;
    return sel.id;
  }

  // ---------- Поиск ----------
  function searchItems(q) {
    const s = (q || '').trim().toLowerCase();
    if (!s) return [];
    const out = [];
    for (const cab of Object.values(Data.CABINETS)) {
      if ((cab.name + ' ' + cab.kind).toLowerCase().includes(s)) out.push({ kind: 'Шкаф', label: cab.name + ' · ' + cab.kind, go: () => navigateTo('cabinet', cab.id) });
      for (const r of cab.rails) {
        if (r.name.toLowerCase().includes(s)) out.push({ kind: 'Рейка', label: cab.name + ' · ' + r.name, go: () => { state.cabinetId = cab.id; api.rerender(); } });
        for (const d of r.devices) {
          if ((d.name + ' ' + d.params + ' ' + (d.ref || '')).toLowerCase().includes(s)) {
            out.push({ kind: 'Аппарат', label: (d.ref ? d.ref + ' · ' : '') + d.name + ' · ' + cab.name, go: () => navigateTo('dev', d.id) });
          }
        }
      }
    }
    for (const c of Data.CIRCUITS) {
      if ((c.name + ' ' + c.cable + ' ' + (c.phase || '')).toLowerCase().includes(s)) {
        out.push({ kind: 'Линия', label: c.name + ' · ' + c.cable, go: () => navigateTo('circuit', c.id) });
      }
    }
    for (const c of Data.CATALOG) {
      if ((c.name + ' ' + c.params + ' ' + (Data.KINDS[c.kind] || {}).label).toLowerCase().includes(s)) {
        out.push({ kind: 'Каталог', label: c.name + ' · ' + c.params, go: () => navigateTo('catalog', c.id) });
      }
    }
    return out.slice(0, 16);
  }

  const api = {
    state, MODULES, esc, moduleName, ctx, toast,
    cabinet, findDev, findCircuit,
    applySelection, select, navigateTo, setCabinetInternal,
    renderTree, renderInspector, selLabel, searchItems,
  };
  return api;
})();
