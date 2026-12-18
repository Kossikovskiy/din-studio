/* ALPHA8-UX-C · Модули «Электрические схемы», «Документация», «Библиотека» и панель инструментов. */

Object.assign(Views, (() => {
  'use strict';

  const esc = Views.esc;
  const svg = Views.svg;
  const findPoint = Views.findPoint;
  const findCircuit = Views.findCircuit;
  const circuitColor = Views.circuitColor;

  function findDev(id) {
    for (const pid of Object.keys(Data.PANELS)) {
      const p = Data.PANELS[pid];
      for (const r of p.rails) for (const d of r.devices) if (d.id === id) return { dev: d, rail: r, panel: p };
    }
    return null;
  }

  // ---------- Электрические схемы (условная однолинейная) ----------
  function schematics(ctx) {
    const panel = Data.PANELS[ctx.panelId] || Data.PANELS.p1;
    const W = 860, H = 470;
    const activeId = ctx.sel && ctx.sel.kind === 'circuit' ? ctx.sel.id : ctx.activeCircuit;
    const parts = [];
    const allDevs = [];
    for (const r of panel.rails) for (const d of r.devices) allDevs.push(d);
    const main = allDevs.find(d => d.kind === 'breaker');
    const rcd = allDevs.find(d => d.kind === 'rcd' || d.kind === 'rcbo');
    const groupDevs = allDevs.filter(d => d.kind === 'breaker' && d !== main);
    parts.push(`<rect class="board-frame" x="8" y="8" width="${W - 16}" height="${H - 16}" rx="3"/>`);
    parts.push(`<text class="board-plate lbl" x="28" y="28">${esc(panel.name)} · ${esc(panel.kind)} · однолинейная схема (демо)</text>`);
    // Вводные шины
    const wireAnchors = { L: 72, N: 90, PE: 108 };
    for (const key of ['L', 'N', 'PE']) {
      const y = wireAnchors[key];
      const col = Views.PHASE_COLORS[key === 'PE' ? 'PE' : key];
      parts.push(`<line class="sch-bus" x1="72" y1="${y}" x2="800" y2="${y}" stroke="${col}"/>`);
      parts.push(`<text class="sch-label lbl" x="38" y="${y + 3}" fill="${col}" font-weight="600">${key === 'L' ? 'L1' : key}</text>`);
    }
    // Вводной аппарат
    if (main) {
      const sel = ctx.sel && ctx.sel.kind === 'dev' && ctx.sel.id === main.id;
      parts.push(`<g class="sch-dev ${sel ? 'sel' : ''}" data-sel="dev" data-id="${main.id}" style="cursor:pointer">
        <title>${esc(main.name)} · ${esc(main.params)} (демо)</title>
        ${sel ? `<rect class="dev-sel-halo" x="150" y="55" width="66" height="74" rx="3"/>` : ''}
        <rect class="sch-body" x="158" y="62" width="50" height="60" rx="2"/>
        <line class="sch-line" x1="183" y1="72" x2="183" y2="84"/><line class="sch-line" x1="183" y1="84" x2="191" y2="104"/><line class="sch-line" x1="183" y1="104" x2="183" y2="114"/>
        <text class="sch-ref lbl" x="183" y="132" text-anchor="middle">${esc(main.ref || 'QF')}</text>
      </g>`);
    }
    // УЗО / диф
    if (rcd) {
      const sel = ctx.sel && ctx.sel.kind === 'dev' && ctx.sel.id === rcd.id;
      parts.push(`<g class="sch-dev ${sel ? 'sel' : ''}" data-sel="dev" data-id="${rcd.id}" style="cursor:pointer">
        <title>${esc(rcd.name)} · ${esc(rcd.params)} (демо)</title>
        ${sel ? `<rect class="dev-sel-halo" x="244" y="55" width="66" height="74" rx="3"/>` : ''}
        <rect class="sch-body" x="252" y="62" width="50" height="60" rx="2"/>
        <text class="sch-body-txt lbl" x="277" y="86" text-anchor="middle">УЗО</text>
        <text class="sch-body-sub lbl" x="277" y="100" text-anchor="middle">30 мА</text>
        <text class="sch-ref lbl" x="277" y="132" text-anchor="middle">${esc(rcd.ref || 'QFD')}</text>
      </g>`);
    }
    // Групповые линии
    const branches = groupDevs.map(d => ({ dev: d, circuit: d.circuit ? findCircuit(d.circuit) : null }));
    const startX = 350, span = 420, step = branches.length ? span / Math.max(1, branches.length) : span;
    branches.forEach((br, i) => {
      const x = startX + step * i + step / 2;
      const { dev, circuit } = br;
      const col = circuit ? circuitColor(circuit.id) : 'var(--control)';
      const active = circuit && circuit.id === activeId;
      const sel = ctx.sel && ctx.sel.kind === 'dev' && ctx.sel.id === dev.id;
      parts.push(`<g class="sch-branch ${active ? 'active' : ''} ${sel ? 'sel' : ''}">
        <path class="sch-wire" d="M${x} ${wireAnchors.N} V196" stroke="${col}" stroke-width="${active ? 2.2 : 1.3}"/>
      </g>`);
      parts.push(`<g class="sch-dev ${sel ? 'sel' : ''}" data-sel="dev" data-id="${dev.id}" style="cursor:pointer">
        <title>${esc(dev.name)} · ${esc(dev.params)} (демо)</title>
        ${sel ? `<rect class="dev-sel-halo" x="${x - 24}" y="158" width="48" height="72" rx="3"/>` : ''}
        <rect class="sch-body" x="${x - 19}" y="164" width="38" height="48" rx="2"/>
        <line class="sch-line" x1="${x}" y1="172" x2="${x}" y2="180"/><line class="sch-line" x1="${x}" y1="180" x2="${x + 7}" y2="198"/><line class="sch-line" x1="${x}" y1="198" x2="${x}" y2="206"/>
        <text class="sch-ref lbl" x="${x}" y="224" text-anchor="middle">${esc(dev.ref || 'QF')}</text>
        <text class="sch-sub lbl" x="${x}" y="236" text-anchor="middle">${esc(shorten(dev.params.split(' · ')[1] || dev.params, 11))}</text>
      </g>`);
      parts.push(`<path class="sch-wire" d="M${x} 214 V284" stroke="${col}" stroke-width="${active ? 2.2 : 1.3}"/>`);
      if (circuit) {
        const cs = ctx.sel && ctx.sel.kind === 'circuit' && ctx.sel.id === circuit.id;
        parts.push(`<g class="sch-load ${active || cs ? 'active' : ''}" data-sel="circuit" data-id="${circuit.id}" style="cursor:pointer">
          <title>${esc(circuit.name)} · ${circuit.points.length} точек · ${esc(circuit.cable === '—' ? 'кабель не задан' : circuit.cable + ' (демо)')}</title>
          <circle class="sch-load-ring" cx="${x}" cy="302" r="16" stroke="${col}"/>
          <line class="sch-line" x1="${x - 5}" y1="297" x2="${x + 5}" y2="307"/><line class="sch-line" x1="${x - 5}" y1="307" x2="${x + 5}" y2="297"/>
          <text class="sch-label lbl" x="${x}" y="336" text-anchor="middle">${esc(shorten(circuit.name, 18))}</text>
          <text class="sch-sub lbl" x="${x}" y="350" text-anchor="middle">${circuit.points.length} точек · ${circuit.cable === '—' ? 'кабель —' : esc(circuit.cable)}</text>
        </g>`);
      } else {
        parts.push(`<g class="sch-load" opacity=".65"><circle class="sch-load-ring" cx="${x}" cy="302" r="16"/><line class="sch-line" x1="${x - 5}" y1="297" x2="${x + 5}" y2="307"/><line class="sch-line" x1="${x - 5}" y1="307" x2="${x + 5}" y2="297"/>
          <text class="sch-label lbl" x="${x}" y="336" text-anchor="middle">${esc(shorten(dev.name, 18))}</text>
          <text class="sch-sub lbl" x="${x}" y="350" text-anchor="middle">группа не задана (демо)</text></g>`);
      }
    });
    parts.push(`<text class="sheet-note" x="28" y="${H - 10}">Однолинейная схема · ${esc(panel.name)} · условное представление (демо), не рабочая схема и не проверка электрической безопасности</text>`);
    return svg(W, H, parts.join(''), ctx.zoom, `Электрическая схема: ${panel.name}`);
  }

  function shorten(s, n) { return Views.shorten(s, n); }

  // ---------- Документация ----------
  function docsSpec() {
    const rows = [];
    for (const b of Data.BUILDINGS) {
      for (const pid of b.panels) {
        const p = Data.PANELS[pid];
        const counts = {};
        for (const r of p.rails) for (const d of r.devices) counts[d.kind] = (counts[d.kind] || 0) + 1;
        const total = Object.values(counts).reduce((a, c) => a + c, 0);
        rows.push(`<tr><td>${esc(b.name)}</td><td>${esc(p.name)}</td><td>${esc(p.kind)}</td>
          <td class="num">${total}</td><td>${esc(Object.entries(counts).map(([k, c]) => `${Data.KINDS[k].short} × ${c}`).join(' · '))}</td></tr>`);
      }
    }
    return `<div class="doc-wrap">
      <h2 class="doc-title">Спецификация оборудования <span class="demo-chip">ДЕМО</span></h2>
      <table class="spec"><thead><tr><th>Здание</th><th>Щит</th><th>Назначение</th><th class="num">Аппаратов</th><th>Состав (условные типы)</th></tr></thead>
      <tbody>${rows.join('')}</tbody></table>
      <p class="doc-note">Таблица построена из демонстрационных данных прототипа. Она не является проектной спецификацией, заказной ведомостью или проверкой электрической безопасности; артикулы и производители не указаны.</p>
    </div>`;
  }
  function docsGroups() {
    const rows = Data.CIRCUITS.map(c => {
      const p = Data.PANELS[c.panelId];
      const f = findDev(c.fromDev);
      return `<tr data-sel="circuit" data-id="${c.id}" tabindex="0" class="${c.cable === '—' ? 'row-warn' : ''}">
        <td>${esc(c.name)}</td><td>${esc(p ? p.name : '')}</td><td class="mono">${esc(f ? (f.dev.ref || f.dev.id) : '—')}</td>
        <td class="num">${c.points.length}</td><td>${c.cable === '—' ? '<span class="reg-warn">не задано</span>' : esc(c.cable)}</td>
        <td class="num">${c.len != null ? c.len + ' м' : '—'}</td><td class="num">${c.load.toFixed(1)} кВт</td><td>${esc(c.phase)}</td></tr>`;
    }).join('');
    return `<div class="doc-wrap">
      <h2 class="doc-title">Ведомость групп <span class="demo-chip">ДЕМО</span></h2>
      <table class="spec"><thead><tr><th>Линия</th><th>Щит</th><th>Аппарат</th><th class="num">Точек</th><th>Кабель</th><th class="num">Длина</th><th class="num">Нагрузка</th><th>Фаза</th></tr></thead>
      <tbody>${rows}</tbody></table>
      <p class="doc-note">Строка выбирает линию для инспектора (реально в прототипе). Параметры кабеля, длины и нагрузки условные.</p>
    </div>`;
  }
  function docsList() {
    const docs = [
      ['Спецификация оборудования', 'Демо-макет', 'Формируется в прототипе из условных данных'],
      ['Ведомость групп', 'Демо-макет', 'Формируется в прототипе из условных данных'],
      ['Протокол монтажа', 'Не реализовано', 'Только концепция, продуктовая функция отсутствует'],
      ['Экспорт PDF / DWG', 'Не реализовано', 'Экспорт не выполняется; кнопка отсутствует намеренно'],
    ];
    return `<div class="doc-wrap">
      <h2 class="doc-title">Документы <span class="demo-chip">ДЕМО</span></h2>
      <table class="spec"><thead><tr><th>Документ</th><th>Статус</th><th>Примечание</th></tr></thead>
      <tbody>${docs.map(d => `<tr><td>${esc(d[0])}</td><td>${esc(d[1])}</td><td>${esc(d[2])}</td></tr>`).join('')}</tbody></table>
      <p class="doc-note">Экспорт и печать в прототипе не реализованы. Демонстрационные документы не являются проектной документацией.</p>
    </div>`;
  }
  function documentation(ctx) {
    if (ctx.docTab === 'groups') return docsGroups();
    if (ctx.docTab === 'docs') return docsList();
    return docsSpec();
  }

  // ---------- Библиотека оборудования ----------
  function catalogItems(kindId) {
    const g = Data.CATALOG_GROUPS.find(x => x.id === kindId) || Data.CATALOG_GROUPS[0];
    const items = Data.CATALOG.filter(c => !g.kinds || g.kinds.includes(c.kind));
    return { items, group: g };
  }
  function library(ctx, compact) {
    const { items, group } = catalogItems(ctx.catalogKind);
    if (!items.length) return '<div class="empty">Ничего не найдено (демо-каталог)</div>';
    if (compact) {
      return `<div class="cat-list">${items.map(c => {
        const sel = ctx.sel && ctx.sel.kind === 'catalog' && ctx.sel.id === c.id;
        return `<button class="cat-row ${sel ? 'sel' : ''}" data-sel="catalog" data-id="${c.id}" title="${esc(c.name + ' · ' + c.params)}">
          <span class="cat-row-icon">${Icons.get('box', 14)}</span>
          <span class="cat-row-main"><b>${esc(c.name)}</b><em>${esc(c.params)}</em></span>
        </button>`;
      }).join('')}</div>`;
    }
    return `<div class="library-wrap">
      <div class="library-note"><span class="demo-chip">ДЕМО</span> Каталог условный: без артикулов, производителей и подтверждённых SKU. Добавление в проект не реализовано.</div>
      <div class="catalog-grid">${items.map(c => {
        const sel = ctx.sel && ctx.sel.kind === 'catalog' && ctx.sel.id === c.id;
        const k = Data.KINDS[c.kind];
        return `<button class="cat-card ${sel ? 'sel' : ''}" data-sel="catalog" data-id="${c.id}">
          <span class="cat-card-top"><span class="cat-kind" style="border-color:${k.color};color:${k.color}">${esc(k.short)}</span><span class="cat-group">${esc(group.label)}</span></span>
          <span class="c-name">${esc(c.name)}</span>
          <span class="c-params">${esc(c.params)}</span>
          <span class="cat-foot"><span>${esc(k.label)}</span><span class="cat-status">демо-позиция</span></span>
        </button>`;
      }).join('')}</div>
    </div>`;
  }

  // ---------- Панель инструментов активного модуля ----------
  function zoomCtl(ctx) {
    return `<span class="tool-group" role="group" aria-label="Масштаб полотна">
      <button class="tool-btn icon-only" data-zoom="out" title="Уменьшить масштаб" aria-label="Уменьшить масштаб">${Icons.get('minus', 14)}</button>
      <button class="tool-btn zoom-val" data-zoom="reset" title="Сбросить масштаб к 100%"><span data-zoom-label>${Math.round(ctx.zoom * 100)}%</span></button>
      <button class="tool-btn icon-only" data-zoom="in" title="Увеличить масштаб" aria-label="Увеличить масштаб">${Icons.get('plus', 14)}</button>
      <button class="tool-btn" data-fit title="Вписать полотно по ширине">${Icons.get('fit', 14)}<span class="btn-lbl">По ширине</span></button>
    </span>`;
  }
  function panelSelect(ctx) {
    let html = '<select class="input tool-select" data-panel-select aria-label="Активный щит">';
    for (const b of Data.BUILDINGS) {
      html += `<optgroup label="${esc(b.name)}">` + b.panels.map(pid => {
        const p = Data.PANELS[pid];
        return `<option value="${pid}" ${pid === ctx.panelId ? 'selected' : ''}>${esc(p.name)}</option>`;
      }).join('') + '</optgroup>';
    }
    return html + '</select>';
  }
  function floorSelect(ctx) {
    const b = Data.BUILDINGS.find(x => x.id === ctx.buildingId) || Data.BUILDINGS[0];
    return `<select class="input tool-select" data-floor-select aria-label="Этаж">
      ${b.floors.map(fid => `<option value="${fid}" ${fid === ctx.floorId ? 'selected' : ''}>${esc(Data.FLOORS[fid].name)}</option>`).join('')}
    </select>`;
  }
  function demoBadge() {
    const m = App.MODULES.find(x => x.id === App.state.module) || {};
    const extra = m.id === 'panel' ? 'данные' : 'Alpha 9–11, не в продукте';
    return `<span class="demo-badge" title="Демонстрационный макет · данные условные${m.id === 'panel' ? '' : ' · функция Alpha 9–11 не реализована в продукте'}"><span>ДЕМО</span><span class="badge-extra"> · ${esc(extra)}</span></span>`;
  }
  function toolbar(moduleId, ctx) {
    const titles = {
      panel: 'Щитовая', points: 'Электроточки', model3d: '3D-модель здания', routing: 'Трассировка',
      schematics: 'Электрические схемы', documentation: 'Документация', library: 'Библиотека оборудования',
    };
    let controls = '';
    if (moduleId === 'panel') {
      controls = panelSelect(ctx) + zoomCtl(ctx);
    } else if (moduleId === 'points') {
      const sub = ctx.subview || 'plan';
      controls = `<span class="seg" role="group" aria-label="Вид электроточек">
          <button class="seg-btn ${sub === 'plan' ? 'active' : ''}" data-subview="plan" title="План этажа">План</button>
          <button class="seg-btn ${sub === 'wall' ? 'active' : ''}" data-subview="wall" title="Развёртка стены">Развёртка</button>
          <button class="seg-btn ${sub === 'box' ? 'active' : ''}" data-subview="box" title="Расключение подрозетника">Подрозетник</button>
        </span>` + floorSelect(ctx) + zoomCtl(ctx);
    } else if (moduleId === 'model3d') {
      controls = zoomCtl(ctx);
    } else if (moduleId === 'routing') {
      const rv = ctx.routeView || 'plan';
      controls = `<span class="seg" role="group" aria-label="Вид трассировки">
          <button class="seg-btn ${rv === 'plan' ? 'active' : ''}" data-route-view="plan">План</button>
          <button class="seg-btn ${rv === 'spatial' ? 'active' : ''}" data-route-view="spatial">Пространство</button>
        </span>` + (rv === 'plan' ? floorSelect(ctx) : '') + zoomCtl(ctx);
    } else if (moduleId === 'schematics') {
      controls = panelSelect(ctx) + zoomCtl(ctx);
    } else if (moduleId === 'documentation') {
      const dt = ctx.docTab || 'spec';
      controls = `<span class="seg" role="group" aria-label="Документ">
        <button class="seg-btn ${dt === 'spec' ? 'active' : ''}" data-doc-tab="spec">Спецификация</button>
        <button class="seg-btn ${dt === 'groups' ? 'active' : ''}" data-doc-tab="groups">Группы</button>
        <button class="seg-btn ${dt === 'docs' ? 'active' : ''}" data-doc-tab="docs">Документы</button>
      </span>`;
    } else if (moduleId === 'library') {
      const g = ctx.catalogKind || 'all';
      const { items } = catalogItems(g);
      controls = `<select class="input tool-select" data-catalog-kind aria-label="Категория каталога">
        ${Data.CATALOG_GROUPS.map(gr => `<option value="${gr.id}" ${gr.id === g ? 'selected' : ''}>${esc(gr.label)}</option>`).join('')}
      </select><span class="tool-count">${items.length} из ${Data.CATALOG.length} позиций</span>`;
    }
    return `<h1 class="module-title">${esc(titles[moduleId] || moduleId)}</h1>
      <div class="toolbar-controls">${controls}</div>
      <span class="toolbar-spacer"></span>${demoBadge()}`;
  }

  function render(moduleId, ctx) {
    switch (moduleId) {
      case 'panel': return Views.panelBoard(ctx);
      case 'points':
        if (ctx.subview === 'wall') return Views.wallElevation(ctx);
        if (ctx.subview === 'box') return Views.socketBox(ctx);
        return Views.floorPlan(ctx);
      case 'model3d': return Views.model3d(ctx);
      case 'routing': return Views.routing(ctx);
      case 'schematics': return schematics(ctx);
      case 'documentation': return documentation(ctx);
      case 'library': return library(ctx, false);
      default: return '<div class="empty">Модуль не реализован в прототипе</div>';
    }
  }

  return { toolbar, render, library, catalogItems, docsSpec };
})());
