/* ALPHA8-UX-B · Рендереры рабочих пространств модулей.
   Возвращают HTML-строки; выбор и состояние читаются из App.state.
   Графика — собственные условные representations (оригинальная, без внешних ресурсов). */

const Views = (() => {
  'use strict';

  const M = 20; // ширина одного DIN-модуля, px при zoom=1

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function svg(w, h, inner, zoom) {
    const z = zoom || 1;
    return `<svg width="${Math.round(w * z)}" height="${Math.round(h * z)}" viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg" role="img">${inner}</svg>`;
  }

  // ---------- Щитовая ----------
  function panelBoard(panelId, sel, zoom) {
    const panel = Data.PANELS[panelId];
    if (!panel) return '<p class="empty" style="padding:20px">Щит не найден (демо)</p>';
    let x = 0;
    let y = 8;
    const parts = [];
    parts.push(`<text x="0" y="14" class="rail-name" style="font-weight:600">${esc(panel.name)} · ${esc(panel.kind)}</text>`);
    y = 26;
    for (const rail of panel.rails) {
      parts.push(`<text x="0" y="${y + 10}" class="rail-name">${esc(rail.name)} · ${rail.slots} мод.</text>`);
      const ry = y + 16;
      parts.push(`<rect class="rail-bg" x="0" y="${ry}" width="${rail.slots * M + 8}" height="58" rx="2"/>`);
      let cx = 4;
      for (const d of rail.devices) {
        const w = d.mw * M - 4;
        const k = Data.KINDS[d.kind];
        const isSel = sel && sel.id === d.id;
        parts.push(`<g class="dev ${isSel ? 'sel' : ''}" data-sel="dev" data-id="${d.id}" data-panel="${panel.id}" style="cursor:pointer">`);
        if (isSel) parts.push(`<rect class="dev-sel-halo" x="${cx - 2}" y="${ry + 2}" width="${w + 4}" height="54" rx="3"/>`);
        parts.push(`<rect class="dev-box" x="${cx}" y="${ry + 6}" width="${w}" height="46" rx="2"/>`);
        parts.push(`<rect class="kind-chip" x="${cx + 3}" y="${ry + 9}" width="16" height="4" fill="${k.color}"/>`);
        parts.push(`<text class="dev-name" x="${cx + 3}" y="${ry + 24}">${esc(shorten(d.name, Math.floor(w / 5.4)))}</text>`);
        parts.push(`<text class="dev-meta" x="${cx + 3}" y="${ry + 35}">${esc(shorten(d.params, Math.floor(w / 5)))}</text>`);
        parts.push(`<text class="dev-meta" x="${cx + 3}" y="${ry + 46}">${k.short} · ${d.mw} мод.</text>`);
        parts.push(`<title>${esc(d.name)} — ${esc(d.params)} (демо-данные)</title></g>`);
        cx += d.mw * M;
      }
      y += 86;
    }
    const totalW = Math.max(...panel.rails.map(r => r.slots * M + 8)) + 8;
    return svg(totalW, y + 10, parts.join(''), zoom);
  }

  function shorten(s, n) {
    return s.length > n ? s.slice(0, Math.max(3, n - 1)) + '…' : s;
  }

  // ---------- Электроточки ----------
  function pointGlyph(p, isSel) {
    const cls = `pt ${isSel ? 'sel' : ''}`;
    let shape = '';
    if (p.kind === 'socket') {
      shape = `<rect class="pt-shape" x="${p.x - 7}" y="${p.y - 5}" width="14" height="10" rx="1.5"/>
        <circle cx="${p.x - 3}" cy="${p.y}" r="1.2" fill="currentColor"/>
        <circle cx="${p.x + 3}" cy="${p.y}" r="1.2" fill="currentColor"/>`;
    } else if (p.kind === 'switch') {
      shape = `<circle class="pt-shape" cx="${p.x}" cy="${p.y}" r="6"/>
        <line x1="${p.x}" y1="${p.y}" x2="${p.x + 4}" y2="${p.y - 4}" stroke="currentColor" stroke-width="1.3"/>`;
    } else {
      shape = `<circle class="pt-shape" cx="${p.x}" cy="${p.y}" r="7"/>
        <line x1="${p.x - 4}" y1="${p.y - 4}" x2="${p.x + 4}" y2="${p.y + 4}" stroke="currentColor" stroke-width="1.1"/>
        <line x1="${p.x - 4}" y1="${p.y + 4}" x2="${p.x + 4}" y2="${p.y - 4}" stroke="currentColor" stroke-width="1.1"/>`;
    }
    return `<g class="${cls}" data-sel="point" data-id="${p.id}" style="cursor:pointer">
      <title>${esc(p.name)} (демо)</title>${shape}
      <text class="pt-name" x="${p.x + 10}" y="${p.y + 3}">${esc(p.name.split(' · ')[1] || p.name)}</text></g>`;
  }

  function floorPlan(floorId, sel, zoom) {
    const fl = Data.FLOORS[floorId];
    if (!fl) return '<p style="padding:20px">Этаж не найден (демо)</p>';
    const parts = [];
    for (const r of fl.rooms) {
      parts.push(r.outdoor
        ? `<rect class="room-out" x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" rx="2"/>`
        : `<rect class="room" x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" rx="2"/>`);
      parts.push(`<text class="room-name" x="${r.x + 8}" y="${r.y + 16}">${esc(r.name)}</text>`);
    }
    const pts = Data.POINTS.filter(p => p.floorId === floorId);
    for (const p of pts) parts.push(pointGlyph(p, sel && sel.id === p.id));
    parts.push(`<text class="room-name" x="20" y="${fl.h - 8}" style="font-size:10px">План этажа · условное представление (демо-данные)</text>`);
    return svg(fl.w, fl.h, parts.join(''), zoom);
  }

  // ---------- 3D-модель ----------
  // Упрощённая изометрия: жилой дом (2 этажа) + гостевой дом. Условное представление.
  function isoBox(ox, oy, w, d, h) {
    // ox,oy — левый нижний угол передней грани; w — ширина фасада, d — глубина, h — высота
    const A = [ox, oy], B = [ox + w, oy];
    const parts = [];
    // передняя грань
    parts.push(`<polygon class="wall-3d" points="${A} ${B} ${B[0]},${B[1] - h} ${A[0]},${A[1] - h}"/>`);
    // боковая грань (смещённая копия)
    const dx = d * 0.55, dy = -d * 0.38;
    parts.push(`<polygon class="wall-3d dark" points="${B} ${B[0] + dx},${B[1] + dy} ${B[0] + dx},${B[1] + dy - h} ${B[0]},${B[1] - h}"/>`);
    return parts.join('');
  }
  function model3d(sel, zoom) {
    const parts = [];
    parts.push(`<line x1="30" y1="300" x2="640" y2="300" stroke="var(--control)" stroke-width="1.5"/>`);
    // Подсветка выбранного этажа
    const selId = sel && sel.kind === 'floor3d' ? sel.id : null;
    if (selId === 'f1') parts.push(`<rect x="100" y="222" width="235" height="82" fill="var(--selected)" opacity=".5" rx="4"/>`);
    if (selId === 'f2') parts.push(`<rect x="100" y="147" width="235" height="82" fill="var(--selected)" opacity=".5" rx="4"/>`);
    if (selId === 'fg') parts.push(`<rect x="440" y="242" width="160" height="62" fill="var(--selected)" opacity=".5" rx="4"/>`);
    // Жилой дом: этаж 1 (y 300→225), этаж 2 (225→150)
    parts.push(`<g data-sel="floor3d" data-id="f1" style="cursor:pointer"><title>Этаж 1 · кликнуть для выбора (демо)</title>${isoBox(110, 300, 200, 90, 75)}</g>`);
    parts.push(`<g data-sel="floor3d" data-id="f2" style="cursor:pointer"><title>Этаж 2 · кликнуть для выбора (демо)</title>${isoBox(110, 225, 200, 90, 75)}</g>`);
    // Кровля
    parts.push(`<polygon class="roof-3d" points="110,150 310,150 370,118 170,118"/>`);
    parts.push(`<text class="room-name" x="140" y="195" style="font-size:12px;fill:var(--ink)">Этаж 2</text>`);
    parts.push(`<text class="room-name" x="140" y="270" style="font-size:12px;fill:var(--ink)">Этаж 1</text>`);
    // Гостевой дом
    parts.push(`<g data-sel="floor3d" data-id="fg" style="cursor:pointer"><title>Гостевой дом · кликнуть для выбора (демо)</title>${isoBox(450, 300, 120, 70, 55)}</g>`);
    parts.push(`<polygon class="roof-3d" points="450,245 570,245 615,222 495,222"/>`);
    parts.push(`<text class="room-name" x="465" y="280" style="font-size:11px">Гостевой дом</text>`);
    parts.push(`<text class="room-name" x="40" y="330" style="font-size:10px">3D-представление · упрощённая изометрия, не BIM-модель (демо-данные)</text>`);
    return svg(680, 360, parts.join(''), zoom);
  }

  // ---------- Развёртка стены (умозрительная высотная привязка) ----------
  function wallElevation(zoom) {
    const parts = [];
    parts.push(`<rect class="room" x="40" y="30" width="600" height="230"/>`);
    parts.push(`<line class="sym" x1="40" y1="260" x2="640" y2="260" stroke-width="2"/>`);
    // выключатель ~900 мм от пола
    parts.push(`<circle class="pt-shape" cx="140" cy="120" r="7"/>`);
    parts.push(`<line class="sym" x1="140" y1="120" x2="146" y2="114"/>`);
    parts.push(`<text class="pt-name" x="155" y="124">Выключатель S1</text>`);
    // розетки ~300 мм от пола
    parts.push(`<rect class="pt-shape" x="330" y="196" width="16" height="12" rx="1.5"/>`);
    parts.push(`<rect class="pt-shape" x="360" y="196" width="16" height="12" rx="1.5"/>`);
    parts.push(`<text class="pt-name" x="330" y="226">Розетки R1–R2 (двойной)</text>`);
    // перемычка к светильнику
    parts.push(`<line class="wire" x1="140" y1="113" x2="140" y2="60"/>`);
    parts.push(`<line class="wire" x1="140" y1="60" x2="520" y2="60"/>`);
    parts.push(`<circle class="pt-shape" cx="520" cy="60" r="7"/>`);
    parts.push(`<text class="pt-name" x="535" y="64">Лампа L1 (потолок)</text>`);
    // высотные привязки (демо)
    parts.push(`<line class="sym" x1="70" y1="260" x2="70" y2="196" stroke-dasharray="3 2"/>`);
    parts.push(`<text class="dev-meta" x="20" y="230">300 мм</text>`);
    parts.push(`<line class="sym" x1="70" y1="260" x2="70" y2="120" stroke-dasharray="3 2"/>`);
    parts.push(`<text class="dev-meta" x="20" y="190">900 мм</text>`);
    parts.push(`<text class="room-name" x="40" y="285" style="font-size:10px">Развёртка стены · условная высотная привязка (демо-данные)</text>`);
    return svg(680, 300, parts.join(''), zoom);
  }

  // ---------- Расключение многопостного подрозетника ----------
  function socketBox(zoom) {
    const parts = [];
    // короб
    parts.push(`<rect class="node-box" x="240" y="90" width="200" height="120" rx="4"/>`);
    parts.push(`<text class="node-label" x="250" y="80" style="font-weight:600">Многопостной подрозетник (3 поста)</text>`);
    for (let i = 0; i < 3; i++) {
      parts.push(`<circle class="pt-shape" cx="${280 + i * 60}" cy="150" r="22"/>`);
      parts.push(`<text class="dev-meta" x="${272 + i * 60}" y="154">${i + 1}</text>`);
    }
    // ввод кабеля
    parts.push(`<line class="wire hot" x1="80" y1="120" x2="240" y2="120"/>`);
    parts.push(`<line class="wire" x1="80" y1="140" x2="240" y2="140"/>`);
    parts.push(`<line class="wire pe" x1="80" y1="160" x2="240" y2="160"/>`);
    parts.push(`<text class="wire-label" x="90" y="114">L</text>`);
    parts.push(`<text class="wire-label" x="90" y="134">N</text>`);
    parts.push(`<text class="wire-label" x="90" y="154">PE</text>`);
    parts.push(`<text class="dev-meta" x="80" y="100">Кабель 3×2,5 (демо)</text>`);
    // перемычки между постами
    parts.push(`<path class="wire" d="M 302 150 Q 320 172 338 150" />`);
    parts.push(`<path class="wire" d="M 362 150 Q 380 172 398 150" />`);
    parts.push(`<text class="dev-meta" x="300" y="196">перемычки (шлейф)</text>`);
    // розетки в постах
    parts.push(`<rect class="pt-shape" x="266" y="136" width="28" height="28" rx="2"/>`);
    parts.push(`<rect class="pt-shape" x="326" y="136" width="28" height="28" rx="2"/>`);
    parts.push(`<rect class="pt-shape" x="386" y="136" width="28" height="28" rx="2"/>`);
    parts.push(`<text class="pt-name" x="250" y="240">Розетки R1–R3</text>`);
    parts.push(`<text class="room-name" x="40" y="270" style="font-size:10px">Расключение многопостного подрозетника · схематично (демо-данные)</text>`);
    return svg(680, 290, parts.join(''), zoom);
  }

  // ---------- Трассировка ----------
  function routing(zoom) {
    const parts = [];
    const node = (x, y, w, h, label, sub) =>
      `<g><rect class="node-box" x="${x}" y="${y}" width="${w}" height="${h}" rx="3"/>
       <text class="node-label" x="${x + 8}" y="${y + 18}" style="font-weight:600">${esc(label)}</text>
       ${sub ? `<text class="dev-meta" x="${x + 8}" y="${y + 32}">${esc(sub)}</text>` : ''}</g>`;
    // Щит слева
    parts.push(node(30, 140, 110, 46, 'ГРЩ-1', 'жилой дом'));
    // junction
    parts.push(node(280, 150, 100, 40, 'КЖ-1', 'коробка, кухня'));
    // точки
    parts.push(node(500, 70, 130, 36, 'Розетка R1', 'кухня'));
    parts.push(node(500, 150, 130, 36, 'Розетка R2', 'кухня'));
    parts.push(node(500, 230, 130, 36, 'Розетка R3', 'столешница'));
    // кабели (ортогональные)
    const cable = (x1, y1, x2, y2, label, lx, ly) => {
      const mx = (x1 + x2) / 2;
      parts.push(`<polyline class="route-cable" points="${x1},${y1} ${mx},${y1} ${mx},${y2} ${x2},${y2}"/>`);
      if (label) parts.push(`<text class="wire-label" x="${lx}" y="${ly}">${esc(label)}</text>`);
    };
    cable(140, 168, 280, 170, 'ВВГнг(А)-LS 3×2,5 (демо)', 165, 160);
    cable(380, 160, 500, 88, '', 0, 0);
    cable(380, 170, 500, 168, '', 0, 0);
    cable(380, 180, 500, 248, '', 0, 0);
    parts.push(`<text class="wire-label" x="395" y="120">3×2,5 (демо)</text>`);
    parts.push(`<text class="wire-label" x="395" y="205">3×2,5 (демо)</text>`);
    parts.push(`<text class="room-name" x="30" y="320" style="font-size:10px">Пример кабельной трассы · схематично (демо-данные, не трассировка проекта)</text>`);
    return svg(680, 340, parts.join(''), zoom);
  }

  // ---------- Схемы ----------
  function schematics(zoom) {
    const parts = [];
    // вводные жилы
    parts.push(`<text class="wire-label" x="40" y="40">L1</text><text class="wire-label" x="40" y="60">N</text><text class="wire-label" x="40" y="80">PE</text>`);
    parts.push(`<line class="sym" x1="60" y1="36" x2="620" y2="36"/>`);
    parts.push(`<line class="sym" x1="60" y1="56" x2="620" y2="56"/>`);
    parts.push(`<line class="wire pe" x1="60" y1="76" x2="620" y2="76"/>`);
    // вводной автомат (символ выключателя)
    const brk = (x, y, label) => {
      parts.push(`<g><line class="sym" x1="${x}" y1="${y - 12}" x2="${x}" y2="${y - 4}"/>
        <line class="sym" x1="${x}" y1="${y - 4}" x2="${x + 8}" y2="${y + 6}"/>
        <line class="sym" x1="${x}" y1="${y + 6}" x2="${x}" y2="${y + 14}"/>
        <text class="dev-meta" x="${x + 12}" y="${y + 4}">${esc(label)}</text></g>`);
    };
    brk(110, 46, 'QF1 вводной 2P C40');
    brk(110, 66, 'N');
    // УЗО (прямоугольник)
    parts.push(`<rect class="node-box" x="170" y="28" width="54" height="44" rx="2"/>`);
    parts.push(`<text class="dev-meta" x="176" y="46">УЗО 2P</text><text class="dev-meta" x="176" y="60">40A 30мА</text>`);
    // групповые автоматы
    const groups = ['Г1 свет', 'Г2 розетки', 'Г3 свет эт.2', 'Г4 розетки', 'Г5 УЗО-группа'];
    groups.forEach((g, i) => {
      const x = 280 + i * 80;
      brk(x, 46, g);
      parts.push(`<line class="sym" x1="${x}" y1="60" x2="${x}" y2="120"/>`);
      parts.push(`<text class="dev-meta" x="${x - 14}" y="136">${esc(g.split(' ')[0])}</text>`);
      // нагрузка
      parts.push(`<circle class="sym" cx="${x}" cy="150" r="8"/>`);
      parts.push(`<line class="sym" x1="${x - 5}" y1="145" x2="${x + 5}" y2="155"/>`);
      parts.push(`<line class="sym" x1="${x - 5}" y1="155" x2="${x + 5}" y2="145"/>`);
    });
    parts.push(`<text class="room-name" x="40" y="200" style="font-size:10px">Пример однолинейной схемы · схематично (демо-данные, не рабочая схема)</text>`);
    return svg(680, 220, parts.join(''), zoom);
  }

  // ---------- Документация ----------
  function documentation() {
    const rows = [];
    for (const b of Data.BUILDINGS) {
      for (const pid of b.panels) {
        const p = Data.PANELS[pid];
        const counts = {};
        for (const r of p.rails) for (const d of r.devices) counts[d.kind] = (counts[d.kind] || 0) + 1;
        rows.push(`<tr><td>${esc(b.name)}</td><td>${esc(p.name)}</td><td>${esc(p.kind)}</td>
          <td class="num">${Object.values(counts).reduce((a, c) => a + c, 0)}</td>
          <td>${esc(Object.entries(counts).map(([k, c]) => `${Data.KINDS[k].short}×${c}`).join(' · '))}</td></tr>`);
      }
    }
    const docs = [
      ['Спецификация оборудования', 'демо-документ', 'Не является проектной документацией'],
      ['Перечень групп (шлейфов)', 'демо-документ', 'Не является проектной документацией'],
      ['Протокол монтажа', 'не реализовано', 'Только концепция'],
    ];
    return `<div style="padding:12px;overflow-y:auto;height:100%">
      <h3 style="margin:4px 0 8px">Спецификация (демо-данные)</h3>
      <table class="spec"><thead><tr><th>Здание</th><th>Щит</th><th>Назначение</th><th>Аппаратов</th><th>Состав</th></tr></thead>
      <tbody>${rows.join('')}</tbody></table>
      <h3 style="margin:16px 0 8px">Документы</h3>
      <table class="spec"><thead><tr><th>Название</th><th>Статус</th><th>Примечание</th></tr></thead>
      <tbody>${docs.map(d => `<tr><td>${esc(d[0])}</td><td>${esc(d[1])}</td><td>${esc(d[2])}</td></tr>`).join('')}</tbody></table>
      <p style="margin-top:14px"><button class="btn" data-demo="Экспорт документов">Экспорт…</button>
      <small> — демонстрационная кнопка, экспорт не реализован.</small></p></div>`;
  }

  // ---------- Библиотека ----------
  function library(filter, onAdd) {
    const f = (filter || '').toLowerCase();
    const items = Data.CATALOG.filter(c => !f || c.name.toLowerCase().includes(f) || c.params.toLowerCase().includes(f) || Data.KINDS[c.kind].label.toLowerCase().includes(f));
    if (!items.length) return '<div style="padding:20px;color:var(--secondary)">Ничего не найдено (демо-каталог)</div>';
    return `<div class="catalog-grid">${items.map(c => `
      <div class="cat-card">
        <div class="c-name">${esc(c.name)}</div>
        <div class="c-params">${esc(c.params)}</div>
        <div class="c-foot"><span class="c-kind">${esc(Data.KINDS[c.kind].label)}</span>
        <span class="grow" style="flex:1"></span>
        <button class="btn" data-demo="Добавление в проект">В проект</button></div>
      </div>`).join('')}</div>`;
  }

  // Заголовки модулей и их инструменты
  const SUBVIEWS_POINTS = [
    { id: 'plan', label: 'План этажа' },
    { id: 'wall', label: 'Развёртка стены' },
    { id: 'box', label: 'Подрозетник' },
  ];

  const MODULE_TOOLS = {
    panel: [
      { id: 'rail-fit', label: 'По ширине', demo: true },
      { id: 'wire-view', label: 'Провода', demo: true },
    ],
    points: [
      { id: 'subview', label: 'Виды', type: 'subviews' },
      { id: 'floor-tabs', label: 'Этажи', type: 'floors' },
    ],
    model3d: [
      { id: 'iso', label: 'Изометрия', demo: true },
    ],
    routing: [
      { id: 'route-select', label: 'Выбор трассы', demo: true },
    ],
    schematics: [
      { id: 'sym-lib', label: 'Символы', demo: true },
    ],
    documentation: [
      { id: 'doc-export', label: 'Экспорт', demo: true },
    ],
    library: [
      { id: 'cat-search', label: 'Поиск каталога', type: 'catalog-filter' },
    ],
  };

  function head(moduleId, ctx) {
    const titles = {
      panel: ['Щитовая', ctx.panelName || ''],
      points: ['Электроточки', ctx.floorName || ''],
      model3d: ['3D-модель здания', 'упрощённое представление'],
      routing: ['Трассировка', 'пример кабельной трассы'],
      schematics: ['Схемы', 'пример однолинейной схемы'],
      documentation: ['Документация', 'спецификация (демо)'],
      library: ['Библиотека', 'каталог оборудования (демо)'],
    };
    const t = titles[moduleId] || [moduleId, ''];
    const tools = MODULE_TOOLS[moduleId] || [];
    let toolsHtml = '';
    for (const tool of tools) {
      if (tool.type === 'subviews') {
        toolsHtml += `<span class="toolbar" style="gap:0">${SUBVIEWS_POINTS.map(sv =>
          `<button class="tb-btn ${sv.id === (ctx.subview || 'plan') ? 'active' : ''}" data-subview="${sv.id}">${esc(sv.label)}</button>`).join('')}</span>`;
      } else if (tool.type === 'floors') {
        if (ctx.subview && ctx.subview !== 'plan') continue;
        const floors = ctx.floors || [];
        toolsHtml += `<span class="toolbar" style="gap:0">${floors.map((fl, i) =>
          `<button class="tb-btn ${fl.id === ctx.floorId ? 'active' : ''}" data-floor="${fl.id}">${esc(fl.name)}</button>`).join('')}</span>`;
      } else if (tool.type === 'catalog-filter') {
        toolsHtml += `<input class="input" style="width:180px" placeholder="Поиск каталога…" data-catalog-filter value="${esc(ctx.catalogFilter || '')}">`;
      } else {
        toolsHtml += `<button class="tb-btn" data-demo="${esc(tool.label)}" title="Демонстрационная кнопка">${esc(tool.label)}</button>`;
      }
    }
    return `<div class="canvas-head"><span class="title">${esc(t[0])}</span><span class="sub">${esc(t[1])}</span>
      <span class="spacer"></span><span class="toolbar">${toolsHtml}</span>
      <span class="badge" style="border:1px solid var(--divider);border-radius:3px;padding:0 6px;font-size:var(--fs-micro);color:var(--warning)">ДЕМО</span></div>`;
  }

  function render(moduleId, ctx) {
    switch (moduleId) {
      case 'panel': return panelBoard(ctx.panelId, ctx.sel, ctx.zoom);
      case 'points':
        if (ctx.subview === 'wall') return wallElevation(ctx.zoom);
        if (ctx.subview === 'box') return socketBox(ctx.zoom);
        return floorPlan(ctx.floorId, ctx.sel, ctx.zoom);
      case 'model3d': return model3d(ctx.sel, ctx.zoom);
      case 'routing': return routing(ctx.zoom);
      case 'schematics': return schematics(ctx.zoom);
      case 'documentation': return documentation();
      case 'library': return library(ctx.catalogFilter);
      default: return '<p style="padding:20px">Модуль не реализован в прототипе</p>';
    }
  }

  return { render, head, MODULE_TOOLS };
})();