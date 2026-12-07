// Электротехническая модель PoC: точки, кабельные трассы, спецификация,
// экспорт/импорт отдельного JSON. Чистый модуль (без three/web-ifc), тестируется
// в Node. Все координаты — в миллиметрах, СК IFC (X-восток, Y-север, Z-вверх).

import { orthogonalRoute, polylineLength, V } from './geometry-math.mjs';

export const ELECTRICAL_FORMAT = 'din-studio-electrical';
export const ELECTRICAL_VERSION = 1;

export const POINT_TYPES = {
  socket: { label: 'Розетка', prefix: 'SOCK', defaultHeightMm: 300, color: 0x2f7d32, symbol: 'plug' },
  switch: { label: 'Выключатель', prefix: 'SW', defaultHeightMm: 900, color: 0xe0a100, symbol: 'switch' },
  light: { label: 'Светильник', prefix: 'LGT', defaultHeightMm: 2500, color: 0xf2c200, symbol: 'light' },
  junction: { label: 'Распред. коробка', prefix: 'JB', defaultHeightMm: 2300, color: 0xb03a2e, symbol: 'box' },
  panel: { label: 'Электрощит', prefix: 'PNL', defaultHeightMm: 1600, color: 0x37474f, symbol: 'panel' },
};

export function pointTypeConfig(type) {
  const cfg = POINT_TYPES[type];
  if (!cfg) throw new Error('Неизвестный тип электроточки: ' + type);
  return cfg;
}

// Электрощит один на уровень; к нему/коробкам подключаются остальные точки.
export function createElectricalState(meta = {}) {
  return {
    format: ELECTRICAL_FORMAT,
    version: ELECTRICAL_VERSION,
    units: 'mm',
    coordinateSystem: 'IFC (X-east, Y-north, Z-up), millimetres',
    meta: {
      modelName: meta.modelName || null,
      schema: meta.schema || null,
      generator: 'din-ifc-viewer-poc',
      ...meta,
    },
    counters: {},
    points: [],
    cables: [],
  };
}

