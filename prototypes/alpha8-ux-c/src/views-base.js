/* ALPHA8-UX-C · Базовые рендереры рабочих полотен: Щитовая и Электроточки.
   Возвращают HTML-строки. Вся графика — собственная условная инлайн-SVG. */

const Views = (() => {
  'use strict';

  const CIRCUIT_COLORS = {
    g1: '#006D68', g2: '#125CBC', g3: '#8A4B23', g4: '#6B4FA0', g5: '#4B7A3A', gg1: '#875400',
  };
  const PHASE_COLORS = { L: '#8A4B23', N: '#2C63A8', PE: '#4E7A3A' };

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function shorten(s, n) {
    s = String(s);
    return s.length > n ? s.slice(0, Math.max(2, n - 1)) + '…' : s;
  }
  function svg(w, h, inner, zoom, label) {
    const z = zoom || 1;
    return `<svg class="sheet" width="${Math.round(w * z)}" height="${Math.round(h * z)}" viewBox="0 0 ${w} ${h}" data-base-w="${w}" data-base-h="${h}" role="img" aria-label="${esc(label || 'Рабочее полотно')}" xmlns="http://www.w3.org/2000/svg">${inner}</svg>`;
  }
  function findPoint(id) { return Data.POINTS.find(p => p.id === id) || null; }
  function findCircuit(id) { return Data.CIRCUITS.find(c => c.id === id) || null; }
  function circuitColor(id) { return CIRCUIT_COLORS[id] || 'var(--accent)'; }
  function pointNameShort(p) { return p ? (p.name.split(' · ')[0] || p.name) : ''; }

  // Условное обозначение электроточки; возвращает внутреннюю SVG-разметку.
  function pointShape(p, x, y, sel) {
    let s = '';
    if (sel) s += `<circle class="sel-halo" cx="${x}" cy="${y}" r="12"/>`;
    if (p.kind === 'socket') {
      s += `<rect class="pt-shape" x="${x - 8}" y="${y - 6}" width="16" height="12" rx="1.5"/>
        <circle cx="${x - 3}" cy="${y}" r="1.3" fill="currentColor"/>
        <circle cx="${x + 3}" cy="${y}" r="1.3" fill="currentColor"/>`;
    } else if (p.kind === 'switch') {
      s += `<circle class="pt-shape" cx="${x}" cy="${y}" r="7"/>
        <line x1="${x}" y1="${y}" x2="${x + 4.5}" y2="${y - 4.5}" stroke="currentColor" stroke-width="1.3"/>`;
    } else {
      s += `<circle class="pt-shape" cx="${x}" cy="${y}" r="8"/>
        <line x1="${x - 4.5}" y1="${y - 4.5}" x2="${x + 4.5}" y2="${y + 4.5}" stroke="currentColor" stroke-width="1.1"/>
        <line x1="${x - 4.5}" y1="${y + 4.5}" x2="${x + 4.5}" y2="${y - 4.5}" stroke="currentColor" stroke-width="1.1"/>`;
    }
    return s;
  }

  function issueAt(kind, id) {
    return Data.ISSUES.some(it => it.sel && it.sel.kind === kind && it.sel.id === id);
  }
  function issueMarker(x, y, id) {
    const issue = Data.ISSUES.find(it => it.id === id) || Data.ISSUES.find(it => it.sel && it.sel.id === id);
    const sev = issue ? issue.sev : 'warn';
    return `<g class="issue-mark" data-goto="${esc(sev === 'error' ? 'issue' : 'issue')}" data-id="${esc(issue ? issue.id : '')}">
      <circle cx="${x}" cy="${y}" r="7" fill="var(--surface)" stroke="${sev === 'error' ? 'var(--error)' : 'var(--warning)'}" stroke-width="1.4"/>
      <text x="${x}" y="${y + 3}" text-anchor="middle" font-size="9" font-weight="700" fill="${sev === 'error' ? 'var(--error)' : 'var(--warning)'}">!</text>
    </g>`;
  }

  // ---------- Щитовая ----------
  function deviceArt(d, bx, by, bw) {
    const cx = bx + bw / 2;
    const k = d.kind;
    let s = '';
    // Клеммные зажимы/винты сверху и снизу
    if (bw > 30) {
      s += `<circle class="dev-screw" cx="${bx + 7}" cy="${by + 9}" r="1.6"/><circle class="dev-screw" cx="${bx + bw - 7}" cy="${by + 9}" r="1.6"/>`;
      s += `<circle class="dev-screw" cx="${bx + 7}" cy="${by + 61}" r="1.6"/><circle class="dev-screw" cx="${bx + bw - 7}" cy="${by + 61}" r="1.6"/>`;
    } else {
      s += `<circle class="dev-screw" cx="${cx}" cy="${by + 9}" r="1.5"/><circle class="dev-screw" cx="${cx}" cy="${by + 61}" r="1.5"/>`;
    }
    if (k === 'breaker') {
      s += `<rect class="dev-lever" x="${cx - 4}" y="${by + 24}" width="8" height="18" rx="1"/>`;
      s += `<path class="art-line" d="M${bx + 5} ${by + 48}h${bw - 10}"/>`;
    } else if (k === 'rcbo' || k === 'rcd') {
      s += `<rect class="dev-lever" x="${Math.max(bx + 5, cx - 11)}" y="${by + 24}" width="8" height="18" rx="1"/>`;
      s += `<circle class="art-test" cx="${Math.min(bx + bw - 9, cx + 9)}" cy="${by + 33}" r="3"/>`;
      s += `<path class="art-line" d="M${bx + 5} ${by + 48}h${bw - 10}"/>`;
    } else if (k === 'terminal') {
      s += `<path class="art-line" d="M${bx + 5} ${by + 26}h${bw - 10}M${bx + 5} ${by + 36}h${bw - 10}M${bx + 5} ${by + 46}h${bw - 10}"/>`;
      s += `<circle class="dev-screw" cx="${cx}" cy="${by + 31}" r="1.8"/><circle class="dev-screw" cx="${cx}" cy="${by + 41}" r="1.8"/>`;
    } else if (k === 'psu') {
      s += `<path class="art-line" d="M${bx + 6} ${by + 27}h${bw - 12}M${bx + 6} ${by + 32}h${bw - 12}M${bx + 6} ${by + 37}h${bw - 12}M${bx + 6} ${by + 42}h${bw - 12}"/>`;
      s += `<circle class="art-led" cx="${bx + bw - 8}" cy="${by + 49}" r="2"/>`;
    } else if (k === 'contact' || k === 'timer') {
      s += `<rect class="art-window" x="${bx + 5}" y="${by + 24}" width="${bw - 10}" height="15" rx="1"/>`;
      if (k === 'timer') {
        s += `<circle class="art-line" cx="${cx}" cy="${by + 31.5}" r="4"/><path class="art-line" d="M${cx} ${by + 31.5}v-2.4M${cx} ${by + 31.5}h1.8"/>`;
      } else {
        s += `<path class="art-line" d="M${cx - 4} ${by + 27}v9M${cx + 4} ${by + 27}v9"/>`;
      }
      s += `<circle class="art-led" cx="${bx + bw - 8}" cy="${by + 48}" r="2"/>`;
    } else if (k === 'surge') {
      s += `<path class="art-line" d="M${cx} ${by + 22}v7M${cx} ${by + 36}v7M${cx} ${by + 50}v6"/>`;
      s += `<path class="art-bolt" d="M${cx + 5} ${by + 26}l-9 10h7l-3 8 10-11h-7z"/>`;
    }
    return s;
  }

  function panelBoard(ctx) {
    const panel = Data.PANELS[ctx.panelId];
    if (!panel) return '<p class="empty">Щит не найден (демо)</p>';
    const M = 30, left = 64, top = 34, laneH = 124, right = 24;
    const maxSlots = Math.max.apply(null, panel.rails.map(r => r.slots));
    const totalW = left + maxSlots * M + right;
    const totalH = top + panel.rails.length * laneH + 28;
    const parts = [];
    parts.push(`<rect class="board-frame" x="8" y="8" width="${totalW - 16}" height="${totalH - 16}" rx="3"/>`);
    parts.push(`<text class="board-plate lbl" x="${left}" y="23">${esc(panel.name)} · ${esc(panel.kind)} · ${maxSlots} мод.</text>`);
    const wires = [];
    panel.rails.forEach((rail, ri) => {
      const ry = top + ri * laneH;
      parts.push(`<text class="rail-name lbl" x="${left}" y="${ry + 11}">${esc(rail.name)}</text>`);
      parts.push(`<text class="rail-meta lbl" x="${left + rail.slots * M}" y="${ry + 11}" text-anchor="end">${rail.slots} мод.</text>`);
      parts.push(`<rect class="rail-bg" x="${left}" y="${ry + 17}" width="${rail.slots * M}" height="86" rx="2"/>`);
      parts.push(`<line class="rail-edge" x1="${left}" y1="${ry + 23}" x2="${left + rail.slots * M}" y2="${ry + 23}"/>`);
      parts.push(`<line class="rail-edge" x1="${left}" y1="${ry + 97}" x2="${left + rail.slots * M}" y2="${ry + 97}"/>`);
      let used = 0;
      for (const d of rail.devices) {
        const k = Data.KINDS[d.kind];
        const bx = left + used * M + 2;
        const bw = d.mw * M - 4;
        const by = ry + 24;
        const sel = ctx.sel && ctx.sel.kind === 'dev' && ctx.sel.id === d.id;
        parts.push(`<g class="dev ${sel ? 'sel' : ''}" data-sel="dev" data-id="${d.id}" role="button" aria-label="${esc((d.ref || d.id) + ' ' + d.name)}">`);
        if (sel) parts.push(`<rect class="dev-sel-halo" x="${bx - 2}" y="${by - 2}" width="${bw + 4}" height="74" rx="3"/>`);
        parts.push(`<rect class="dev-box kind-${d.kind}" x="${bx}" y="${by}" width="${bw}" height="70" rx="2"/>`);
        parts.push(`<rect class="kind-chip" x="${bx + 1}" y="${by + 1}" width="${bw - 2}" height="3" rx="1" fill="${k.color}"/>`);
        parts.push(deviceArt(d, bx, by, bw));
        parts.push(`<text class="dev-ref lbl" x="${bx + bw / 2}" y="${by + 62}" text-anchor="middle">${esc(d.ref || k.short)}</text>`);
        parts.push(`<title>${esc((d.ref ? d.ref + ' · ' : '') + d.name)} — ${esc(d.params)} (демо-данные)</title></g>`);
        if (d.circuit) {
          const c = findCircuit(d.circuit);
          const col = circuitColor(d.circuit);
          const cx = bx + bw / 2;
          wires.push(`<g class="wire-stub" data-sel="circuit" data-id="${d.circuit}"><line x1="${cx}" y1="${ry + 96}" x2="${cx}" y2="${ry + 110}" stroke="${col}" stroke-width="1.6"/><circle cx="${cx}" cy="${ry + 110}" r="2.2" fill="${col}"/><title>${esc(c ? c.name : d.circuit)} · отходящая линия (демо)</title></g>`);
        }
        used += d.mw;
      }
      for (let s = used; s < rail.slots; s++) {
        const x = left + s * M;
        parts.push(`<line class="rail-free" x1="${x}" y1="${ry + 27}" x2="${x}" y2="${ry + 93}"/>`);
      }
    });
    parts.push(`<g class="wire-layer">${wires.join('')}</g>`);
    parts.push(`<text class="sheet-note" x="${left}" y="${totalH - 10}">Демонстрационный щит · состав, параметры и связи условные, не проектная документация</text>`);
    return svg(totalW, totalH, parts.join(''), ctx.zoom, `Щит ${panel.name}`);
  }

  // ---------- Электроточки: план этажа ----------
  function floorRoutes(ctx, floorId) {
    const fl = Data.FLOORS[floorId];
    if (!fl) return '';
    const activeId = ctx.sel && ctx.sel.kind === 'circuit' ? ctx.sel.id : ctx.activeCircuit;
    const circuits = Data.CIRCUITS.filter(c => c.points.some(pid => { const p = findPoint(pid); return p && p.floorId === floorId; }));
    const sorted = circuits.slice().sort((a, b) => (a.id === activeId ? 1 : 0) - (b.id === activeId ? 1 : 0));
    const parts = [];
    const riser = { x: 10, y: Math.min(140, fl.h * 0.35) };
    for (const c of sorted) {
      const col = circuitColor(c.id);
      const active = c.id === activeId;
      for (const pid of c.points) {
        const p = findPoint(pid);
        if (!p || p.floorId !== floorId) continue;
        const midX = Math.max(riser.x + 20, riser.x + (p.x - riser.x) * 0.42);
        const d = `M${riser.x + 16} ${riser.y} H${midX} V${p.y} H${p.x - 12}`;
        parts.push(`<g class="route-overlay ${active ? 'active' : ''}" data-sel="circuit" data-id="${c.id}" style="cursor:pointer">
          <path d="${d}" stroke="${col}" stroke-width="${active ? 2.4 : 1.3}" opacity="${active ? 0.95 : 0.5}"/>
          <path d="${d}" stroke="transparent" stroke-width="10" fill="none"/>
          <title>${esc(c.name)} · условная трасса (демо)</title></g>`);
      }
    }
    return parts.join('');
  }

  function floorPlan(ctx) {
    const fl = Data.FLOORS[ctx.floorId];
    if (!fl) return '<p class="empty">Этаж не найден (демо)</p>';
    const W = 720, H = fl.h + 74;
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
    parts.push(floorRoutes(ctx, ctx.floorId));
    // Щит / стояк
    const panelId = (Data.BUILDINGS.find(b => b.floors.includes(ctx.floorId)) || { panels: ['p1'] }).panels[0];
    const panel = Data.PANELS[panelId];
    const ry = Math.min(140, fl.h * 0.35);
    parts.push(`<g class="riser-marker" data-sel="panel" data-id="${panelId}" style="cursor:pointer">
      <rect x="0" y="${ry - 16}" width="18" height="32" rx="2"/>
      <path d="M4 ${ry - 9}v18M9 ${ry - 9}v18M14 ${ry - 9}v18"/>
      <text class="lbl" x="22" y="${ry + 3}" font-size="9">${esc(panel ? panel.name : 'Щит')}</text>
      <title>${esc(panel ? panel.name : 'Щит')} · условная точка ввода (демо)</title></g>`);
    const pts = Data.POINTS.filter(p => p.floorId === ctx.floorId);
    for (const p of pts) {
      const sel = ctx.sel && ctx.sel.kind === 'point' && ctx.sel.id === p.id;
      const name = p.name.split(' · ')[1] || pointNameShort(p);
      parts.push(`<g class="pt ${sel ? 'sel' : ''}" data-sel="point" data-id="${p.id}" style="cursor:pointer">
        <title>${esc(p.name)} (демо)</title>${pointShape(p, p.x, p.y, sel)}
        <text class="pt-name lbl" x="${p.x + 11}" y="${p.y + 3}">${esc(name)}</text></g>`);
      if (issueAt('point', p.id)) parts.push(issueMarker(p.x + (p.kind === 'socket' ? 12 : 10), p.y - 12, p.id));
    }
    // Размерные привязки (условные)
    const dims = [];
    const by = maxY + 22;
    dims.push(`<line x1="${minX}" y1="${by}" x2="${maxX}" y2="${by}"/><path d="M${minX} ${by - 4}v8M${maxX} ${by - 4}v8"/>`);
    dims.push(`<text x="${(minX + maxX) / 2}" y="${by + 13}" text-anchor="middle">${Math.round((maxX - minX) * 20)} мм · условно (демо)</text>`);
    const lx = minX - 9;
    dims.push(`<line x1="${lx}" y1="${minY}" x2="${lx}" y2="${maxY}"/><path d="M${lx - 4} ${minY}h8M${lx - 4} ${maxY}h8"/>`);
    dims.push(`<text x="${lx - 5}" y="${(minY + maxY) / 2}" text-anchor="middle" transform="rotate(-90 ${lx - 5} ${(minY + maxY) / 2})">${Math.round((maxY - minY) * 20)} мм</text>`);
    parts.push(`<g class="dim">${dims.join('')}</g>`);
    parts.push(`<text class="sheet-note" x="4" y="${H - 10}">План этажа · ${esc(fl.name)} · условное представление, демо-данные; не является обмерным чертежом</text>`);
    return svg(W, H, `<g transform="translate(20,20)">${parts.join('')}</g>`, ctx.zoom, `План: ${fl.name}`);
  }

  // ---------- Электроточки: развёртка стены (зависит от этажа) ----------
  function wallElevation(ctx) {
    const wall = Data.WALLS[ctx.floorId];
    if (!wall) return '<p class="empty">Развёртка для выбранного этажа не задана (демо)</p>';
    const W = 760, H = 400, floorY = 330, scale = 0.12, x0 = 50, wallW = 660, ceilY = floorY - 2500 * scale;
    const parts = [];
    parts.push(`<rect class="wall-face" x="${x0}" y="${ceilY}" width="${wallW}" height="${floorY - ceilY}" rx="1"/>`);
    parts.push(`<line class="wall-floor" x1="${x0 - 14}" y1="${floorY}" x2="${x0 + wallW + 14}" y2="${floorY}"/>`);
    parts.push(`<line class="wall-ceil" x1="${x0}" y1="${ceilY}" x2="${x0 + wallW}" y2="${ceilY}"/>`);
    parts.push(`<text class="sheet-title lbl" x="${x0}" y="20">${esc(wall.title)}</text>`);
    const items = [];
    for (const wp of wall.points) {
      const p = findPoint(wp.id);
      if (!p) continue;
      const y = floorY - wp.height * scale;
      items.push({ wp, p, x: wp.x, y });
    }
    // Проводники/шлейфы (условно)
    const wireParts = [];
    const sw = items.find(it => it.p.kind === 'switch');
    const lamps = items.filter(it => it.p.kind === 'lamp');
    const socks = items.filter(it => it.p.kind === 'socket');
    if (sw) {
      for (const l of lamps) {
        const cy = Math.max(ceilY - 10, 18);
        wireParts.push(`<path d="M${sw.x} ${sw.y - 7} V${cy} H${l.x} V${l.y - 8}"/>`);
      }
    }
    if (socks.length > 1) {
      wireParts.push(`<path d="M${socks[0].x} ${socks[0].y + 8} H${socks[socks.length - 1].x}"/>`);
    }
    if (wireParts.length) parts.push(`<g class="wire-layer wall-wire">${wireParts.join('')}</g>`);
    // Высотные привязки
    const dims = [];
    for (const it of items) {
      const dx = it.x - 24;
      dims.push(`<line x1="${dx}" y1="${floorY}" x2="${dx}" y2="${it.y}"/><path d="M${dx - 3} ${floorY}h6M${dx - 3} ${it.y}h6"/>`);
      const my = (floorY + it.y) / 2;
      dims.push(`<text x="${dx - 5}" y="${my}" text-anchor="middle" transform="rotate(-90 ${dx - 5} ${my})">${it.wp.height} мм</text>`);
    }
    const rdx = x0 + wallW + 24;
    dims.push(`<line x1="${rdx}" y1="${floorY}" x2="${rdx}" y2="${ceilY}"/><path d="M${rdx - 3} ${floorY}h6M${rdx - 3} ${ceilY}h6"/>`);
    const midY = (floorY + ceilY) / 2;
    dims.push(`<text x="${rdx + 11}" y="${midY}" text-anchor="middle" transform="rotate(-90 ${rdx + 11} ${midY})">2500 мм · условно</text>`);
    parts.push(`<g class="dim">${dims.join('')}</g>`);
    // Точки
    for (const it of items) {
      const sel = ctx.sel && ctx.sel.kind === 'point' && ctx.sel.id === it.p.id;
      const name = it.p.name.split(' · ')[0] || it.p.name;
      const tx = Math.min(W - 105, it.x + 12);
      const ty = it.wp.ceiling ? it.y + 18 : it.y - 10;
      parts.push(`<g class="pt ${sel ? 'sel' : ''}" data-sel="point" data-id="${it.p.id}" style="cursor:pointer">
        <title>${esc(it.p.name)} · высота ${it.wp.height} мм (демо)</title>${pointShape(it.p, it.x, it.y, sel)}
        <text class="pt-name lbl" x="${tx}" y="${ty}">${esc(shorten(name, 18))}</text></g>`);
      if (issueAt('point', it.p.id)) parts.push(issueMarker(it.x + 10, it.y - 12, it.p.id));
    }
    parts.push(`<text class="sheet-note" x="${x0}" y="${H - 10}">Развёртка стены · ${esc((Data.FLOORS[ctx.floorId] || {}).name || '')} · высоты условные (демо), не монтажный чертёж</text>`);
    return svg(W, H, parts.join(''), ctx.zoom, `Развёртка стены: ${wall.title}`);
  }

  // ---------- Электроточки: расключение многопостного подрозетника ----------
  function socketBox(ctx) {
    const box = Data.BOXES[ctx.floorId];
    if (!box) return '<p class="empty">Подрозетник для выбранного этажа не задан (демо)</p>';
    const W = 760, H = 390;
    const n = box.posts.length;
    const frameX = 250, frameY = 88, frameW = (n - 1) * 130 + 140, frameH = 194;
    const firstCx = frameX + 70;
    const cy = 206, r = 40;
    const parts = [];
    parts.push(`<text class="sheet-title lbl" x="60" y="28">${esc(box.title)} · ${n} пост${n === 1 ? '' : n < 5 ? 'а' : 'ов'}</text>`);
    parts.push(`<rect class="box-frame" x="${frameX}" y="${frameY}" width="${frameW}" height="${frameH}" rx="6"/>`);
    // Ввод кабеля и шины L/N/PE
    const busY = { L: 116, N: 132, PE: 148 };
    const busStart = 60, busEnd = firstCx + (n - 1) * 130 + 18;
    const wire = [];
    for (const key of ['L', 'N', 'PE']) {
      const y = busY[key];
      wire.push(`<line x1="${busStart}" y1="${y}" x2="${busEnd}" y2="${y}" stroke="${PHASE_COLORS[key]}" stroke-width="1.8"/>`);
      wire.push(`<text class="wire-label lbl" x="${busStart - 18}" y="${y + 3}" fill="${PHASE_COLORS[key]}" font-weight="600">${key}</text>`);
    }
    parts.push(`<text class="cable-label lbl" x="${busStart}" y="${frameY + 4}">${esc(box.cable)}</text>`);
    parts.push(`<text class="wire-label lbl" x="${busStart}" y="180">перемычки L / N / PE (шлейф, демо)</text>`);
    // Посты
    for (let i = 0; i < n; i++) {
      const post = box.posts[i];
      const p = findPoint(post.pointId);
      const cx = firstCx + i * 130;
      const sel = ctx.sel && ctx.sel.kind === 'point' && ctx.sel.id === post.pointId;
      wire.push(`<line x1="${cx - 14}" y1="${busY.L}" x2="${cx - 14}" y2="${cy - 29}" stroke="${PHASE_COLORS.L}" stroke-width="1.4"/>`);
      wire.push(`<line x1="${cx}" y1="${busY.N}" x2="${cx}" y2="${cy - 39}" stroke="${PHASE_COLORS.N}" stroke-width="1.4"/>`);
      wire.push(`<line x1="${cx + 14}" y1="${busY.PE}" x2="${cx + 14}" y2="${cy - 29}" stroke="${PHASE_COLORS.PE}" stroke-width="1.4"/>`);
      wire.push(`<circle cx="${cx - 14}" cy="${busY.L}" r="2.4" fill="${PHASE_COLORS.L}"/><circle cx="${cx}" cy="${busY.N}" r="2.4" fill="${PHASE_COLORS.N}"/><circle cx="${cx + 14}" cy="${busY.PE}" r="2.4" fill="${PHASE_COLORS.PE}"/>`);
      parts.push(`<g class="post ${sel ? 'sel' : ''}" data-sel="point" data-id="${post.pointId}" style="cursor:pointer">
        <title>${esc(p ? p.name : post.label)} · пост ${post.label} (демо)</title>
        ${sel ? `<circle class="sel-halo" cx="${cx}" cy="${cy}" r="${r + 5}"/>` : ''}
        <circle class="post-ring" cx="${cx}" cy="${cy}" r="${r}"/>
        <rect class="pt-shape" x="${cx - 15}" y="${cy - 10}" width="30" height="20" rx="3"/>
        <circle cx="${cx - 6}" cy="${cy}" r="2" fill="currentColor"/><circle cx="${cx + 6}" cy="${cy}" r="2" fill="currentColor"/>
        <text class="post-label lbl" x="${cx}" y="${cy + r + 16}" text-anchor="middle">${esc(post.label)}</text>
        <text class="post-sub lbl" x="${cx}" y="${cy + r + 29}" text-anchor="middle">${esc(p ? pointNameShort(p).replace(/^Розетка\s*/, 'Розетка ') : '')}</text>
      </g>`);
    }
    parts.push(`<g class="wire-layer">${wire.join('')}</g>`);
    // Нумерация постов и примечание
    parts.push(`<text class="sheet-note" x="60" y="${H - 12}">Расключение подрозетника · ${esc((Data.FLOORS[ctx.floorId] || {}).name || '')} · схема условная (демо), не монтажная инструкция</text>`);
    return svg(W, H, parts.join(''), ctx.zoom, `Расключение подрозетника: ${box.title}`);
  }

  return {
    esc, shorten, svg, findPoint, findCircuit, circuitColor, pointShape, issueAt, issueMarker,
    panelBoard, floorPlan, wallElevation, socketBox, PHASE_COLORS, CIRCUIT_COLORS,
  };
})();
