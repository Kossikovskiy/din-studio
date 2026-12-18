/* ALPHA8-UX-C · Рендереры модулей «3D-модель здания» и «Трассировка». */

Object.assign(Views, (() => {
  'use strict';

  const esc = Views.esc;
  const svg = Views.svg;
  const findPoint = Views.findPoint;
  const findCircuit = Views.findCircuit;
  const circuitColor = Views.circuitColor;
  const pointShape = Views.pointShape;
  const issueAt = Views.issueAt;
  const issueMarker = Views.issueMarker;

  // ---------- 3D-модель здания (упрощённая изометрия) ----------
  function prism(x, y, w, h, dx, dy, cls) {
    const front = `${x},${y} ${x + w},${y} ${x + w},${y - h} ${x},${y - h}`;
    const side = `${x + w},${y} ${x + w + dx},${y + dy} ${x + w + dx},${y + dy - h} ${x + w},${y - h}`;
    return `<polygon class="${cls}" points="${front}"/><polygon class="${cls} side" points="${side}"/>`;
  }
  function floorHighlight(x, y, w, h, dx, dy) {
    const front = `${x},${y} ${x + w},${y} ${x + w},${y - h} ${x},${y - h}`;
    const side = `${x + w},${y} ${x + w + dx},${y + dy} ${x + w + dx},${y + dy - h} ${x + w},${y - h}`;
    return `<polygon class="floor-sel" points="${front}"/><polygon class="floor-sel" points="${side}"/>`;
  }
  function model3d(ctx) {
    const W = 760, H = 430;
    const selId = ctx.sel && ctx.sel.kind === 'floor' ? ctx.sel.id : null;
    const parts = [];
    // Площадка и сетка (условно)
    parts.push(`<polygon class="ground-plane" points="60,372 700,372 738,340 100,340"/>`);
    parts.push(`<line class="ground-line" x1="150" y1="372" x2="188" y2="340"/><line class="ground-line" x1="420" y1="372" x2="458" y2="340"/><line class="ground-line" x1="610" y1="372" x2="648" y2="340"/>`);
    parts.push(`<text class="sheet-title lbl" x="60" y="24">Жилой дом и гостевой дом · изометрия (демо)</text>`);
    // Жилой дом: этаж 1
    const hx = 130, hw = 270, hh = 84, hdx = 62, hdy = -42;
    const y1 = 352, y2 = y1 - hh;
    parts.push(`<g class="floor-3d ${selId === 'f1' ? 'sel' : ''}" data-sel="floor" data-id="f1" style="cursor:pointer">
      <title>Этаж 1 · жилой дом · клик для выбора (демо)</title>
      ${selId === 'f1' ? floorHighlight(hx, y1, hw, hh, hdx, hdy) : ''}
      ${prism(hx, y1, hw, hh, hdx, hdy, 'wall-3d')}
      <rect class="win-3d" x="${hx + 22}" y="${y1 - 58}" width="34" height="26" rx="1"/>
      <rect class="win-3d" x="${hx + 82}" y="${y1 - 58}" width="42" height="26" rx="1"/>
      <rect class="door-3d" x="${hx + 190}" y="${y1 - 64}" width="34" height="64" rx="1"/>
      <rect class="win-3d" x="${hx + 236}" y="${y1 - 58}" width="20" height="26" rx="1"/>
      <rect class="win-3d" x="${hx + hw + 16}" y="${y1 - 62}" width="22" height="28" rx="1" transform="skewY(${Math.atan2(hdy, hdx) * 180 / Math.PI})"/>
      <text class="floor-label lbl" x="${hx + 12}" y="${y1 - 10}">Этаж 1</text>
    </g>`);
    // Этаж 2
    parts.push(`<g class="floor-3d ${selId === 'f2' ? 'sel' : ''}" data-sel="floor" data-id="f2" style="cursor:pointer">
      <title>Этаж 2 · жилой дом · клик для выбора (демо)</title>
      ${selId === 'f2' ? floorHighlight(hx, y2, hw, hh, hdx, hdy) : ''}
      ${prism(hx, y2, hw, hh, hdx, hdy, 'wall-3d')}
      <rect class="win-3d" x="${hx + 24}" y="${y2 - 56}" width="40" height="24" rx="1"/>
      <rect class="win-3d" x="${hx + 94}" y="${y2 - 56}" width="40" height="24" rx="1"/>
      <rect class="win-3d" x="${hx + 190}" y="${y2 - 56}" width="40" height="24" rx="1"/>
      <rect class="win-3d" x="${hx + hw + 14}" y="${y2 - 58}" width="24" height="26" rx="1"/>
      <text class="floor-label lbl" x="${hx + 12}" y="${y2 - 10}">Этаж 2</text>
    </g>`);
    // Кровля
    parts.push(`<polygon class="roof-3d" points="${hx - 12},${y2 - hh} ${hx + hw},${y2 - hh} ${hx + hw + hdx},${y2 - hh + hdy} ${hx - 12 + hdx},${y2 - hh + hdy}"/>`);
    parts.push(`<line class="roof-ridge" x1="${hx + hw / 2}" y1="${y2 - hh - 34}" x2="${hx + hw / 2 + hdx}" y2="${y2 - hh - 34 + hdy}"/>`);
    parts.push(`<polygon class="roof-3d dark" points="${hx - 12},${y2 - hh} ${hx + hw / 2},${y2 - hh - 34} ${hx + hw / 2 + hdx},${y2 - hh - 34 + hdy} ${hx - 12 + hdx},${y2 - hh + hdy}"/>`);
    // Гостевой дом
    const gx = 560, gw = 150, gh = 76, gdx = 36, gdy = -25, gy = 360;
    parts.push(`<g class="floor-3d ${selId === 'fg' ? 'sel' : ''}" data-sel="floor" data-id="fg" style="cursor:pointer">
      <title>Гостевой дом · этаж 1 · клик для выбора (демо)</title>
      ${selId === 'fg' ? floorHighlight(gx, gy, gw, gh, gdx, gdy) : ''}
      ${prism(gx, gy, gw, gh, gdx, gdy, 'wall-3d')}
      <rect class="win-3d" x="${gx + 20}" y="${gy - 54}" width="34" height="24" rx="1"/>
      <rect class="door-3d" x="${gx + 86}" y="${gy - 58}" width="30" height="58" rx="1"/>
      <text class="floor-label lbl" x="${gx + 10}" y="${gy - 8}">Гостевой дом</text>
    </g>`);
    parts.push(`<polygon class="roof-3d" points="${gx - 10},${gy - gh} ${gx + gw},${gy - gh} ${gx + gw + gdx},${gy - gh + gdy} ${gx - 10 + gdx},${gy - gh + gdy}"/>`);
    // Подпись и маркер выбранного
    const selName = selId === 'f1' ? 'Жилой дом · Этаж 1' : selId === 'f2' ? 'Жилой дом · Этаж 2' : selId === 'fg' ? 'Гостевой дом · Этаж 1' : 'Выберите этаж на модели или в дереве';
    parts.push(`<text class="sheet-note lbl" x="60" y="${H - 16}">${esc(selName)} · упрощённая изометрия, не BIM-модель (демо-данные)</text>`);
    parts.push(`<text class="sheet-note" x="60" y="${H - 4}">Геометрия условная; проёмы и кровля показаны схематично</text>`);
    return svg(W, H, parts.join(''), ctx.zoom, '3D-модель здания (упрощённая изометрия)');
  }

  // ---------- Трассировка: план ----------
  function routingPlan(ctx) {
    const fl = Data.FLOORS[ctx.floorId];
    if (!fl) return '<p class="empty">Этаж не найден (демо)</p>';
    const W = 720, H = fl.h + 70;
    const activeId = ctx.sel && ctx.sel.kind === 'circuit' ? ctx.sel.id : ctx.activeCircuit;
    const parts = [];
    let minX = 999, minY = 999, maxX = -999, maxY = -999;
    for (const r of fl.rooms) {
      minX = Math.min(minX, r.x); minY = Math.min(minY, r.y);
      maxX = Math.max(maxX, r.x + r.w); maxY = Math.max(maxY, r.y + r.h);
      parts.push(r.outdoor
        ? `<rect class="room-out" x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" rx="2"/>`
        : `<rect class="room" x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" rx="2"/>`);
      parts.push(`<text class="room-name lbl" x="${r.x + 8}" y="${r.y + 16}">${esc(r.name)}</text>`);
    }
    const riser = { x: 10, y: Math.min(140, fl.h * 0.35) };
    const circuits = Data.CIRCUITS.filter(c => c.points.some(pid => { const p = findPoint(pid); return p && p.floorId === ctx.floorId; }));
    const sorted = circuits.slice().sort((a, b) => (a.id === activeId ? 1 : 0) - (b.id === activeId ? 1 : 0));
    const routes = [];
    for (const c of sorted) {
      const col = circuitColor(c.id);
      const active = c.id === activeId;
      for (const pid of c.points) {
        const p = findPoint(pid);
        if (!p || p.floorId !== ctx.floorId) continue;
        const midX = Math.max(riser.x + 22, riser.x + (p.x - riser.x) * 0.42);
        const midY = p.y;
        const d = `M${riser.x + 16} ${riser.y} H${midX} V${midY} H${p.x - 12}`;
        routes.push(`<g class="route-main ${active ? 'active' : ''}" data-sel="circuit" data-id="${c.id}" style="cursor:pointer">
          <path d="${d}" stroke="${col}" stroke-width="${active ? 2.8 : 1.5}" opacity="${active || !activeId ? 0.9 : 0.55}"/>
          <path d="${d}" stroke="transparent" stroke-width="11" fill="none"/>
          <title>${esc(c.name)} · ${esc(c.cable === '—' ? 'кабель не задан' : c.cable + ' (демо)')}</title></g>`);
        // Условная распаячная коробка на изломе
        if (p.x - riser.x > 180) {
          routes.push(`<rect class="junction-box" x="${midX - 4}" y="${midY - 4}" width="8" height="8" rx="1"/>`);
        }
      }
    }
    // Перекрытие для клика по линии (не мешает точкам)
    parts.push(`<g class="routing-routes">${routes.join('')}</g>`);
    const panelId = (Data.BUILDINGS.find(b => b.floors.includes(ctx.floorId)) || { panels: ['p1'] }).panels[0];
    const panel = Data.PANELS[panelId];
    parts.push(`<g class="riser-marker" data-sel="panel" data-id="${panelId}" style="cursor:pointer">
      <rect x="0" y="${riser.y - 16}" width="18" height="32" rx="2"/>
      <path d="M4 ${riser.y - 9}v18M9 ${riser.y - 9}v18M14 ${riser.y - 9}v18"/>
      <text class="lbl" x="22" y="${riser.y + 3}" font-size="9">${esc(panel ? panel.name : 'Щит')}</text>
      <title>${esc(panel ? panel.name : 'Щит')} · ввод трасс (демо)</title></g>`);
    const pts = Data.POINTS.filter(p => p.floorId === ctx.floorId);
    for (const p of pts) {
      const sel = ctx.sel && ctx.sel.kind === 'point' && ctx.sel.id === p.id;
      const name = p.name.split(' · ')[1] || p.name.split(' · ')[0];
      parts.push(`<g class="pt ${sel ? 'sel' : ''}" data-sel="point" data-id="${p.id}" style="cursor:pointer">
        <title>${esc(p.name)} (демо)</title>${pointShape(p, p.x, p.y, sel)}
        <text class="pt-name lbl" x="${p.x + 11}" y="${p.y + 3}">${esc(name)}</text></g>`);
      if (issueAt('point', p.id)) parts.push(issueMarker(p.x + 12, p.y - 12, p.id));
    }
    if (!circuits.length) parts.push(`<text class="sheet-note" x="30" y="70">Для этого этажа линии не заданы (демо)</text>`);
    parts.push(`<text class="sheet-note" x="4" y="${H - 10}">Трассы на плане · ${esc(fl.name)} · условная схема, не кабельный журнал (демо)</text>`);
    return svg(W, H, `<g transform="translate(20,20)">${parts.join('')}</g>`, ctx.zoom, `Трассы на плане: ${fl.name}`);
  }

  // ---------- Трассировка: пространственное представление ----------
  const ISO_FLOORS = {
    f1: { ox: 120, oy: 340, sx: 400, sy: 80, back: -60, label: 'Этаж 1' },
    f2: { ox: 120, oy: 232, sx: 400, sy: 80, back: -60, label: 'Этаж 2' },
    fg: { ox: 566, oy: 382, sx: 150, sy: 30, back: -22, label: 'Гостевой дом' },
  };
  function isoPoint(floorId, x, y) {
    const f = ISO_FLOORS[floorId];
    const fl = Data.FLOORS[floorId];
    if (!f || !fl) return { x: 0, y: 0 };
    return {
      x: f.ox + (x / fl.w) * f.sx + (y / fl.h) * f.sy,
      y: f.oy - (y / fl.h) * f.back * -1 - ((y / fl.h) * f.back),
    };
  }
  function isoPlanePoints(f) {
    return `${f.ox},${f.oy} ${f.ox + f.sx},${f.oy} ${f.ox + f.sx + f.sy},${f.oy + f.back} ${f.ox + f.sy},${f.oy + f.back}`;
  }
  function mapFloor(floorId, x, y) {
    const f = ISO_FLOORS[floorId];
    const fl = Data.FLOORS[floorId];
    if (!f || !fl) return { x: 0, y: 0 };
    const tx = x / fl.w, ty = y / fl.h;
    return { x: f.ox + tx * f.sx + ty * f.sy, y: f.oy - ty * f.back };
  }
  function routingSpatial(ctx) {
    const W = 780, H = 430;
    const activeId = ctx.sel && ctx.sel.kind === 'circuit' ? ctx.sel.id : ctx.activeCircuit;
    const parts = [];
    parts.push(`<text class="sheet-title lbl" x="36" y="22">Пространственная схема трасс · связи линий со щитами и потребителями (демо)</text>`);
    // Плоскости этажей
    for (const fid of ['f2', 'f1', 'fg']) {
      const f = ISO_FLOORS[fid];
      parts.push(`<g class="iso-floor"><polygon class="iso-plane" points="${isoPlanePoints(f)}"/>
        <text class="iso-label lbl" x="${f.ox + 6}" y="${f.oy - 8}">${esc(f.label)}</text></g>`);
    }
    // Щиты
    const panelBlocks = [
      { id: 'p1', x: 16, y: 250, w: 48, h: 86 },
      { id: 'p3', x: 16, y: 348, w: 48, h: 48 },
    ];
    for (const pb of panelBlocks) {
      const p = Data.PANELS[pb.id];
      const sel = ctx.sel && ctx.sel.kind === 'panel' && ctx.sel.id === pb.id;
      parts.push(`<g class="panel-block ${sel ? 'sel' : ''}" data-sel="panel" data-id="${pb.id}" style="cursor:pointer">
        <title>${esc(p ? p.name : pb.id)} (демо)</title>
        <rect x="${pb.x}" y="${pb.y}" width="${pb.w}" height="${pb.h}" rx="2"/>
        <path d="M${pb.x + 6} ${pb.y + 10}h${pb.w - 12}M${pb.x + 6} ${pb.y + 18}h${pb.w - 12}M${pb.x + 6} ${pb.y + 26}h${pb.w - 12}"/>
        <text class="lbl" x="${pb.x + pb.w / 2}" y="${pb.y + pb.h - 9}" text-anchor="middle" font-size="8">${esc(p ? p.name : '')}</text></g>`);
    }
    // Трассы (активная — поверх остальных)
    const circuits = Data.CIRCUITS.slice().sort((a, b) => (a.id === activeId ? 1 : 0) - (b.id === activeId ? 1 : 0));
    const routes = [];
    for (const c of circuits) {
      const col = circuitColor(c.id);
      const active = c.id === activeId;
      const pb = c.panelId === 'p3' ? panelBlocks[1] : panelBlocks[0];
      for (const pid of c.points) {
        const p = findPoint(pid);
        if (!p) continue;
        const pt = mapFloor(p.floorId, p.x, p.y);
        const startX = pb.x + pb.w, startY = pb.y + 18;
        const midX = startX + 42 + (c.id.length * 2);
        const d = `M${startX} ${startY} H${midX} L${pt.x - 26} ${pt.y} H${pt.x - 8}`;
        routes.push(`<g class="route-main ${active ? 'active' : ''}" data-sel="circuit" data-id="${c.id}" style="cursor:pointer">
          <path d="${d}" stroke="${col}" stroke-width="${active ? 2.6 : 1.3}" opacity="${active || !activeId ? 0.9 : 0.25}"/>
          <path d="${d}" stroke="transparent" stroke-width="10" fill="none"/>
          <title>${esc(c.name)}</title></g>`);
      }
    }
    parts.push(`<g class="routing-routes">${routes.join('')}</g>`);
    // Потребители
    for (const p of Data.POINTS) {
      const pt = mapFloor(p.floorId, p.x, p.y);
      if (!Number.isFinite(pt.x)) continue;
      const activeC = Data.CIRCUITS.find(c => c.id === (ctx.sel && ctx.sel.kind === 'circuit' ? ctx.sel.id : ctx.activeCircuit));
      const onActive = activeC && activeC.points.includes(p.id);
      const sel = ctx.sel && ctx.sel.kind === 'point' && ctx.sel.id === p.id;
      const dim = activeId && !onActive ? 0.3 : 1;
      parts.push(`<g class="pt ${sel ? 'sel' : ''}" data-sel="point" data-id="${p.id}" opacity="${dim}" style="cursor:pointer">
        <title>${esc(p.name)} (демо)</title>${pointShape(p, pt.x, pt.y, sel)}</g>`);
      if (onActive || sel) parts.push(`<text class="pt-name lbl" x="${pt.x + 10}" y="${pt.y + 3}">${esc(p.name.split(' · ')[1] || p.name.split(' · ')[0])}</text>`);
    }
    // Подпись активной линии
    const active = activeId ? findCircuit(activeId) : null;
    parts.push(`<text class="sheet-note lbl" x="36" y="${H - 16}">${active ? 'Активная линия: ' + esc(active.name) + (active.cable === '—' ? ' · кабель не задан (демо)' : ' · ' + esc(active.cable) + ' (демо)') : 'Линия не выбрана · выберите строку в реестре или трассу на схеме'}</text>`);
    parts.push(`<text class="sheet-note" x="36" y="${H - 4}">Пространственная схема условная: не отражает реальные отметки, стояки и длины кабеля</text>`);
    return svg(W, H, parts.join(''), ctx.zoom, 'Пространственная схема трасс');
  }

  // ---------- Трассировка: рабочее полотно + реестр линий ----------
  function routingRegister(ctx) {
    const activeId = ctx.sel && ctx.sel.kind === 'circuit' ? ctx.sel.id : ctx.activeCircuit;
    if (!ctx.registerOpen) {
      return `<div class="register-collapsed"><button class="ghost-btn" data-toggle="register">${Icons.get('chevronUp', 14)}<span>Реестр линий (${Data.CIRCUITS.length})</span></button></div>`;
    }
    const rows = Data.CIRCUITS.map(c => {
      const panel = Data.PANELS[c.panelId];
      const dev = (() => { for (const r of panel.rails) for (const d of r.devices) if (d.id === c.fromDev) return d; return null; })();
      const warn = c.cable === '—';
      return `<tr class="${c.id === activeId ? 'sel' : ''}" data-sel="circuit" data-id="${c.id}" tabindex="0">
        <td class="reg-name">${esc(c.name)}</td>
        <td>${esc(panel ? panel.name : '')}</td>
        <td class="mono">${esc(dev ? (dev.ref || dev.id) : '—')}</td>
        <td class="num">${c.points.length}</td>
        <td>${warn ? `<span class="reg-warn">${Icons.get('warning', 12)} не задано</span>` : esc(c.cable)}</td>
        <td class="num">${c.len != null ? c.len + ' м' : '—'}</td>
        <td class="num">${c.load.toFixed(1)} кВт</td>
      </tr>`;
    }).join('');
    return `<div class="register-panel">
      <div class="register-head"><span class="register-title">Реестр линий (демо)</span>
        <span class="register-note">Выберите строку — линия подсветится на схеме и в дереве связей</span>
        <button class="icon-btn" data-toggle="register" title="Свернуть реестр линий" aria-label="Свернуть реестр линий">${Icons.get('chevronDown', 14)}</button></div>
      <div class="register-scroll"><table class="spec reg-table">
        <thead><tr><th>Линия</th><th>Щит</th><th>Аппарат</th><th class="num">Точек</th><th>Кабель</th><th class="num">Длина</th><th class="num">Нагрузка</th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div>
    </div>`;
  }
  function routing(ctx) {
    const isSpatial = ctx.routeView === 'spatial';
    return `<div class="routing-wrap">
      <div class="routing-canvas">${isSpatial ? routingSpatial(ctx) : routingPlan(ctx)}</div>
      ${routingRegister(ctx)}
    </div>`;
  }

  return { model3d, routing, routingPlan, routingSpatial };
})());