function maxCounterFor(state, prefix) {
  let max = state.counters?.[prefix] || 0;
  const re = new RegExp('^' + prefix + '-(\\d+)$');
  for (const p of state.points) {
    const m = re.exec(p.id);
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return max;
}

export function nextId(state, type) {
  const { prefix } = pointTypeConfig(type);
  const n = maxCounterFor(state, prefix) + 1;
  state.counters = state.counters || {};
  state.counters[prefix] = n;
  return `${prefix}-${String(n).padStart(4, '0')}`;
}

export function addPoint(state, data) {
  const cfg = pointTypeConfig(data.type);
  const id = data.id || nextId(state, data.type);
  if (state.points.some((p) => p.id === id)) throw new Error('Дубликат ID электроточки: ' + id);
  const point = {
    id,
    type: data.type,
    label: data.label || cfg.label,
    position: normalizePos(data.position),
    elementId: data.elementId ?? null,
    elementGlobalId: data.elementGlobalId ?? null,
    elementCategory: data.elementCategory ?? null,
    storeyId: data.storeyId ?? null,
    storeyName: data.storeyName ?? null,
    heightFromFloorMm: data.heightFromFloorMm ?? cfg.defaultHeightMm,
    wall: data.wall ? sanitizeWall(data.wall) : null,
    orientation: data.orientation ? { ...data.orientation } : null,
    createdAt: data.createdAt || new Date().toISOString(),
  };
  state.points.push(point);
  return point;
}

export function removePoint(state, id) {
  const i = state.points.findIndex((p) => p.id === id);
  if (i >= 0) state.points.splice(i, 1);
  state.cables = state.cables.filter((c) => c.fromId !== id && c.toId !== id);
  return i >= 0;
}

export function updatePoint(state, id, patch) {
  const p = state.points.find((x) => x.id === id);
  if (!p) return null;
  if (patch.position) patch.position = normalizePos(patch.position);
  Object.assign(p, patch);
  return p;
}

export function getPoint(state, id) {
  return state.points.find((p) => p.id === id) || null;
}

function normalizePos(p) {
  if (!p || [p.x, p.y, p.z].some((v) => typeof v !== 'number' || !Number.isFinite(v))) {
    throw new Error('Некорректные координаты точки (ожидаются числа x,y,z в мм)');
  }
  return { x: p.x, y: p.y, z: p.z };
}

function sanitizeWall(w) {
  const keys = ['axis', 'alongMm', 'offsetMm', 'distanceToCornerAMm', 'distanceToCornerBMm', 'nearestCorner', 'nearestCornerDistanceMm'];
  const out = {};
  for (const k of keys) if (w[k] !== undefined) out[k] = w[k];
  return out;
}

// Построить простейшие кабельные трассы: каждая точка подключается к ближайшей
// распределительной коробке (если есть), иначе к электрощиту; коробки — к щиту.
export function buildCables(state, { cableHeightMm = 2300, slackPercent = 10 } = {}) {
  const panel = state.points.find((p) => p.type === 'panel');
  const junctions = state.points.filter((p) => p.type === 'junction');
  const cables = [];
  let n = 0;
  const addCable = (from, to, kind) => {
    const route = orthogonalRoute(from.position, to.position, cableHeightMm);
    const lengthMm = Math.round(route.lengthMm);
    const withSlackMm = Math.round(lengthMm * (1 + slackPercent / 100));
    cables.push({
      id: `CBL-${String(++n).padStart(4, '0')}`,
      fromId: from.id,
      toId: to.id,
      type: kind,
      lengthMm,
      slackPercent,
      withSlackMm,
      waypoints: route.waypoints,
    });
  };

  const nearest = (p, candidates) => {
    let best = null, bd = Infinity;
    for (const c of candidates) {
      if (c.id === p.id) continue;
      const d = V.dist2d(p.position, c.position);
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  };

  // 1) коробки -> щит (или друг к другу, если щита нет)
  for (const jb of junctions) {
    const target = panel || nearest(jb, junctions);
    if (target) addCable(jb, target, 'power');
  }
  // 2) остальные точки -> ближайшая коробка, иначе щит
  for (const p of state.points) {
    if (p.type === 'panel' || p.type === 'junction') continue;
    const target = nearest(p, junctions) || panel;
    if (target) addCable(p, target, p.type === 'light' ? 'lighting' : 'power');
  }

  state.cables = cables;
  return cables;
}

// Предварительная спецификация: количество точек по типам, кабели, итоги.
export function computeSpecification(state) {
  const pointsByType = {};
  for (const key of Object.keys(POINT_TYPES)) pointsByType[key] = { type: key, label: POINT_TYPES[key].label, count: 0 };
  let totalPoints = 0;
  for (const p of state.points) {
    if (!pointsByType[p.type]) pointsByType[p.type] = { type: p.type, label: p.type, count: 0 };
    pointsByType[p.type].count++;
    totalPoints++;
  }
  const cables = state.cables.map((c) => ({
    id: c.id, fromId: c.fromId, toId: c.toId, type: c.type,
    lengthMm: c.lengthMm, withSlackMm: c.withSlackMm,
  }));
  const totalCableMm = cables.reduce((s, c) => s + c.lengthMm, 0);
  const totalCableWithSlackMm = cables.reduce((s, c) => s + c.withSlackMm, 0);
  return {
    points: Object.values(pointsByType).filter((x) => x.count > 0),
    allPointTypes: Object.values(pointsByType),
    cables,
    totals: {
      points: totalPoints,
      cables: cables.length,
      cableLengthMm: totalCableMm,
      cableLengthWithSlackMm: totalCableWithSlackMm,
    },
  };
}

// ---------- Экспорт / импорт отдельного JSON ---------------------------------
export function exportElectricalData(state) {
  return {
    format: ELECTRICAL_FORMAT,
    version: ELECTRICAL_VERSION,
    units: 'mm',
    coordinateSystem: state.coordinateSystem,
    meta: { ...state.meta },
    counters: { ...state.counters },
    points: state.points.map((p) => ({
      id: p.id, type: p.type, label: p.label,
      position: { x: p.position.x, y: p.position.y, z: p.position.z },
      elementId: p.elementId, elementGlobalId: p.elementGlobalId, elementCategory: p.elementCategory,
      storeyId: p.storeyId, storeyName: p.storeyName,
      heightFromFloorMm: p.heightFromFloorMm,
      wall: p.wall ? { ...p.wall } : null,
      orientation: p.orientation ? { ...p.orientation } : null,
      createdAt: p.createdAt,
    })),
    cables: state.cables.map((c) => ({ ...c, waypoints: c.waypoints.map((w) => ({ ...w })) })),
  };
}

export function importElectricalData(obj) {
  if (!obj || typeof obj !== 'object') throw new Error('Пустые данные');
  if (obj.format !== ELECTRICAL_FORMAT) throw new Error('Неверный формат данных: ' + obj.format);
  if (obj.units !== 'mm') throw new Error('Ожидаются единицы «mm», получено: ' + obj.units);
  if (!Array.isArray(obj.points)) throw new Error('Нет массива points');
  const state = createElectricalState(obj.meta || {});
  state.coordinateSystem = obj.coordinateSystem || state.coordinateSystem;
  state.counters = { ...(obj.counters || {}) };
  const seen = new Set();
  for (const p of obj.points) {
    if (!POINT_TYPES[p.type]) throw new Error('Неизвестный тип точки: ' + p.type);
    if (seen.has(p.id)) throw new Error('Дубликат ID: ' + p.id);
    seen.add(p.id);
    state.points.push({
      id: p.id, type: p.type, label: p.label || POINT_TYPES[p.type].label,
      position: normalizePos(p.position),
      elementId: p.elementId ?? null, elementGlobalId: p.elementGlobalId ?? null, elementCategory: p.elementCategory ?? null,
      storeyId: p.storeyId ?? null, storeyName: p.storeyName ?? null,
      heightFromFloorMm: p.heightFromFloorMm ?? POINT_TYPES[p.type].defaultHeightMm,
      wall: p.wall ? sanitizeWall(p.wall) : null,
      orientation: p.orientation ? { ...p.orientation } : null,
      createdAt: p.createdAt || null,
    });
  }
  state.cables = Array.isArray(obj.cables) ? obj.cables.map((c) => ({ ...c, waypoints: (c.waypoints || []).map((w) => ({ ...w })) })) : [];
  // пересчитать счётчики, если отсутствуют
  for (const key of Object.keys(POINT_TYPES)) {
    const prefix = POINT_TYPES[key].prefix;
    if (!state.counters[prefix]) state.counters[prefix] = maxCounterFor(state, prefix);
  }
  return state;
}

export { polylineLength };
