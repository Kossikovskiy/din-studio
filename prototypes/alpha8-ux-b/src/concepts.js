/* ALPHA8-UX-B · Три концепции интерфейса «Точно».
   A — Инженерная (высокая плотность, постоянные панели).
   B — Рабочее полотно (минимум хрома, контекстные инструменты).
   C — Адаптивная (навигационный рельс, сворачиваемые панели).
   Концепции действительно различаются организацией взаимодействия:
   A — доки с ресайзом и лента инструментов; B — оверлей-ящики и плавающая
   панель инструментов у выделения; C — рельс модулей, авто-сворачивание на
   узких экранах, инспектор dock/float. */

const Concepts = (() => {
  'use strict';

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function selLabel() {
    const sel = App.state.sel;
    if (!sel) return 'Ничего не выбрано';
    if (sel.kind === 'dev') { const f = findDev(sel.id); return f ? `${f.dev.name} · ${f.panel.name}` : sel.id; }
    if (sel.kind === 'point') { const p = Data.POINTS.find(x => x.id === sel.id); return p ? p.name : sel.id; }
    if (sel.kind === 'panel') { const p = Data.PANELS[sel.id]; return p ? `Щит ${p.name}` : sel.id; }
    if (sel.kind === 'floor3d') return `3D: ${sel.id}`;
    return sel.id;
  }
  function findDev(id) {
    for (const pid of Object.keys(Data.PANELS)) {
      const p = Data.PANELS[pid];
      for (const r of p.rails) for (const d of r.devices) if (d.id === id) return { dev: d, panel: p };
    }
    return null;
  }

  function buildingSelect() {
    return `<select class="input" data-building-select style="width:150px" aria-label="Здание">
      ${Data.BUILDINGS.map(b => `<option value="${b.id}" ${b.id === App.state.buildingId ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}
    </select>`;
  }
  function panelSelect() {
    const b = Data.BUILDINGS.find(x => x.id === App.state.buildingId);
    return `<select class="input" data-panel-select style="width:120px" aria-label="Щит">
      ${b.panels.map(pid => `<option value="${pid}" ${pid === App.state.panelId ? 'selected' : ''}>${esc(Data.PANELS[pid].name)}</option>`).join('')}
    </select>`;
  }
  function searchBox(w) {
    return `<div class="search-wrap" style="width:${w || 220}px">
      <input class="input" data-search-input placeholder="Поиск: аппараты, точки, каталог…" aria-label="Поиск">
    </div>`;
  }
  function statusExtra() {
    const st = App.state;
    return st.dirty ? ' · есть изменения (в памяти)' : '';
  }

  // ================= Концепция A · Инженерная =================
  const A = {
    layout() {
      const st = App.state, ui = st.ui;
      const leftTab = ui.aLeftTab || 'tree';
      const rightTab = ui.aRightTab || 'props';
      let leftBody;
      if (leftTab === 'tree') leftBody = App.renderTree();
      else leftBody = Views.render('library', App.ctx());
      let rightBody = App.renderInspector();
      if (rightTab === 'wires') rightBody = wiresTab();
      if (rightTab === 'groups') rightBody = groupsTab();
      const navRail = App.MODULES.map(m =>
        `<button class="tb-btn ca-nav-btn ${st.module === m.id ? 'active' : ''}" data-module="${m.id}" title="${esc(m.name)}" aria-label="${esc(m.name)}">
          <span class="ic">${m.icon}</span></button>`).join('');
      return `<div class="ca">
        <div class="ca-top">
          <span class="brand">То<strong>чно</strong></span>
          ${buildingSelect()}
          ${panelSelect()}
          ${searchBox(240)}
          <span class="grow"></span>
          <button class="btn" data-toggle="palette" title="Палитра команд (Ctrl+K)">⌘ Команды <kbd>Ctrl+K</kbd></button>
          <button class="btn icon" data-demo="Уведомления" title="Уведомления (демо)">🔔</button>
        </div>
        <div class="ca-tools toolbar">
          <span class="tb-group">
            <button class="tb-btn active" title="Выделение (реально: выбор элементов)">▢ Выделение</button>
            <button class="tb-btn" data-demo="Перемещение полотна" title="Демо">✥ Панорама</button>
            <button class="tb-btn" data-demo="Измерение" title="Демо">↔ Измерить</button>
          </span>
          <span class="tb-group">
            <button class="tb-btn" data-zoom="out" title="Уменьшить масштаб">−</button>
            <button class="tb-btn" data-zoom="reset" title="Масштаб 100%">${Math.round(st.zoom * 100)}%</button>
            <button class="tb-btn" data-zoom="in" title="Увеличить масштаб">+</button>
          </span>
          <span class="tb-group">
            <button class="tb-btn" data-demo="Провод" title="Демо">⌇ Провод</button>
            <button class="tb-btn" data-demo="Текст" title="Демо">T Текст</button>
            <button class="tb-btn" data-demo="Спецификация" title="Демо">≣ Специф.</button>
          </span>
          <span class="tb-group">
            <button class="tb-btn" data-toggle="a-left" title="Свернуть/развернуть левую панель">${ui.aLeftCollapsed ? '▶ Дерево' : '◀ Дерево'}</button>
            <button class="tb-btn" data-toggle="a-right" title="Свернуть/развернуть инспектор">${ui.aRightCollapsed ? 'Инспектор ▶' : 'Инспектор ◀'}</button>
            <button class="tb-btn" data-toggle="density" title="Плотность интерфейса">Плотность</button>
          </span>
        </div>
        <div class="ca-body">
          <nav class="ca-nav" aria-label="Модули">${navRail}</nav>
          ${ui.aLeftCollapsed ? '' : `
          <div class="ca-panel ca-left" style="width:${ui.caLeftW}px;flex:0 0 ${ui.caLeftW}px">
            <div class="tabs">
              <button data-toggle="a-tab-tree" aria-pressed="${leftTab === 'tree'}">Проект</button>
              <button data-toggle="a-tab-catalog" aria-pressed="${leftTab === 'catalog'}">Каталог</button>
            </div>
            <div class="p-head"><span>${leftTab === 'tree' ? 'Дерево проекта' : 'Каталог (демо)'}</span><span class="spacer"></span>
              <button data-toggle="a-left" title="Свернуть">◀</button></div>
            <div class="p-body">${leftBody}</div>
          </div>
          <div class="ca-splitter" data-splitter="left" title="Потяните для изменения ширины"></div>`}
          <div class="canvas-wrap" data-canvas-host style="position:relative"></div>
          ${ui.aRightCollapsed ? '' : `
          <div class="ca-splitter" data-splitter="right" title="Потяните для изменения ширины"></div>
          <div class="ca-panel ca-right" style="width:${ui.caRightW}px;flex:0 0 ${ui.caRightW}px">
            <div class="tabs">
              <button data-toggle="a-tab-props" aria-pressed="${rightTab === 'props'}">Свойства</button>
              <button data-toggle="a-tab-wires" aria-pressed="${rightTab === 'wires'}">Провода</button>
              <button data-toggle="a-tab-groups" aria-pressed="${rightTab === 'groups'}">Группы</button>
            </div>
            <div class="p-head"><span>Инспектор</span><span class="spacer"></span>
              <button data-toggle="a-right" title="Свернуть">▶</button></div>
            <div class="p-body">${rightBody}</div>
          </div>`}
        </div>
        <div class="statusbar ca-status">
          <span class="st" title="Выбор">Выбор: ${esc(selLabel())}</span>
          <span class="st">Модуль: ${esc(moduleName())}</span>
          <span class="st grow"><span class="dot demo"></span>Демонстрационные данные${esc(statusExtra())} · сохранение не реализовано</span>
          <span class="st mono">${Math.round(st.zoom * 100)}%</span>
          <span class="st"><kbd>Ctrl+K</kbd> команды · ПКМ контекстное меню</span>
        </div>
      </div>`;
    },
    bind() { /* всё через делегированные обработчики App */ },
  };

  function moduleName() {
    const m = App.MODULES.find(x => x.id === App.state.module);
    return m ? m.name : App.state.module;
  }

  function wiresTab() {
    const st = App.state;
    let html = '<div class="inspector" style="padding:10px"><div class="h-label">Проводные соединения (демо)</div>';
    if (st.sel && st.sel.kind === 'dev') {
      const f = findDev(st.sel.id);
      const circuits = f ? Data.CIRCUITS.filter(c => c.id === f.dev.circuit) : [];
      if (circuits.length) {
        html += `<p><b>${esc(circuits[0].name)}</b></p><ul class="wire-list">`;
        for (const pid of circuits[0].points) {
          const pt = Data.POINTS.find(x => x.id === pid);
          html += `<li><span class="wk">L/N/PE</span> ${esc(f.panel.name)} → ${esc(pt ? pt.name : pid)} <span class="wk">3×2,5 (демо)</span></li>`;
        }
        html += '</ul>';
      } else html += '<p>Для выбранного аппарата группа не задана.</p>';
    } else {
      html += '<p>Выберите аппарат в Щитовой, чтобы увидеть соединения группы.</p>';
    }
    html += '<div class="demo-note">Трассировка соединений — имитация; реальный проводной редактор не реализован.</div></div>';
    return html;
  }

  function groupsTab() {
    const st = App.state;
    const circuits = Data.CIRCUITS.filter(c => c.panelId === st.panelId);
    return `<div class="inspector" style="padding:10px"><div class="h-label">Группы щита ${esc(Data.PANELS[st.panelId].name)}</div>
      <ul class="wire-list">${circuits.map(c => {
        const from = c.fromDev;
        return `<li><button class="btn" style="border:0;padding:0;text-align:left" data-sel="dev" data-id="${from}">${esc(c.name)}</button>
          <span class="wk" style="margin-left:auto">${c.points.length} точек</span></li>`;
      }).join('')}</ul>
      <div class="demo-note">Клик по группе выбирает аппарат-источник (реально в прототипе).</div></div>`;
  }

  // ================= Концепция B · Рабочее полотно =================
  const B = {
    layout() {
      const st = App.state, ui = st.ui;
      const focusCls = ui.bFocus ? ' data-focus="1"' : '';
      let floatbar = '';
      if (st.module === 'points') {
        const b = Data.BUILDINGS.find(x => x.id === st.buildingId);
        floatbar = b.floors.map(fid => {
          const fl = Data.FLOORS[fid];
          return `<button class="tb-btn ${fid === st.floorId ? 'active' : ''}" data-floor="${fid}">${esc(fl.name)}</button>`;
        }).join('');
      }
      if (st.sel) {
        floatbar += `<button class="tb-btn" data-toggle="b-insp">Свойства…</button>
          <button class="tb-btn" data-demo="Контекстное действие">Действие…</button>`;
      } else {
        floatbar += '<span class="fb-title">Выберите элемент — здесь появятся контекстные инструменты</span>';
      }
      return `<div class="cb"${focusCls}>
        <div class="canvas-wrap" data-canvas-host></div>
        ${ui.bFocus ? '' : `
        <div class="cb-topbar">
          <span class="brand">Точно</span>
          <select class="input" data-module-select style="width:150px" aria-label="Модуль">
            ${App.MODULES.map(m => `<option value="${m.id}" ${m.id === st.module ? 'selected' : ''}>${esc(m.icon + ' ' + m.name)}</option>`).join('')}
          </select>
          <span class="crumb">${esc(currentBuildingName())} / <b>${esc(currentTargetName())}</b></span>
          <button class="btn icon" data-toggle="b-tree" title="Дерево проекта">☰ Дерево</button>
          <button class="btn icon" data-toggle="b-insp" title="Инспектор">◧ Инспектор</button>
          <button class="btn icon" data-toggle="palette" title="Палитра (Ctrl+K)">⌘</button>
          <button class="btn icon" data-toggle="b-focus" title="Режим фокуса: скрыть панели">⤢ Фокус</button>
        </div>`}
        <div class="cb-drawer left ${ui.bTreeOpen ? 'open' : ''}">
          <div class="p-head"><span class="title">Дерево проекта</span><span class="spacer"></span>
            ${buildingSelect()}
            <button data-toggle="b-tree" title="Закрыть">✕</button></div>
          <div class="p-body">${App.renderTree()}</div>
        </div>
        <div class="cb-drawer right ${ui.bInspOpen ? 'open' : ''}">
          <div class="p-head"><span class="title">Инспектор</span><span class="spacer"></span>
            <button data-toggle="b-insp" title="Закрыть">✕</button></div>
          <div class="p-body">${App.renderInspector()}</div>
        </div>
        ${ui.bFocus ? '<button class="cb-collapsed-hint btn" data-toggle="b-focus" title="Выйти из режима фокуса">⤢ Выйти из фокуса</button>' : ''}
        <div class="cb-floatbar"><span class="fb-title">${esc(moduleName())}</span>${floatbar}</div>
        <div class="cb-chip">${Math.round(st.zoom * 100)}% · ${esc(selLabel())}${st.dirty ? ' · изм. (память)' : ''}</div>
      </div>`;
    },
    bind() {},
  };

  function currentBuildingName() {
    const b = Data.BUILDINGS.find(x => x.id === App.state.buildingId);
    return b ? b.name : '';
  }
  function currentTargetName() {
    if (App.state.module === 'points') {
      const fl = Data.FLOORS[App.state.floorId];
      return fl ? fl.name : '';
    }
    const p = Data.PANELS[App.state.panelId];
    return p ? p.name : '';
  }

  // ================= Концепция C · Адаптивная =================
  const C = {
    layout() {
      const st = App.state, ui = st.ui;
      const treeCollapsed = ui.ccTreeCollapsed || ui.ccTreeAuto;
      const treeCls = ['cc-tree', treeCollapsed ? 'collapsed' : ''].join(' ');
      const treeStyle = treeCollapsed ? '' : ` style="width:${ui.ccTreeW || 230}px;flex:0 0 ${ui.ccTreeW || 230}px"`;
      const inspectorHtml = `<div class="p-head"><span>Инспектор</span><span class="spacer"></span>
        <button data-toggle="cc-insp-float" title="${ui.ccInspFloating ? 'Закрепить' : 'Сделать плавающим'}">${ui.ccInspFloating ? '⊞ Закрепить' : '⧉ Плавающий'}</button>
        <button data-toggle="deselect" title="Снять выделение">✕</button></div>
        <div class="p-body">${App.renderInspector()}</div>`;
      const navItems = App.MODULES.map(m =>
        `<button class="nav-item" data-module="${m.id}" aria-current="${st.module === m.id}">
          <span class="ic">${m.icon}</span><span class="lbl">${esc(m.name)}</span></button>`).join('');
      return `<div class="cc">
        <nav class="cc-rail ${ui.ccRailExpanded ? 'expanded' : ''}" aria-label="Модули">
          <div class="brand"><span class="mark">Т</span><span class="lbl">Точно</span></div>
          ${navItems}
          <span class="spacer"></span>
          <button class="rail-toggle" data-toggle="cc-rail" title="Развернуть/свернуть навигацию">${ui.ccRailExpanded ? '❮❮ свернуть' : '❯❯'}</button>
        </nav>
        <aside class="${treeCls}"${treeStyle}>
          <div class="p-head"><span>Проект</span><span class="spacer"></span>
            <button data-toggle="cc-tree" title="Свернуть дерево">✕</button></div>
          <div style="padding:6px 8px;border-bottom:1px solid var(--divider)">${buildingSelect()}</div>
          <div class="p-body">${App.renderTree()}</div>
        </aside>
        ${ui.ccTreeCollapsed || ui.ccTreeAuto ? '' : '<div class="ca-splitter" data-splitter="cc-left" title="Потяните для изменения ширины"></div>'}
        <div class="cc-center">
          <div class="cc-main">
            <div class="canvas-wrap" data-canvas-host></div>
            ${ui.ccInspFloating ? '' : `<div class="cc-inspector">${inspectorHtml}</div>`}
          </div>
          <div class="statusbar cc-status">
            <span class="st">Выбор: ${esc(selLabel())}</span>
            <span class="st grow"><span class="dot demo"></span>Демо-данные${esc(statusExtra())}</span>
            <span class="st mono">${Math.round(st.zoom * 100)}%</span>
          </div>
        </div>
        ${ui.ccInspFloating ? `<div class="cc-inspector floating">${inspectorHtml}</div>` : ''}
      </div>`;
    },
    bind() {},
  };

  return { A, B, C };
})();

// Индекс концепций по букве
const ConceptIndex = { A: Concepts.A, B: Concepts.B, C: Concepts.C };

// Запуск прототипа (скрипты подключены в конце body, DOM готов)
App.init();