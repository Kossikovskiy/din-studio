/* ALPHA8-UX-C · Единая система условных SVG-иконок (без эмодзи и внешних ресурсов). */

const Icons = (() => {
  'use strict';

  const P = {
    panel: '<rect x="2" y="2.5" width="12" height="11" rx="1"/><path d="M2 6h12M2 9.8h12M5.2 4.2v3.6M8 4.2v3.6M10.8 4.2v3.6M5.2 7.6v4M8 7.6v4M10.8 7.6v4"/>',
    points: '<rect x="1.8" y="2.4" width="12.4" height="11.2" rx="1"/><path d="M5.4 2.4v11.2M10.6 2.4v11.2M8 7.8v2.2"/><circle cx="8" cy="6.1" r="1.2"/>',
    model3d: '<path d="M8 1.8 13.2 4.8v6.4L8 14.2 2.8 11.2V4.8L8 1.8Z"/><path d="M2.8 4.8 8 7.8l5.2-3M8 7.8v6.4"/>',
    routing: '<circle cx="3" cy="11.5" r="1.4"/><circle cx="13" cy="4.5" r="1.4"/><path d="M4.2 10.7 6.4 8.2h3.2l2.2-2.6M6.4 8.2v3.2h3.2l2.2-1.3"/>',
    schematics: '<path d="M2 4.2h2.2M6 4.2h2.2M10.2 4.2H14M2 8h3M9 8h5M2 11.8h2.2M6 11.8h4M11.6 11.8H14"/><path d="M4.2 2.2v4M6.2 10.8v2M11.2 2.2v4M8 6.8v2.4"/><circle cx="6.2" cy="11.8" r="1" fill="currentColor" stroke="none"/>',
    documentation: '<path d="M3.2 1.8h6.2l3.4 3.4v9H3.2z"/><path d="M9.4 1.8v3.4h3.4M5.4 8h5.2M5.4 10.4h5.2M5.4 12.6h3.2"/>',
    library: '<rect x="2" y="2" width="5" height="5" rx=".8"/><rect x="9" y="2" width="5" height="5" rx=".8"/><rect x="2" y="9" width="5" height="5" rx=".8"/><rect x="9" y="9" width="5" height="5" rx=".8"/>',
    search: '<circle cx="7" cy="7" r="4.2"/><path d="m10.2 10.2 3.4 3.4"/>',
    command: '<path d="M6 3.2a1.7 1.7 0 1 1 1.7 1.7V11a1.7 1.7 0 1 1-1.7-1.7h4a1.7 1.7 0 1 1-1.7 1.7V4.9A1.7 1.7 0 1 1 10 3.2H6Z"/>',
    focus: '<path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4"/><circle cx="8" cy="8" r="1.4"/>',
    exitFocus: '<path d="M6 2H2v4M10 2h4v4M14 10v4h-4M6 14H2v-4"/><path d="M6 6l4 4M10 6l-4 4"/>',
    chevronLeft: '<path d="m9.8 3.4-4.6 4.6 4.6 4.6"/>',
    chevronRight: '<path d="m6.2 3.4 4.6 4.6-4.6 4.6"/>',
    chevronDown: '<path d="m3.4 6.2 4.6 4.6 4.6-4.6"/>',
    chevronUp: '<path d="m3.4 9.8 4.6-4.6 4.6 4.6"/>',
    tree: '<path d="M3 2.5v11M3 5h4M3 9h4M3 12.8h4"/><rect x="7" y="3.5" width="6" height="3" rx=".6"/><rect x="7" y="7.5" width="6" height="3" rx=".6"/><rect x="7" y="11.3" width="5" height="3" rx=".6"/>',
    inspector: '<rect x="2" y="2.2" width="12" height="11.6" rx="1"/><path d="M9.8 2.2v11.6M4.2 5h3M4.2 8h3M11.6 5h.01M11.6 8h.01"/>',
    layers: '<path d="M8 1.8 13.8 5 8 8.2 2.2 5 8 1.8Z"/><path d="m2.8 8.2 5.2 3 5.2-3M2.8 11.4l5.2 3 5.2-3"/>',
    warning: '<path d="M8 2.2 14.2 13H1.8L8 2.2Z"/><path d="M8 6v3.4"/><circle cx="8" cy="11.2" r=".7" fill="currentColor" stroke="none"/>',
    error: '<circle cx="8" cy="8" r="6"/><path d="m5.8 5.8 4.4 4.4M10.2 5.8l-4.4 4.4"/>',
    info: '<circle cx="8" cy="8" r="6"/><path d="M8 7.2v3.8"/><circle cx="8" cy="5.2" r=".7" fill="currentColor" stroke="none"/>',
    close: '<path d="m4 4 8 8M12 4l-8 8"/>',
    plus: '<path d="M8 3v10M3 8h10"/>',
    minus: '<path d="M3 8h10"/>',
    fit: '<path d="M2.2 5.6V2.2h3.4M10.4 2.2h3.4v3.4M13.8 10.4v3.4h-3.4M5.6 13.8H2.2v-3.4"/><rect x="5" y="5" width="6" height="6" rx=".6"/>',
    dock: '<rect x="2" y="2.2" width="12" height="11.6" rx="1"/><path d="M9.8 2.2v11.6"/><path d="m5.8 6 2 2-2 2"/>',
    float: '<rect x="1.8" y="2.2" width="12.4" height="11.6" rx="1"/><rect x="6.2" y="4.8" width="6.6" height="7.4" rx=".8" fill="currentColor" fill-opacity=".12"/>',
    check: '<path d="m3.2 8.2 3 3 6.6-6.8"/>',
    link: '<path d="M6.6 9.4a2.8 2.8 0 0 0 4 0l1.8-1.8a2.8 2.8 0 0 0-4-4l-1 1"/><path d="M9.4 6.6a2.8 2.8 0 0 0-4 0L3.6 8.4a2.8 2.8 0 0 0 4 4l1-1"/>',
    folder: '<path d="M2 4.2h4.2l1.4 1.6H14v7.2H2z"/>',
    building: '<path d="M3 14V2.6h6.2V14M9.2 6.2H13V14M1.8 14h12.4"/><path d="M5.2 5.2h1.6M5.2 7.8h1.6M5.2 10.4h1.6M11 9h.01M11 11.4h.01"/>',
    floor: '<path d="M2 4.2 8 2l6 2.2-6 2.2L2 4.2ZM2 8l6 2.2L14 8M2 11.8l6 2.2 6-2.2"/>',
    box: '<rect x="2.2" y="2.2" width="11.6" height="11.6" rx="1.2"/><circle cx="8" cy="8" r="3.2"/><path d="M6.8 8h2.4"/>',
    file: '<path d="M3.2 1.8h6.2l3.4 3.4v9H3.2z"/><path d="M9.4 1.8v3.4h3.4"/>',
    grid: '<path d="M2 6h12M2 10h12M6 2v12M10 2v12"/>',
    swap: '<path d="M2.6 5.4h10.8L10.6 2.6M13.4 10.6H2.6l2.8 2.8"/>',
  };

  function get(name, size, cls) {
    const s = size || 16;
    const d = P[name] || P.info;
    return `<svg class="icon ${cls || ''}" width="${s}" height="${s}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  }

  return { get, names: Object.keys(P) };
})();
