/* ALPHA8-UX-E · Единая система условных SVG-иконок.
   Сетка 16×16, обводка 1.5, скруглённые окончания. Без эмодзи и внешних ресурсов. */

const Icons = (() => {
  'use strict';

  const P = {
    // Модули
    cabinet: '<rect x="2.5" y="1.8" width="11" height="12.4" rx="1"/><path d="M2.5 5.4h11M2.5 9.2h11M5.5 3.6h.01M5.5 7.3h.01M5.5 11h.01"/>',
    points: '<rect x="1.8" y="2.4" width="12.4" height="11.2" rx="1"/><path d="M5.4 2.4v11.2M10.6 2.4v11.2"/><circle cx="8" cy="6.1" r="1.2"/>',
    model3d: '<path d="M8 1.8 13.2 4.8v6.4L8 14.2 2.8 11.2V4.8L8 1.8Z"/><path d="M2.8 4.8 8 7.8l5.2-3M8 7.8v6.4"/>',
    routing: '<circle cx="3" cy="11.5" r="1.4"/><circle cx="13" cy="4.5" r="1.4"/><path d="M4.2 10.7 6.4 8.2h3.2l2.2-2.6"/>',
    schematics: '<path d="M2 4.2h2.2M6 4.2h2.2M10.2 4.2H14M2 8h3M9 8h5M2 11.8h2.2M6 11.8h4M11.6 11.8H14"/><path d="M4.2 2.2v4M6.2 10.8v2M11.2 2.2v4M8 6.8v2.4"/>',
    documentation: '<path d="M3.2 1.8h6.2l3.4 3.4v9H3.2z"/><path d="M9.4 1.8v3.4h3.4M5.4 8h5.2M5.4 10.4h5.2M5.4 12.6h3.2"/>',
    library: '<rect x="2" y="2" width="5" height="5" rx=".8"/><rect x="9" y="2" width="5" height="5" rx=".8"/><rect x="2" y="9" width="5" height="5" rx=".8"/><rect x="9" y="9" width="5" height="5" rx=".8"/>',
    uikit: '<rect x="1.8" y="1.8" width="5.4" height="5.4" rx="1"/><circle cx="11.2" cy="4.5" r="2.7"/><path d="M1.8 11.2h5.4M4.5 8.5v5.4"/><path d="M9.9 9.9h4.3v4.3H9.9z"/>',
    // Навигация и действия
    search: '<circle cx="7" cy="7" r="4.2"/><path d="m10.2 10.2 3.4 3.4"/>',
    focus: '<path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4"/><circle cx="8" cy="8" r="1.4"/>',
    exitFocus: '<path d="M6 2H2v4M10 2h4v4M14 10v4h-4M6 14H2v-4"/><path d="m6 6 4 4M10 6l-4 4"/>',
    chevronLeft: '<path d="m9.8 3.4-4.6 4.6 4.6 4.6"/>',
    chevronRight: '<path d="m6.2 3.4 4.6 4.6-4.6 4.6"/>',
    chevronDown: '<path d="m3.4 6.2 4.6 4.6 4.6-4.6"/>',
    chevronUp: '<path d="m3.4 9.8 4.6-4.6 4.6 4.6"/>',
    tree: '<path d="M3 2.5v11M3 5h4M3 9h4M3 12.8h4"/><rect x="7" y="3.5" width="6" height="3" rx=".6"/><rect x="7" y="7.5" width="6" height="3" rx=".6"/><rect x="7" y="11.3" width="5" height="3" rx=".6"/>',
    inspector: '<rect x="2" y="2.2" width="12" height="11.6" rx="1"/><path d="M9.8 2.2v11.6M4.2 5h3M4.2 8h3"/>',
    layers: '<path d="M8 1.8 13.8 5 8 8.2 2.2 5 8 1.8Z"/><path d="m2.8 8.2 5.2 3 5.2-3M2.8 11.4l5.2 3 5.2-3"/>',
    warning: '<path d="M8 2.2 14.2 13H1.8L8 2.2Z"/><path d="M8 6v3.4"/><circle cx="8" cy="11.2" r=".7" fill="currentColor" stroke="none"/>',
    error: '<circle cx="8" cy="8" r="6"/><path d="m5.8 5.8 4.4 4.4M10.2 5.8l-4.4 4.4"/>',
    info: '<circle cx="8" cy="8" r="6"/><path d="M8 7.2v3.8"/><circle cx="8" cy="5.2" r=".7" fill="currentColor" stroke="none"/>',
    close: '<path d="m4 4 8 8M12 4l-8 8"/>',
    plus: '<path d="M8 3v10M3 8h10"/>',
    minus: '<path d="M3 8h10"/>',
    fit: '<path d="M2.2 5.6V2.2h3.4M10.4 2.2h3.4v3.4M13.8 10.4v3.4h-3.4M5.6 13.8H2.2v-3.4"/><rect x="5" y="5" width="6" height="6" rx=".6"/>',
    check: '<path d="m3.2 8.2 3 3 6.6-6.8"/>',
    link: '<path d="M6.6 9.4a2.8 2.8 0 0 0 4 0l1.8-1.8a2.8 2.8 0 0 0-4-4l-1 1"/><path d="M9.4 6.6a2.8 2.8 0 0 0-4 0L3.6 8.4a2.8 2.8 0 0 0 4 4l1-1"/>',
    folder: '<path d="M2 4.2h4.2l1.4 1.6H14v7.2H2z"/>',
    file: '<path d="M3.2 1.8h6.2l3.4 3.4v9H3.2z"/><path d="M9.4 1.8v3.4h3.4"/>',
    grid: '<path d="M2 6h12M2 10h12M6 2v12M10 2v12"/>',
    swap: '<path d="M2.6 5.4h10.8L10.6 2.6M13.4 10.6H2.6l2.8 2.8"/>',
    // Новые для UX-E
    theme: '<circle cx="8" cy="8" r="5.6"/><path d="M8 2.4v11.2" /><path d="M8 2.4a5.6 5.6 0 0 1 0 11.2" fill="currentColor" stroke="none"/>',
    density: '<path d="M2.5 3.5h11M2.5 8h11M2.5 12.5h11"/><circle cx="5" cy="3.5" r="1.2" fill="currentColor" stroke="none"/><circle cx="9" cy="8" r="1.2" fill="currentColor" stroke="none"/><circle cx="6" cy="12.5" r="1.2" fill="currentColor" stroke="none"/>',
    guide: '<path d="M3 1.8v12.4M13 1.8v12.4M3 5h10M3 11h10"/><path d="M8 1.8v12.4" stroke-dasharray="1.6 2"/>',
    ruler: '<rect x="1.6" y="5.4" width="12.8" height="5.2" rx=".8"/><path d="M4.4 5.4v2M7.2 5.4v2.8M10 5.4v2M12.8 5.4v2"/>',
    filter: '<path d="M2.4 3h11.2L9.4 8v4.6L6.6 14V8L2.4 3Z"/>',
    image: '<rect x="1.8" y="2.6" width="12.4" height="10.8" rx="1"/><circle cx="5.4" cy="6.2" r="1.2"/><path d="m2.6 12.4 3.6-3.4 2.6 2.4 2.4-2.8 3.2 3.8"/>',
    bolt: '<path d="M9.2 1.8 3.6 9h4l-1.2 5.2L12.4 7h-4l.8-5.2Z"/>',
    wire: '<path d="M2 12c3.6 0 3.6-8 7-8s3.4 8 5 8"/><circle cx="2" cy="12" r="1.1" fill="currentColor" stroke="none"/><circle cx="14" cy="12" r="1.1" fill="currentColor" stroke="none"/>',
    duct: '<rect x="1.8" y="4" width="12.4" height="8" rx="1"/><path d="M4.4 4v8M7 4v8M9.6 4v8M12.2 4v8"/>',
    settings: '<circle cx="8" cy="8" r="2.2"/><path d="M8 1.8v2M8 12.2v2M1.8 8h2M12.2 8h2M3.6 3.6l1.4 1.4M11 11l1.4 1.4M12.4 3.6 11 5M5 11l-1.4 1.4"/>',
    zoomIn: '<circle cx="7" cy="7" r="4.6"/><path d="m10.4 10.4 3.4 3.4M7 5v4M5 7h4"/>',
    zoomOut: '<circle cx="7" cy="7" r="4.6"/><path d="m10.4 10.4 3.4 3.4M5 7h4"/>',
    module: '<rect x="4.6" y="2.2" width="6.8" height="11.6" rx="1"/><path d="M6.6 4.6h2.8M6.6 7h2.8"/><circle cx="8" cy="10.6" r="1"/>',
    eye: '<path d="M1.8 8S4.4 3.6 8 3.6 14.2 8 14.2 8 11.6 12.4 8 12.4 1.8 8 1.8 Z"/><circle cx="8" cy="8" r="1.8"/>',
    copy: '<rect x="5.4" y="5.4" width="8.4" height="8.4" rx="1"/><path d="M10.6 5.4V3.8a1.6 1.6 0 0 0-1.6-1.6H3.8a1.6 1.6 0 0 0-1.6 1.6V9a1.6 1.6 0 0 0 1.6 1.6h1.6"/>',
    trash: '<path d="M2.8 4.2h10.4M6.4 2.2h3.2M4.4 4.2l.7 9.4h5.8l.7-9.4M6.6 6.6v4.6M9.4 6.6v4.6"/>',
    pencil: '<path d="m11.2 2.6 2.2 2.2-8.6 8.6-3 .8.8-3 8.6-8.6Z"/>',
  };

  function get(name, size, cls) {
    const s = size || 16;
    const d = P[name] || P.info;
    return `<svg class="icon ${cls || ''}" width="${s}" height="${s}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  }

  return { get, names: Object.keys(P) };
})();
