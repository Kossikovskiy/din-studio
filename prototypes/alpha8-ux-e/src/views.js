/* ALPHA8-UX-E · Рендереры рабочих полотен.
   Щитовая (шкаф), Библиотека, Документация, UI-кит, заглушки демо-модулей.
   Вся графика — собственная условная инлайн-SVG. Данные демонстрационные. */

const Views = (() => {
  'use strict';

  const PXM = 72;          // пикселей на DIN-модуль (17,5 мм условно)
  const DEV_H = 76;        // высота аппарата
  const BAND_H = 96;       // зона рейки
  const DUCT_H = 20;       // провод-канал
  const BLOCK_H = 180;     // полный блок рейки
  const MARGIN = 46;       // поля монтажной панели

  const PHASE_COLOR = { L1: 'var(--wire-l1)', L2: 'var(--wire-l2)', L3: 'var(--wire-l3)', N: 'var(--wire-n)', PE: 'var(--wire-pe)' };

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function svg(w, h, inner, zoom, label) {
    const z = zoom || 1;
    return `<svg class="sheet" width="${Math.round(w * z)}" height="${Math.round(h * z)}" viewBox="0 0 ${w} ${h}" data-base-w="${w}" data-base-h="${h}" role="img" aria-label="${esc(label || 'Рабочее полотно')}" xmlns="http://www.w3.org/2000/svg">${inner}</svg>`;
  }
  function findCircuit(id) { return Data.CIRCUITS.find(c => c.id === id) || null; }
  function circuitPhaseColor(c) {
    if (!c) return 'var(--ink-2)';
    const p = c.phase || '';
    if (p.includes('L1')) return PHASE_COLOR.L1;
    if (p.includes('L2')) return PHASE_COLOR.L2;
    if (p.includes('L3')) return PHASE_COLOR.L3;
    return 'var(--ink-2)';
  }
  function phaseColor(dev) {
    if (dev.bus) return PHASE_COLOR[dev.bus];
    if (dev.phase) return PHASE_COLOR[dev.phase] || 'var(--ink-2)';
    return 'var(--ink-2)';
  }
  function cabinetDevCount(cab) { return cab.rails.reduce((a, r) => a + r.devices.length, 0); }
  function cabinetSlots(cab) { return cab.rails.reduce((a, r) => a + r.slots, 0); }
  function cabinetUsed(cab) { return cab.rails.reduce((a, r) => a + r.devices.reduce((b, d) => b + d.mw, 0), 0); }
  function findDev(cab, id) {
    for (const r of cab.rails) for (const d of r.devices) if (d.id === id) return { dev: d, rail: r, cabinet: cab };
    return null;
  }
  function findDevAnywhere(id) {
    for (const k of Object.keys(Data.CABINETS)) {
      const f = findDev(Data.CABINETS[k], id);
      if (f) return f;
    }
    return null;
  }

  // ---------- Художественное исполнение аппаратов ----------
  // Возвращает внутреннюю SVG-разметку аппарата в прямоугольнике (x, y, w, h).
  function devArt(d, x, y, w, h) {
    const cx = x + w / 2;
    const k = d.kind;
    const poles = d.pole || 1;
    let s = '';
    // Винты клемм сверху/снизу
    const screwY = [y + 8, y + h - 8];
    const nScrews = Math.max(1, Math.min(poles + (poles > 1 ? 1 : 1), Math.floor(w / 14)));
    for (const sy of screwY) {
      for (let i = 0; i < nScrews; i++) {
        const sx = nScrews === 1 ? cx : x + 7 + i * ((w - 14) / (nScrews - 1));
        s += `<circle class="dev-screw" cx="${sx}" cy="${sy}" r="1.7"/>`;
      }
    }
    if (k === 'breaker') {
      // Ручка: окно + рычаг (вкл. — акцент)
      s += `<rect class="dev-window" x="${cx - 6}" y="${y + 22}" width="12" height="26" rx="2"/>`;
      s += `<rect class="dev-lever on" x="${cx - 4}" y="${y + 24}" width="8" height="11" rx="1.5"/>`;
      s += `<path class="art-line" d="M${x + 6} ${y + 56}h${w - 12}"/>`;
      if (w > 40) s += `<text class="dev-sub mono-t" x="${cx}" y="${y + 64}" text-anchor="middle">${esc((d.params || '').split('·')[1] ? (d.params.split('·')[1] || '').trim() : '')}</text>`;
    } else if (k === 'rcbo' || k === 'rcd') {
      s += `<rect class="dev-window" x="${cx - 6}" y="${y + 20}" width="12" height="26" rx="2"/>`;
      s += `<rect class="dev-lever on" x="${cx - 4}" y="${y + 22}" width="8" height="11" rx="1.5"/>`;
      s += `<circle class="dev-test" cx="${cx + (w > 40 ? 14 : 10)}" cy="${y + 33}" r="3.4"/>`;
      s += `<text class="dev-sub" x="${cx + (w > 40 ? 14 : 10)}" y="${y + 35.4}" text-anchor="middle" font-weight="700">T</text>`;
      s += `<path class="art-line" d="M${x + 6} ${y + 54}h${w - 12}"/>`;
    } else if (k === 'terminal') {
      // Шина N/PE: цветная полоса и ряд отверстий
      const col = d.bus === 'PE' ? PHASE_COLOR.PE : PHASE_COLOR.N;
      s += `<rect x="${x + 4}" y="${y + 20}" width="${w - 8}" height="30" rx="2" fill="${col}" opacity=".16" stroke="${col}" stroke-width="1"/>`;
      const holes = Math.max(3, Math.floor(w / 12));
      for (let i = 0; i < holes; i++) {
        const hx = x + 8 + i * ((w - 16) / (holes - 1));
        s += `<circle cx="${hx}" cy="${y + 35}" r="2" fill="var(--surface)" stroke="${col}" stroke-width="1"/>`;
      }
      s += `<text class="dev-sub" x="${cx}" y="${y + 62}" text-anchor="middle" font-weight="700" fill="${col}">${d.bus === 'PE' ? 'PE' : 'N'}</text>`;
    } else if (k === 'cross') {
      const col = d.bus === 'PE' ? PHASE_COLOR.PE : PHASE_COLOR.N;
      s += `<rect x="${x + 4}" y="${y + 18}" width="${w - 8}" height="34" rx="2" fill="none" stroke="${col}" stroke-width="1" opacity=".7"/>`;
      for (let i = 0; i < 4; i++) {
        const hx = x + 7 + i * ((w - 14) / 3);
        s += `<circle cx="${hx}" cy="${y + 28}" r="1.8" fill="var(--surface)" stroke="var(--ink-3)" stroke-width=".8"/>`;
        s += `<circle cx="${hx}" cy="${y + 42}" r="1.8" fill="var(--surface)" stroke="var(--ink-3)" stroke-width=".8"/>`;
      }
    } else if (k === 'psu') {
      // Корпус с вентрешёткой, подстроечником и светодиодом
      s += `<rect class="dev-window" x="${x + 6}" y="${y + 18}" width="${w - 12}" height="26" rx="2"/>`;
      for (let i = 0; i < 4; i++) s += `<path class="art-line" d="M${x + 10} ${y + 23 + i * 6}h${w - 20}"/>`;
      s += `<circle cx="${cx}" cy="${y + 54}" r="3" fill="none" stroke="var(--ink-2)" stroke-width="1"/><path class="art-line" d="M${cx} ${y + 54}v-2"/>`;
      s += `<circle class="dev-led" cx="${x + w - 9}" cy="${y + 54}" r="2.2"/>`;
      if (w > 60) s += `<text class="dev-sub mono-t" x="${cx}" y="${y + 66}" text-anchor="middle">${esc((d.params.match(/\d+\s*Вт/) || [''])[0])}</text>`;
    } else if (k === 'contact') {
      s += `<rect class="dev-window" x="${x + 5}" y="${y + 20}" width="${w - 10}" height="22" rx="2"/>`;
      s += `<path class="art-line" d="M${cx - 5} ${y + 24}v14M${cx + 5} ${y + 24}v14"/>`;
      s += `<circle class="dev-led amber" cx="${x + w - 8}" cy="${y + 52}" r="2.2"/>`;
      s += `<path class="art-line" d="M${x + 6} ${y + 58}h${w - 12}"/>`;
    } else if (k === 'timer') {
      s += `<rect class="dev-window" x="${x + 5}" y="${y + 18}" width="${w - 10}" height="18" rx="2"/>`;
      s += `<text class="dev-sub mono-t" x="${cx}" y="${y + 30}" text-anchor="middle">08:30</text>`;
      s += `<circle cx="${cx - 7}" cy="${y + 46}" r="2.6" fill="none" stroke="var(--ink-2)" stroke-width="1"/>`;
      s += `<circle cx="${cx + 7}" cy="${y + 46}" r="2.6" fill="none" stroke="var(--ink-2)" stroke-width="1"/>`;
      s += `<circle class="dev-led" cx="${cx}" cy="${y + 58}" r="2"/>`;
    } else if (k === 'surge') {
      // Варисторный модуль с индикатором и символом перенапряжения
      s += `<rect class="dev-window" x="${cx - 8}" y="${y + 20}" width="16" height="20" rx="2"/>`;
      s += `<path class="art-bolt" d="M${cx + 2} ${y + 22}l-7 8h5l-2.5 7 7.5-9h-5z"/>`;
      s += `<circle cx="${cx}" cy="${y + 50}" r="3" fill="var(--accent)" opacity=".85"/>`;
      s += `<text class="dev-sub" x="${cx}" y="${y + 64}" text-anchor="middle" font-weight="700">SPD</text>`;
    } else if (k === 'plc') {
      // Модуль контроллера: статус-светодиоды и разъём
      s += `<rect class="dev-window" x="${x + 5}" y="${y + 16}" width="${w - 10}" height="16" rx="2"/>`;
      const leds = Math.min(6, Math.max(2, Math.floor((w - 14) / 9)));
      for (let i = 0; i < leds; i++) {
        s += `<circle class="dev-led${i % 3 === 2 ? ' amber' : ''}" cx="${x + 9 + i * ((w - 18) / (leds - 1))}" cy="${y + 40}" r="1.9"/>`;
      }
      s += `<rect x="${x + 6}" y="${y + 48}" width="${w - 12}" height="12" rx="1.5" fill="var(--surface-3)" stroke="var(--line-strong)" stroke-width=".8"/>`;
      const pins = Math.max(2, Math.floor((w - 16) / 8));
      for (let i = 0; i < pins; i++) s += `<circle cx="${x + 10 + i * ((w - 20) / (pins - 1))}" cy="${y + 54}" r="1.1" fill="var(--ink-3)"/>`;
    }
    return s;
  }

  // Иллюстрация для библиотеки/инспектора (крупный фронтальный вид).
  function deviceIllustration(kind, size) {
    const S = size || 84;
    const w = S * 0.52, h = S * 0.86;
    const x = (S - w) / 2, y = (S - h) / 2;
    const fake = { kind, pole: kind === 'breaker' ? 2 : 1, bus: kind === 'terminal' ? 'N' : undefined, params: '24 В · 120 Вт (демо)' };
    const k = Data.KINDS[kind] || Data.KINDS.breaker;
    return `<svg width="${S}" height="${S}" viewBox="0 0 ${S} ${S}" aria-hidden="true">
      <rect class="ill-body" x="${x}" y="${y}" width="${w}" height="${h}" rx="3"/>
      <rect class="kind-chip" x="${x + 2}" y="${y + 2}" width="${w - 4}" height="3.4" rx="1.5" fill="${k.color}"/>
      ${devArt(fake, x, y, w, h)}
      <text class="ill-label" x="${S / 2}" y="${S - 4}" text-anchor="middle">${esc(k.short)}</text>
    </svg>`;
  }

  // ---------- Щитовая: шкаф ----------
  function rulersAndGrid(x0, y0, w, h, maxSlots) {
    const parts = [];
    // Линейка сверху (мм)
    parts.push('<g class="ly-rulers">');
    parts.push(`<rect class="ruler-bg" x="${x0}" y="${y0 - 22}" width="${w}" height="16"/>`);
    for (let m = 0; m <= maxSlots; m++) {
      const px = x0 + m * PXM;
      const major = m % 5 === 0;
      parts.push(`<line class="ruler-tick${major ? ' major' : ''}" x1="${px}" y1="${major ? y0 - 14 : y0 - 10}" x2="${px}" y2="${y0 - 6}"/>`);
      if (major) parts.push(`<text class="ruler-t" x="${px + 2}" y="${y0 - 11}">${Math.round(m * 17.5)}</text>`);
    }
    // Линейка слева
    parts.push(`<rect class="ruler-bg" x="${x0 - 22}" y="${y0}" width="16" height="${h}"/>`);
    const steps = Math.floor(h / PXM);
    for (let m = 0; m <= steps; m++) {
      const py = y0 + m * PXM;
      const major = m % 5 === 0;
      parts.push(`<line class="ruler-tick${major ? ' major' : ''}" x1="${major ? x0 - 14 : x0 - 10}" y1="${py}" x2="${x0 - 6}" y2="${py}"/>`);
      if (major) parts.push(`<text class="ruler-t" x="${x0 - 19}" y="${py + 8}" text-anchor="middle" transform="rotate(-90 ${x0 - 19} ${py + 8})">${Math.round(m * 17.5)}</text>`);
    }
    parts.push('</g>');
    // Сетка модулей
    parts.push('<g class="ly-grid">');
    for (let m = 0; m <= maxSlots; m++) {
      const px = x0 + m * PXM;
      parts.push(`<line class="grid-line${m % 5 === 0 ? ' major' : ''}" x1="${px}" y1="${y0}" x2="${px}" y2="${y0 + h}"/>`);
    }
    for (let py = y0; py <= y0 + h; py += PXM / 2) {
      parts.push(`<line class="grid-line" x1="${x0}" y1="${py}" x2="${x0 + w}" y2="${py}" opacity=".3"/>`);
    }
    parts.push('</g>');
    return parts.join('');
  }

  function guidesLayer(x0, y0, w, railsY) {
    const parts = ['<g class="ly-guides">'];
    for (const ry of railsY) {
      parts.push(`<line class="guide-line" x1="${x0 - 8}" y1="${ry}" x2="${x0 + w + 8}" y2="${ry}"/>`);
      parts.push(`<line class="guide-line" x1="${x0 - 8}" y1="${ry + BLOCK_H - 24}" x2="${x0 + w + 8}" y2="${ry + BLOCK_H - 24}"/>`);
    }
    parts.push('</g>');
    return parts.join('');
  }

  function ductHtml(x, y, w) {
    let s = `<g class="duct-layer"><rect class="duct" x="${x}" y="${y}" width="${w}" height="${DUCT_H}" rx="2"/>`;
    const slots = Math.floor(w / 16);
    for (let i = 0; i < slots; i++) {
      s += `<rect class="duct-slot" x="${x + 5 + i * 16}" y="${y + 5}" width="9" height="${DUCT_H - 10}" rx="1.5"/>`;
    }
    s += '</g>';
    return s;
  }

  function railBlock(cab, rail, ri, ctx) {
    const x0 = MARGIN;
    const y0 = 96 + ri * BLOCK_H;
    const w = rail.slots * PXM;
    const parts = [];
    const wires = [];

    // Заголовок рейки
    parts.push(`<text class="rail-name lbl" x="${x0}" y="${y0 - 8}">${esc(rail.name)}</text>`);
    const used = rail.devices.reduce((a, d) => a + d.mw, 0);
    parts.push(`<text class="rail-meta lbl" x="${x0 + w}" y="${y0 - 8}" text-anchor="end">${used}/${rail.slots} мод. · ${Math.round((rail.slots - used) * 17.5)} мм свободно</text>`);

    // Верхний канал
    parts.push(ductHtml(x0 - 8, y0 + 6, w + 16));

    // Рейка DIN (сзади): потайная перемычка и полки
    const bandY = y0 + 34;
    parts.push(`<rect class="rail3d-web" x="${x0 - 10}" y="${bandY + 8}" width="${w + 20}" height="34" rx="1.5"/>`);
    parts.push(`<line class="rail3d-flange" x1="${x0 - 10}" y1="${bandY + 8}" x2="${x0 + w + 10}" y2="${bandY + 8}"/>`);
    parts.push(`<line class="rail3d-flange" x1="${x0 - 10}" y1="${bandY + 42}" x2="${x0 + w + 10}" y2="${bandY + 42}"/>`);
    parts.push(`<rect class="rail3d-shadow" x="${x0 - 10}" y="${bandY + 42}" width="${w + 20}" height="4"/>`);

    // Шина фаз / гребёнка (сзади аппаратов)
    const devY = bandY + 4;
    if (rail.wiring === 'bus') {
      const busY = devY - 6;
      const phases = ['L1', 'L2', 'L3'];
      phases.forEach((ph, i) => {
        parts.push(`<line class="bus-bar" x1="${x0 - 4}" y1="${busY + i * 4}" x2="${x0 + w * 0.62}" y2="${busY + i * 4}" stroke="${PHASE_COLOR[ph]}" stroke-width="2.4" opacity=".85"/>`);
        parts.push(`<text class="wire-tag lbl" x="${x0 - 8}" y="${busY + i * 4 + 3}" text-anchor="end" fill="${PHASE_COLOR[ph]}">${ph}</text>`);
      });
      // Отводы к многополюсным аппаратам
      let acc = 0;
      for (const d of rail.devices) {
        if ((d.pole || 1) > 1) {
          const cx = x0 + (acc + d.mw / 2) * PXM;
          wires.push(`<line class="wire" x1="${cx}" y1="${busY}" x2="${cx}" y2="${devY + 4}" stroke="var(--wire-l1)" stroke-width="1.6" opacity=".8"/>`);
        }
        acc += d.mw;
      }
    } else if (rail.wiring === 'comb') {
      // Гребёнка по последовательным однофазным аппаратам
      let acc = 0;
      let run = [];
      const flush = () => {
        if (run.length > 1) {
          const first = run[0], last = run[run.length - 1];
          const y = devY - 4;
          const x1 = x0 + first.start * PXM + (first.mw * PXM) / 2;
          const x2 = x0 + last.start * PXM + (last.mw * PXM) / 2;
          const col = PHASE_COLOR[first.phase] || 'var(--wire-l1)';
          parts.push(`<line class="bus-bar" x1="${x1}" y1="${y}" x2="${x2}" y2="${y}" stroke="${col}" stroke-width="2.6" opacity=".9"/>`);
          for (const d of run) {
            const cx = x0 + d.start * PXM + (d.mw * PXM) / 2;
            parts.push(`<line class="wire" x1="${cx}" y1="${y}" x2="${cx}" y2="${devY + 4}" stroke="${col}" stroke-width="1.6"/>`);
          }
        }
        run = [];
      };
      for (const d of rail.devices) {
        if ((d.pole || 1) === 1) {
          run.push({ ...d, start: acc });
        } else { flush(); }
        acc += d.mw;
      }
      flush();
    }

    // Аппараты
    let acc = 0;
    for (const d of rail.devices) {
      const bx = x0 + acc * PXM + 3;
      const bw = d.mw * PXM - 6;
      const sel = ctx.sel && ctx.sel.kind === 'dev' && ctx.sel.id === d.id;
      const k = Data.KINDS[d.kind] || Data.KINDS.breaker;
      parts.push(`<g class="dev ${sel ? 'sel' : ''}" data-sel="dev" data-id="${d.id}" data-ctx="dev" role="button" aria-label="${esc((d.ref || d.id) + ' ' + d.name)}">`);
      if (sel) parts.push(`<rect class="dev-sel-halo" x="${bx - 3}" y="${devY - 3}" width="${bw + 6}" height="${DEV_H + 6}" rx="4"/>`);
      parts.push(`<rect class="dev-body" x="${bx}" y="${devY}" width="${bw}" height="${DEV_H}" rx="2.5"/>`);
      parts.push(`<rect class="kind-chip" x="${bx + 2}" y="${devY + 2}" width="${bw - 4}" height="3.2" rx="1.4" fill="${k.color}"/>`);
      parts.push(devArt(d, bx, devY, bw, DEV_H));
      // Подпись обозначения
      const ref = d.ref || k.short;
      parts.push(`<rect class="dev-ref-bg" x="${bx + bw / 2 - Math.min(bw - 6, ref.length * 4.4 + 6)}" y="${devY + DEV_H - 13}" width="${Math.min(bw - 6, ref.length * 4.4 + 6)}" height="10" rx="2"/>`);
      parts.push(`<text class="dev-ref mono-t lbl" x="${bx + bw / 2}" y="${devY + DEV_H - 5}" text-anchor="middle">${esc(ref)}</text>`);
      parts.push(`<title>${esc((d.ref ? d.ref + ' · ' : '') + d.name)} — ${esc(d.params)} (демо-данные)</title></g>`);

      // Отходящая линия: вниз в канал
      if (d.circuit) {
        const c = findCircuit(d.circuit);
        const col = circuitPhaseColor(c);
        const cx = bx + bw / 2;
        wires.push(`<g class="wire-stub" data-sel="circuit" data-id="${d.circuit}">
          <line class="wire-hit" x1="${cx}" y1="${devY + DEV_H}" x2="${cx}" y2="${y0 + BLOCK_H - 20}"/>
          <path class="wire" d="M${cx} ${devY + DEV_H} V${y0 + BLOCK_H - 26} q0 6 6 6 H${cx + 26}" stroke="${col}" stroke-width="1.7"/>
          <circle cx="${cx}" cy="${devY + DEV_H + 2}" r="2.2" fill="${col}"/>
          <text class="wire-tag lbl" x="${cx + 30}" y="${y0 + BLOCK_H - 17}">${esc(d.circuit)}</text>
          <title>${esc(c ? c.name : d.circuit)} · отходящая линия (демо)</title></g>`);
      }
      // N/PE в верхний канал
      if (d.bus) {
        const col = PHASE_COLOR[d.bus];
        const cx = bx + bw / 2;
        wires.push(`<line class="wire" x1="${cx}" y1="${devY}" x2="${cx}" y2="${y0 + 16}" stroke="${col}" stroke-width="1.7"/>`);
        wires.push(`<circle cx="${cx}" cy="${y0 + 16}" r="2.2" fill="${col}"/>`);
      }
      acc += d.mw;
    }

    // Свободные места
    for (let m = used; m < rail.slots; m++) {
      const px = x0 + m * PXM;
      parts.push(`<line class="rail-free" x1="${px}" y1="${devY + 8}" x2="${px}" y2="${devY + DEV_H - 8}"/>`);
      if (m === used) parts.push(`<text class="rail-free-t lbl" x="${px + PXM / 2}" y="${devY + DEV_H / 2}" text-anchor="middle" transform="rotate(-90 ${px + PXM / 2} ${devY + DEV_H / 2})">резерв</text>`);
    }

    // Нижний канал и проводка
    parts.push(ductHtml(x0 - 8, y0 + BLOCK_H - 28, w + 16));
    parts.push(`<g class="wire-layer">${wires.join('')}</g>`);
    return parts.join('');
  }

  function cabinetBoard(ctx) {
    const cab = Data.CABINETS[ctx.cabinetId] || Data.CABINETS.sha120;
    const maxSlots = Math.max.apply(null, cab.rails.map(r => r.slots));
    const plateW = maxSlots * PXM;
    const totalW = MARGIN * 2 + plateW + 40;
    const totalH = 96 + cab.rails.length * BLOCK_H + 74;
    const x0 = MARGIN;
    const y0 = 96;
    const parts = [];

    // Корпус и монтажная панель
    parts.push(`<defs><pattern id="perf" width="16" height="16" patternUnits="userSpaceOnUse"><circle cx="8" cy="8" r="1.1" fill="var(--line-strong)" opacity=".45"/></pattern></defs>`);
    parts.push(`<rect class="cab-frame" x="10" y="34" width="${totalW - 20}" height="${totalH - 48}" rx="6"/>`);
    parts.push(`<rect class="cab-frame-inner" x="20" y="44" width="${totalW - 40}" height="${totalH - 68}" rx="4"/>`);
    // Петли слева
    parts.push(`<rect class="cab-hinge" x="12" y="90" width="5" height="34" rx="2"/><rect class="cab-hinge" x="12" y="${totalH - 160}" width="5" height="34" rx="2"/>`);
    // Монтажная панель с перфорацией
    parts.push(`<rect class="cab-plate" x="${x0 - 18}" y="${y0 - 12}" width="${plateW + 36}" height="${cab.rails.length * BLOCK_H + 24}" rx="3"/>`);
    parts.push(`<rect x="${x0 - 18}" y="${y0 - 12}" width="${plateW + 36}" height="${cab.rails.length * BLOCK_H + 24}" rx="3" fill="url(#perf)" stroke="none"/>`);

    // Шильд шкафа
    parts.push(`<text class="sheet-title lbl" x="${x0}" y="58">${esc(cab.name)} · ${esc(cab.kind)}</text>`);
    parts.push(`<text class="sheet-note lbl" x="${x0}" y="74">ёмкость ${cabinetSlots(cab)} DIN-модулей · занято ${cabinetUsed(cab)} · аппаратов ${cabinetDevCount(cab)} · монтажная панель с перфорацией (условно, демо)</text>`);

    // Сетка, линейки, направляющие
    parts.push(rulersAndGrid(x0, y0, plateW, cab.rails.length * BLOCK_H, maxSlots));

    // Рейки
    const railsY = cab.rails.map((_, i) => y0 + i * BLOCK_H);
    parts.push(guidesLayer(x0, y0, plateW, railsY));
    cab.rails.forEach((rail, ri) => parts.push(railBlock(cab, rail, ri, ctx)));

    // Легенда и примечание
    const ly = totalH - 30;
    const legend = [['L1', PHASE_COLOR.L1], ['L2', PHASE_COLOR.L2], ['L3', PHASE_COLOR.L3], ['N', PHASE_COLOR.N], ['PE', PHASE_COLOR.PE]];
    let lx = x0;
    parts.push('<g class="lbl">');
    for (const [name, col] of legend) {
      parts.push(`<line x1="${lx}" y1="${ly - 3}" x2="${lx + 16}" y2="${ly - 3}" stroke="${col}" stroke-width="2.6"/>`);
      parts.push(`<text class="wire-tag" x="${lx + 20}" y="${ly}">${name}</text>`);
      lx += 58;
    }
    parts.push('</g>');
    parts.push(`<text class="sheet-note lbl" x="${x0 + 320}" y="${ly}">Демонстрационный шкаф · состав, параметры и связи условны, не проектная документация</text>`);

    return svg(totalW, totalH, parts.join(''), ctx.zoom, `Шкаф ${cab.name}`);
  }

  // ---------- Библиотека ----------
  function library(ctx, compact) {
    const q = ((App.state && App.state.libQuery) || '').trim().toLowerCase();
    let items = Data.CATALOG;
    const group = (App.state && App.state.libGroup) || 'all';
    if (group !== 'all') {
      const g = Data.CATALOG_GROUPS.find(x => x.id === group);
      if (g && g.kinds) items = items.filter(c => g.kinds.includes(c.kind));
    }
    if (q) items = items.filter(c => (c.name + ' ' + c.params + ' ' + (Data.KINDS[c.kind] || {}).label).toLowerCase().includes(q));
    const sel = ctx.sel && ctx.sel.kind === 'catalog' ? ctx.sel.id : null;

    if (compact) {
      return `<div class="cat-list">${items.map(c => {
        const k = Data.KINDS[c.kind] || Data.KINDS.breaker;
        return `<button class="lib-row t-node ${sel === c.id ? 'sel' : ''}" data-sel="catalog" data-id="${c.id}">
          <span class="t-ico" style="color:${k.color}">${Icons.get('module', 14)}</span>
          <span class="nm">${esc(c.name)}</span><span class="meta">${esc(c.params)}</span></button>`;
      }).join('')}</div>
      <p class="pane-hint">Условные позиции без артикулов и производителей. Добавление в проект не реализовано.</p>`;
    }

    const chips = Data.CATALOG_GROUPS.map(g =>
      `<button class="chip ${group === g.id ? 'active' : ''}" data-lib-group="${g.id}">${esc(g.label)}</button>`).join('');

    const cards = items.map(c => {
      const k = Data.KINDS[c.kind] || Data.KINDS.breaker;
      const specRows = Object.entries(c.specs || {}).slice(0, 4)
        .map(([key, val]) => `<div class="row"><b>${esc(key)}</b><span>${esc(val)}</span></div>`).join('');
      return `<button class="lib-card ${sel === c.id ? 'sel' : ''}" data-sel="catalog" data-id="${c.id}">
        <span class="lib-img">${deviceIllustration(c.kind, 92)}</span>
        <span class="lib-body">
          <span class="lib-kind" style="color:${k.color};border-color:${k.color}">${esc(k.label)}</span>
          <span class="lib-name">${esc(c.name)}</span>
          <span class="lib-params">${esc(c.params)}</span>
          <span class="lib-specs">${specRows}</span>
        </span>
        <span class="lib-foot"><span>условно · демо</span><span class="mono">${esc(c.id.toUpperCase())}</span></span>
      </button>`;
    }).join('');

    return `<div class="lib-wrap">
      <div class="lib-note">${Icons.get('info', 15)} Каталог условный: без артикулов, производителей и подтверждённых SKU. Изображения — schematic-иллюстрации типов, не фотографии. Добавление в проект не реализовано (Alpha 9+).</div>
      <div class="lib-toolbar">
        <span class="lib-search">${Icons.get('search', 14)}<input class="input" id="libQuery" placeholder="Поиск по названию и характеристикам…" value="${esc((App.state && App.state.libQuery) || '')}" aria-label="Поиск в библиотеке"></span>
        <span class="lib-chips">${chips}</span>
        <span class="tool-count">${items.length} из ${Data.CATALOG.length}</span>
      </div>
      <div class="lib-grid">${cards || '<p class="insp-hint">Ничего не найдено. Измените запрос или фильтр.</p>'}</div>
    </div>`;
  }

  // Фильтр библиотеки хранится в App.state (установка — Views.setLibFilter).
  function setLibFilter(group, query) {
    if (App.state) { App.state.libGroup = group; App.state.libQuery = query; }
  }

  // ---------- Документация: спецификация ----------
  function documentation(ctx) {
    const cab = Data.CABINETS[ctx.cabinetId] || Data.CABINETS.sha120;
    const sel = ctx.sel && ctx.sel.kind === 'dev' ? ctx.sel.id : null;
    const rows = [];
    cab.rails.forEach((rail, ri) => {
      rows.push(`<tr><td colspan="7" style="background:var(--surface-2);font-weight:600">${esc(rail.name)} · ${rail.slots} мод.</td></tr>`);
      rail.devices.forEach(d => {
        const k = Data.KINDS[d.kind] || Data.KINDS.breaker;
        const c = d.circuit ? findCircuit(d.circuit) : null;
        rows.push(`<tr data-sel="dev" data-id="${d.id}" class="${sel === d.id ? 'sel' : ''}">
          <td class="ref-cell">${esc(d.ref || '—')}</td>
          <td>${esc(d.name)}</td>
          <td>${esc(k.label)}</td>
          <td>${esc(d.params)}</td>
          <td class="num">${d.mw}</td>
          <td class="ref-cell">${c ? esc(c.id) : '—'}</td>
          <td class="num">${ri + 1}</td>
        </tr>`);
      });
    });
    const used = cabinetUsed(cab), slots = cabinetSlots(cab);
    return `<div class="doc-wrap">
      <h2 class="doc-title">${Icons.get('documentation', 16)} Спецификация · ${esc(cab.name)}</h2>
      <table class="spec">
        <thead><tr><th>Обозн.</th><th>Наименование</th><th>Тип</th><th>Параметры</th><th class="num">Мод.</th><th>Линия</th><th class="num">Рейка</th></tr></thead>
        <tbody>${rows.join('')}</tbody>
      </table>
      <p class="doc-note">Ёмкость шкафа ${slots} DIN-модулей, занято ${used} (${Math.round(used / slots * 100)}%). Позиции условны (демо); спецификация не является проверенной проектной документацией и не проверяет электробезопасность.</p>
    </div>`;
  }

  // ---------- UI-кит: токены и состояния ----------
  function uikit(ctx) {
    const sw = (name, label) => `<div class="swatch"><div class="chip-color" style="background:var(${name})"></div><div class="meta"><b>${label}</b><span>${name}</span></div></div>`;
    const colorTokens = [
      ['--accent', 'Акцент'], ['--accent-hover', 'Акц. hover'], ['--accent-soft', 'Акц. фон'],
      ['--ink', 'Основной текст'], ['--ink-2', 'Вторичный'], ['--ink-3', 'Третичный'],
      ['--surface', 'Поверхность'], ['--surface-2', 'Поверхность-2'], ['--canvas-bg', 'Полотно'],
      ['--line', 'Линия'], ['--line-strong', 'Линия strong'], ['--selected', 'Выбор'],
      ['--warn', 'Предупреждение'], ['--err', 'Ошибка'], ['--focus', 'Фокус'],
    ];
    return `<div class="kit-wrap">
      <div class="kit-section">
        <h3 class="kit-title">${Icons.get('uikit', 14)} Цвета · текущий вариант</h3>
        <div class="swatches">${colorTokens.map(([n, l]) => sw(n, l)).join('')}</div>
      </div>
      <div class="kit-section">
        <h3 class="kit-title">${Icons.get('uikit', 14)} Типографика</h3>
        <div class="type-scale">
          <div class="row"><span class="tag">--fs · 13</span><span style="font-size:var(--fs)">Основной текст интерфейса — Щитовая, инспектор, таблицы</span></div>
          <div class="row"><span class="tag">--fs-s · 12</span><span style="font-size:var(--fs-s)">Подписи, элементы форм, дерево проекта</span></div>
          <div class="row"><span class="tag">--fs-xs · 11</span><span style="font-size:var(--fs-xs)">Метаданные, статусная строка, каталог</span></div>
          <div class="row"><span class="tag">--fs-micro · 10</span><span style="font-size:var(--fs-micro)">Бейджи, единицы измерения, подсказки</span></div>
          <div class="row"><span class="tag">mono</span><span class="mono" style="font-family:var(--font-mono)">QF12 · C16 · 3×2,5 · 175 мм — обозначения и числа</span></div>
        </div>
      </div>
      <div class="kit-section">
        <h3 class="kit-title">${Icons.get('uikit', 14)} Кнопки · состояния</h3>
        <div class="kit-row">
          <span class="kit-state"><button class="btn primary">Основная</button><em>primary</em></span>
          <span class="kit-state"><button class="btn">Обычная</button><em>default</em></span>
          <span class="kit-state"><button class="btn" disabled>Недоступна</button><em>disabled</em></span>
          <span class="kit-state"><button class="btn primary" disabled>Недоступна</button><em>primary disabled</em></span>
          <span class="kit-state"><span class="demo-badge">ДЕМО</span><em>demo-бейдж</em></span>
        </div>
        <p class="insp-hint">Состояния hover/active/focus интерактивны: наведите клавиатузой или курсором. Фокус — синяя обводка 2 px (--focus).</p>
      </div>
      <div class="kit-section">
        <h3 class="kit-title">${Icons.get('uikit', 14)} Поля ввода · состояния</h3>
        <div class="kit-row" style="max-width:560px">
          <span class="kit-state" style="flex:1"><input class="input" value="Г1 · свет, коридор"><em>default</em></span>
          <span class="kit-state" style="flex:1"><input class="input" value="" placeholder="Placeholder…"><em>placeholder</em></span>
          <span class="kit-state" style="flex:1"><input class="input" value="Только чтение" disabled><em>disabled</em></span>
        </div>
        <div class="kit-row" style="max-width:560px">
          <span class="kit-state" style="flex:1"><input class="input" style="border-color:var(--focus);box-shadow:0 0 0 2px color-mix(in srgb, var(--focus) 22%, transparent)" value="Фокус"><em>focus (показано статично)</em></span>
          <span class="kit-state" style="flex:1"><input class="input" style="border-color:var(--err)" value="Ошибка"><em>error</em></span>
        </div>
      </div>
      <div class="kit-section">
        <h3 class="kit-title">${Icons.get('uikit', 14)} Скругления и отступы</h3>
        <div class="radius-demo">
          <span class="radius-box" style="border-radius:var(--r-ctl)">--r-ctl</span>
          <span class="radius-box" style="border-radius:var(--r-panel)">--r-panel</span>
          <span class="radius-box" style="border-radius:var(--r-pop)">--r-pop</span>
        </div>
        <p class="insp-hint">Шаг сетки отступов: 4 px. Базовые отступы: --pad. Строки дерева и списков: --row. Плотность переключается в верхней панели (стандарт/компакт).</p>
      </div>
      <div class="kit-section">
        <h3 class="kit-title">${Icons.get('uikit', 14)} Иконки · единая система</h3>
        <div class="kit-row" style="gap:14px;color:var(--ink-2)">
          ${['cabinet', 'library', 'documentation', 'uikit', 'points', 'model3d', 'routing', 'schematics', 'search', 'layers', 'guide', 'ruler', 'filter', 'wire', 'duct', 'bolt', 'module', 'settings', 'zoomIn', 'zoomOut', 'fit', 'theme', 'density', 'focus'].map(n =>
            `<span class="kit-state" style="align-items:center;gap:2px">${Icons.get(n, 18)}<em style="font-size:9px">${n}</em></span>`).join('')}
        </div>
        <p class="insp-hint">Сетка 16×16, обводка 1,5 px, скруглённые окончания. Собственный набор, без внешних библиотек.</p>
      </div>
    </div>`;
  }

  // ---------- Заглушки демо-модулей ----------
  function placeholder(name, why) {
    return `<div class="doc-wrap" style="max-width:640px;text-align:center;padding:36px 24px">
      <div style="color:var(--ink-3);display:flex;justify-content:center;margin-bottom:10px">${Icons.get('info', 28)}</div>
      <h2 class="doc-title" style="justify-content:center">${esc(name)} · не реализовано в этом прототипе</h2>
      <p class="insp-hint" style="max-width:460px;margin:0 auto">${esc(why)}</p>
      <p class="doc-note">Прототип ALPHA8-UX-E сосредоточен на визуальной системе оболочки и Щитовой. Функциональные модули Alpha 9–11 не имитируются.</p>
    </div>`;
  }

  // ---------- Диспетчер ----------
  function render(module, ctx) {
    switch (module) {
      case 'panel': return cabinetBoard(ctx);
      case 'library': return library(ctx, false);
      case 'documentation': return documentation(ctx);
      case 'uikit': return uikit(ctx);
      case 'points': return placeholder('Электроточки', 'Модуль появится после согласования модели данных (Alpha 9). В UX-C он был схематичным макетом.');
      case 'model3d': return placeholder('3D-модель', 'Требует ADR и отдельного PoC 3D-ядра; в прототипе не имитируется.');
      case 'routing': return placeholder('Трассировка', 'Модуль появится после стабилизации Щитовой (Alpha 10).');
      case 'schematics': return placeholder('Электрические схемы', 'Модуль появится после согласования однолинейных схем (Alpha 10).');
      default: return placeholder(module, 'Представление не задано.');
    }
  }

  function toolbar(module, ctx) {
    const title = { panel: 'Щитовая', library: 'Библиотека оборудования', documentation: 'Документация', uikit: 'UI-кит · дизайн-система', points: 'Электроточки', model3d: '3D-модель', routing: 'Трассировка', schematics: 'Электрические схемы' }[module] || module;
    const zoomBlock = module === 'panel' ? `
      <span class="tool-sep"></span>
      <span class="tool-group">
        <button class="tool-btn icon-only" data-zoom="out" data-tip="Уменьшить" aria-label="Уменьшить">${Icons.get('minus', 14)}</button>
        <button class="tool-btn zoom-val" data-zoom="reset" data-tip="Сбросить масштаб">${Math.round(ctx.zoom * 100)}%</button>
        <button class="tool-btn icon-only" data-zoom="in" data-tip="Увеличить" aria-label="Увеличить">${Icons.get('plus', 14)}</button>
        <button class="tool-btn icon-only" data-fit data-tip="По ширине">${Icons.get('fit', 14)}</button>
      </span>
      <span class="tool-sep"></span>
      <span class="tool-group">
        <button class="tool-btn icon-only ${ctx.layers.grid ? 'active' : ''}" data-layer-toggle="grid" data-tip="Сетка полотна" aria-pressed="${ctx.layers.grid}">${Icons.get('grid', 14)}</button>
        <button class="tool-btn icon-only ${ctx.layers.guides ? 'active' : ''}" data-layer-toggle="guides" data-tip="Направляющие" aria-pressed="${ctx.layers.guides}">${Icons.get('guide', 14)}</button>
        <button class="tool-btn icon-only ${ctx.layers.rulers ? 'active' : ''}" data-layer-toggle="rulers" data-tip="Линейки" aria-pressed="${ctx.layers.rulers}">${Icons.get('ruler', 14)}</button>
      </span>` : '';
    const cabSelect = module === 'panel' || module === 'documentation' ? `
      <select class="tool-select" data-cabinet-select aria-label="Шкаф">
        ${Object.values(Data.CABINETS).map(c => `<option value="${c.id}" ${ctx.cabinetId === c.id ? 'selected' : ''}>${esc(c.name)} · ${esc(c.note)}</option>`).join('')}
      </select>` : '';
    const counts = module === 'panel' ? (() => {
      const cab = Data.CABINETS[ctx.cabinetId] || Data.CABINETS.sha120;
      return `<span class="tool-count">${cabinetUsed(cab)}/${cabinetSlots(cab)} мод. · ${cabinetDevCount(cab)} аппаратов</span>`;
    })() : '';

    return `<h2 class="module-title">${esc(title)}</h2>
      <div class="toolbar-controls">
        ${cabSelect}${counts}
        ${zoomBlock}
        <span class="toolbar-spacer"></span>
        <span class="demo-badge" data-tip="Демонстрационные данные; функции Alpha 9–11 не реализованы">ДЕМО · ALPHA8-UX-E</span>
      </div>`;
  }

  return { render, toolbar, esc, svg, deviceIllustration, findDev, findDevAnywhere, findCircuit, cabinetDevCount, cabinetSlots, cabinetUsed, setLibFilter, PHASE_COLOR };
})();
