// Электротехническая модель PoC: точки, кабельные трассы, спецификация,
// экспорт/импорт отдельного JSON. Чистый модуль (без three/web-ifc), тестируется
// в Node. Все координаты — в миллиметрах, СК IFC (X-восток, Y-север, Z-вверх).
//
// Импортируемые данные считаются НЕДОВЕРЕННЫМИ: всё проверяется на формат,
// конечность чисел, диапазоны, длину строк; длины кабелей пересчитываются из
// геометрии трассы, а не берутся из файла.

import { orthogonalRoute, interStoreyRoute, polylineLength, V } from './geometry-math.mjs';
import {
  LIMITS, ImportError, safeText, isCoordMm, isHeightMm, isValidId,
  isValidIfcGuid, isFiniteNumber,
} from './sanitize.mjs';

export const ELECTRICAL_FORMAT = 'din-studio-electrical';
export const ELECTRICAL_VERSION = 1;

export const POINT_TYPES = {
  socket: { label: 'Розетка', prefix: 'SOCK', defaultHeightMm: 300, color: 0x2f7d32, symbol: 'plug' },
  switch: { label: 'Выключатель', prefix: 'SW', defaultHeightMm: 900, color: 0xe0a100, symbol: 'switch' },
  light: { label: 'Светильник', prefix: 'LGT', defaultHeightMm: 2500, color: 0xf2c200, symbol: 'light' },
  junction: { label: 'Распред. коробка', prefix: 'JB', defaultHeightMm: 2300, color: 0xb03a2e, symbol: 'box' },
  panel: { label: 'Электрощит', prefix: 'PNL', defaultHeightMm: 1600, color: 0x37474f, symbol: 'panel' },
};

export const CABLE_TYPES = new Set(['power', 'lighting']);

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
      modelName: meta.modelName ? safeText(meta.modelName, LIMITS.maxLabelLength) : null,
      schema: meta.schema ? safeText(meta.schema, 40) : null,
      generator: 'din-ifc-viewer-poc',
    },
    counters: {},
    points: [],
    cables: [],
    warnings: [],
  };
}

function maxCounterFor(state, prefix) {
  let max = state.counters?.[prefix] || 0;
  const re = new RegExp('^' + prefix + '-(\\d+)$');
  for (const p of state.points || []) {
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

function cableNumber(id) {
  const m = /^CBL-(\d+)$/.exec(String(id || ''));
  return m ? parseInt(m[1], 10) : 0;
}

// Единый генератор ID кабелей: следующий свободный номер после максимального
// существующего. Используется и авто-расчётом, и ручным созданием в UI, чтобы
// CBL-0001 не выдавался дважды.
export function nextCableId(cables) {
  let max = 0;
  for (const c of cables || []) max = Math.max(max, cableNumber(c?.id));
  return `CBL-${String(max + 1).padStart(4, '0')}`;
}

// Проверка точки, пришедшей извне (импорт) или из UI.
function validatePointInput(data) {
  if (!data || typeof data !== 'object') throw new ImportError('BAD_POINT', 'Электроточка должна быть объектом');
  if (!POINT_TYPES[data.type]) throw new ImportError('BAD_POINT_TYPE', 'Неизвестный тип электроточки: ' + safeText(data.type, 40));
  if (data.id != null && !isValidId(data.id)) throw new ImportError('BAD_POINT_ID', 'Некорректный ID электроточки: ' + safeText(data.id, 64));
  const p = data.position;
  if (!p || !isCoordMm(p.x) || !isCoordMm(p.y) || !isCoordMm(p.z)) {
    throw new ImportError('BAD_COORD', 'Некорректные координаты точки (ожидаются числа в мм, |мм| ≤ ' + LIMITS.maxCoordMm + ')');
  }
  if (!isHeightMm(data.heightFromFloorMm ?? 0)) {
    throw new ImportError('BAD_HEIGHT', 'Некорректная высота от пола: ' + safeText(data.heightFromFloorMm, 32));
  }
  if (data.elementId != null && !(Number.isInteger(data.elementId) && data.elementId > 0)) {
    throw new ImportError('BAD_ELEMENT_REF', 'Некорректная ссылка на элемент модели: ' + safeText(data.elementId, 32));
  }
  return true;
}

function normalizePos(p) {
  if (!p || !isCoordMm(p.x) || !isCoordMm(p.y) || !isCoordMm(p.z)) {
    throw new ImportError('BAD_COORD', 'Некорректные координаты точки (ожидаются числа в мм, |мм| ≤ ' + LIMITS.maxCoordMm + ')');
  }
  return { x: p.x, y: p.y, z: p.z };
}

function sanitizeWall(w) {
  if (!w || typeof w !== 'object') return null;
  const numeric = ['alongMm', 'offsetMm', 'offsetSignedMm', 'distanceToCornerAMm', 'distanceToCornerBMm', 'nearestCornerDistanceMm'];
  const out = {};
  for (const k of numeric) {
    if (w[k] !== undefined) {
      if (!isFiniteNumber(w[k])) throw new ImportError('BAD_WALL_DATA', 'Некорректное значение привязки к стене: ' + k);
      out[k] = w[k];
    }
  }
  if (w.accuracy !== undefined) out.accuracy = w.accuracy === 'exact' ? 'exact' : 'approx';
  if (w.nearestCorner !== undefined) out.nearestCorner = w.nearestCorner === 'A' ? 'A' : 'B';
  if (w.withinLength !== undefined) out.withinLength = !!w.withinLength;
  return out;
}

function sanitizeOrientation(o) {
  if (!o || typeof o !== 'object') return null;
  const nums = ['x', 'y', 'z'];
  if (!nums.every((k) => isFiniteNumber(o[k]))) return null;
  const len = Math.hypot(o.x, o.y, o.z) || 1;
  return { x: o.x / len, y: o.y / len, z: o.z / len };
}

export function addPoint(state, data) {
  validatePointInput(data);
  if (state.points.length >= LIMITS.maxPoints) {
    throw new ImportError('TOO_MANY_POINTS', `Слишком много электроточек (лимит ${LIMITS.maxPoints})`);
  }
  const cfg = pointTypeConfig(data.type);
  const id = data.id || nextId(state, data.type);
  if (!isValidId(id)) throw new ImportError('BAD_POINT_ID', 'Некорректный ID электроточки: ' + safeText(id, 64));
  if (state.points.some((p) => p.id === id)) throw new ImportError('DUPLICATE_ID', 'Дубликат ID электроточки: ' + id);
  const point = {
    id,
    type: data.type,
    label: safeText(data.label ?? cfg.label, LIMITS.maxLabelLength) || cfg.label,
    position: normalizePos(data.position),
    elementId: data.elementId ?? null,
    elementGlobalId: isValidIfcGuid(data.elementGlobalId) ? data.elementGlobalId : null,
    elementCategory: data.elementCategory ? safeText(data.elementCategory, 32) : null,
    storeyId: Number.isInteger(data.storeyId) ? data.storeyId : null,
    storeyName: data.storeyName ? safeText(data.storeyName, LIMITS.maxLabelLength) : null,
    heightFromFloorMm: data.heightFromFloorMm ?? cfg.defaultHeightMm,
    wall: sanitizeWall(data.wall),
    orientation: sanitizeOrientation(data.orientation),
    createdAt: typeof data.createdAt === 'string' ? safeText(data.createdAt, 64) : new Date().toISOString(),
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
  const next = { ...patch };
  if (next.position) next.position = normalizePos(next.position);
  if (next.heightFromFloorMm !== undefined && !isHeightMm(next.heightFromFloorMm)) {
    throw new ImportError('BAD_HEIGHT', 'Некорректная высота от пола');
  }
  if (next.label !== undefined) next.label = safeText(next.label, LIMITS.maxLabelLength);
  if (next.wall !== undefined) next.wall = sanitizeWall(next.wall);
  Object.assign(p, next);
  return p;
}

export function getPoint(state, id) {
  return state.points.find((p) => p.id === id) || null;
}

// ---------------------------------------------------------------------------
// Трассировка
// ---------------------------------------------------------------------------
// Строит простейшие кабельные трассы:
//  - в пределах этажа — ортогональный маршрут на высоте cableHeightMm ОТ ПОЛА;
//  - между этажами — через стояк (вертикальный участок через перекрытие),
//    помечается interStorey/throughSlab;
//  - если отметки этажей неизвестны — участок НЕ строится и попадает в skipped
//    с понятной причиной (неподдерживаемый сценарий не выдаётся за расчёт).
export function buildCables(state, {
  cableHeightMm = 2300, slackPercent = 10, storeyElevations = null,
} = {}) {
  if (!isFiniteNumber(cableHeightMm) || cableHeightMm < 0 || cableHeightMm > LIMITS.maxHeightMm) {
    throw new ImportError('BAD_CABLE_HEIGHT', 'Некорректная высота кабельной трассы');
  }
  if (!isFiniteNumber(slackPercent) || slackPercent < 0 || slackPercent > 100) {
    throw new ImportError('BAD_SLACK', 'Некорректный запас кабеля (0…100%)');
  }
  const elev = storeyElevations || {};
  const floorOf = (p) => {
    if (p.storeyId == null) return 0;
    const v = elev[p.storeyId];
    return isFiniteNumber(v) ? v : null;
  };

  const panel = state.points.find((p) => p.type === 'panel');
  const junctions = state.points.filter((p) => p.type === 'junction');
  const cables = [];
  const skipped = [];
  // Ручные кабели не пересчитываются: они сохраняются как есть, а авто-расчёт
  // не создаёт дубликат для уже подключённой пары точек.
  const manualCables = (Array.isArray(state.cables) ? state.cables : []).filter((c) => c?.manual === true);
  const manualPairs = new Set();
  for (const c of manualCables) {
    manualPairs.add(`${c.fromId}\u0000${c.toId}`);
    manualPairs.add(`${c.toId}\u0000${c.fromId}`);
  }
  // Нумерация продолжает максимальный ручной ID — без коллизий CBL-0001.
  let n = manualCables.reduce((max, c) => Math.max(max, cableNumber(c.id)), 0);

  const addCable = (from, to, kind) => {
    if (manualPairs.has(`${from.id}\u0000${to.id}`)) return;
    const floorA = floorOf(from);
    const floorB = floorOf(to);
    const sameStorey = from.storeyId === to.storeyId;
    let route;
    let interStorey = false;
    let riserMm = 0;
    if (sameStorey || (floorA != null && floorB != null && floorA === floorB)) {
      if (floorA == null) {
        // Отметка этажа неизвестна: нельзя корректно задать высоту трассы.
        skipped.push({ fromId: from.id, toId: to.id, reason: 'UNKNOWN_STOREY_ELEVATION' });
        return;
      }
      route = orthogonalRoute(from.position, to.position, floorA + cableHeightMm);
    } else if (floorA == null || floorB == null) {
      skipped.push({ fromId: from.id, toId: to.id, reason: 'UNKNOWN_STOREY_ELEVATION' });
      return;
    } else {
      interStorey = true;
      route = interStoreyRoute(from.position, to.position, { fromFloorMm: floorA, toFloorMm: floorB, cableHeightMm });
      riserMm = Math.round(route.riserMm);
    }
    const lengthMm = Math.round(route.lengthMm);
    const withSlackMm = Math.round(lengthMm * (1 + slackPercent / 100));
    cables.push({
      id: `CBL-${String(++n).padStart(4, '0')}`,
      fromId: from.id,
      toId: to.id,
      type: kind,
      interStorey,
      throughSlab: interStorey,
      riserMm,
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

  if (manualCables.length + cables.length > LIMITS.maxCables) {
    throw new ImportError('TOO_MANY_CABLES', `Слишком много кабельных участков (лимит ${LIMITS.maxCables})`);
  }

  state.cables = [...manualCables, ...cables];
  state.routing = { skipped, cableHeightMm, slackPercent };
  return state.cables;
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
    interStorey: !!c.interStorey, riserMm: c.riserMm || 0,
  }));
  const interStoreyCables = cables.filter((c) => c.interStorey);
  const totalCableMm = cables.reduce((s, c) => s + c.lengthMm, 0);
  const totalCableWithSlackMm = cables.reduce((s, c) => s + c.withSlackMm, 0);
  return {
    points: Object.values(pointsByType).filter((x) => x.count > 0),
    allPointTypes: Object.values(pointsByType),
    cables,
    skipped: state.routing?.skipped || [],
    totals: {
      points: totalPoints,
      cables: cables.length,
      cableLengthMm: totalCableMm,
      cableLengthWithSlackMm: totalCableWithSlackMm,
      interStoreyCables: interStoreyCables.length,
      interStoreyLengthMm: interStoreyCables.reduce((s, c) => s + c.lengthMm, 0),
      skippedCables: (state.routing?.skipped || []).length,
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
    cables: state.cables.map((c) => ({
      id: c.id, fromId: c.fromId, toId: c.toId, type: c.type,
      interStorey: !!c.interStorey, throughSlab: !!c.throughSlab, riserMm: c.riserMm || 0,
      lengthMm: c.lengthMm, slackPercent: c.slackPercent, withSlackMm: c.withSlackMm,
      waypoints: c.waypoints.map((w) => ({ x: w.x, y: w.y, z: w.z })),
      manual: c.manual === true,
    })),
  };
}

function validateCable(c, pointsById) {
  if (!c || typeof c !== 'object') throw new ImportError('BAD_CABLE', 'Кабельный участок должен быть объектом');
  if (!isValidId(c.id)) throw new ImportError('BAD_CABLE_ID', 'Некорректный ID кабеля: ' + safeText(c.id, 64));
  if (!pointsById.has(c.fromId) || !pointsById.has(c.toId)) {
    throw new ImportError('BAD_CABLE_REF', 'Кабель ссылается на несуществующую точку: ' + safeText(c.id, 64));
  }
  if (!CABLE_TYPES.has(c.type)) throw new ImportError('BAD_CABLE_TYPE', 'Неизвестный тип кабеля: ' + safeText(c.type, 32));
  if (!Array.isArray(c.waypoints) || c.waypoints.length < 2) {
    throw new ImportError('BAD_CABLE_PATH', 'У кабеля нет корректной трассы: ' + safeText(c.id, 64));
  }
  if (c.waypoints.length > LIMITS.maxWaypoints) {
    throw new ImportError('BAD_CABLE_PATH', 'Слишком длинная трасса кабеля: ' + safeText(c.id, 64));
  }
  for (const w of c.waypoints) {
    if (!w || !isCoordMm(w.x) || !isCoordMm(w.y) || !isCoordMm(w.z)) {
      throw new ImportError('BAD_CABLE_PATH', 'Некорректная точка трассы кабеля: ' + safeText(c.id, 64));
    }
  }
  const slack = c.slackPercent ?? 0;
  if (!isFiniteNumber(slack) || slack < 0 || slack > 100) {
    throw new ImportError('BAD_SLACK', 'Некорректный запас кабеля: ' + safeText(c.id, 64));
  }
  // Длины НЕ берём из файла: пересчитываем из геометрии трассы.
  const lengthMm = Math.round(polylineLength(c.waypoints));
  return {
    id: c.id, fromId: c.fromId, toId: c.toId, type: c.type,
    interStorey: !!c.interStorey, throughSlab: !!c.throughSlab,
    riserMm: isFiniteNumber(c.riserMm) && c.riserMm >= 0 ? c.riserMm : 0,
    lengthMm, slackPercent: slack,
    withSlackMm: Math.round(lengthMm * (1 + slack / 100)),
    waypoints: c.waypoints.map((w) => ({ x: w.x, y: w.y, z: w.z })),
    manual: c.manual === true,
  };
}

export function importElectricalData(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    throw new ImportError('BAD_ROOT', 'Пустые или некорректные данные');
  }
  if (obj.format !== ELECTRICAL_FORMAT) {
    throw new ImportError('BAD_FORMAT', 'Неверный формат данных: ' + safeText(obj.format, 64));
  }
  if (obj.units !== 'mm') throw new ImportError('BAD_UNITS', 'Ожидаются единицы «mm», получено: ' + safeText(obj.units, 32));
  if (!Array.isArray(obj.points)) throw new ImportError('BAD_POINTS', 'Нет массива points');
  if (obj.points.length > LIMITS.maxPoints) {
    throw new ImportError('TOO_MANY_POINTS', `Слишком много электроточек (лимит ${LIMITS.maxPoints})`);
  }
  if (obj.cables != null && !Array.isArray(obj.cables)) throw new ImportError('BAD_CABLES', 'Поле cables должно быть массивом');
  if ((obj.cables?.length || 0) > LIMITS.maxCables) {
    throw new ImportError('TOO_MANY_CABLES', `Слишком много кабелей (лимит ${LIMITS.maxCables})`);
  }

  const state = createElectricalState(obj.meta || {});
  state.coordinateSystem = typeof obj.coordinateSystem === 'string' && obj.coordinateSystem.length <= 200
    ? obj.coordinateSystem : state.coordinateSystem;
  state.counters = {};
  const seen = new Set();
  for (const p of obj.points) {
    if (!p || typeof p !== 'object') throw new ImportError('BAD_POINT', 'Электроточка должна быть объектом');
    if (!POINT_TYPES[p.type]) throw new ImportError('BAD_POINT_TYPE', 'Неизвестный тип точки: ' + safeText(p.type, 40));
    if (!isValidId(p.id)) throw new ImportError('BAD_POINT_ID', 'Некорректный ID точки: ' + safeText(p.id, 64));
    if (seen.has(p.id)) throw new ImportError('DUPLICATE_ID', 'Дубликат ID: ' + p.id);
    seen.add(p.id);
    const position = normalizePos(p.position);
    const height = p.heightFromFloorMm ?? POINT_TYPES[p.type].defaultHeightMm;
    if (!isHeightMm(height)) throw new ImportError('BAD_HEIGHT', 'Некорректная высота от пола у ' + p.id);
    if (p.elementId != null && !(Number.isInteger(p.elementId) && p.elementId > 0)) {
      throw new ImportError('BAD_ELEMENT_REF', 'Некорректная ссылка на элемент у ' + p.id);
    }
    state.points.push({
      id: p.id,
      type: p.type,
      label: safeText(p.label ?? POINT_TYPES[p.type].label, LIMITS.maxLabelLength) || POINT_TYPES[p.type].label,
      position,
      elementId: p.elementId ?? null,
      elementGlobalId: isValidIfcGuid(p.elementGlobalId) ? p.elementGlobalId : null,
      elementCategory: p.elementCategory ? safeText(p.elementCategory, 32) : null,
      storeyId: Number.isInteger(p.storeyId) ? p.storeyId : null,
      storeyName: p.storeyName ? safeText(p.storeyName, LIMITS.maxLabelLength) : null,
      heightFromFloorMm: height,
      wall: sanitizeWall(p.wall),
      orientation: sanitizeOrientation(p.orientation),
      createdAt: typeof p.createdAt === 'string' ? safeText(p.createdAt, 64) : null,
    });
  }
  const pointsById = new Map(state.points.map((p) => [p.id, p]));
  state.cables = (obj.cables || []).map((c) => validateCable(c, pointsById));

  // Восстановить счётчики, если отсутствуют/некорректны.
  for (const key of Object.keys(POINT_TYPES)) {
    const prefix = POINT_TYPES[key].prefix;
    const v = obj.counters?.[prefix];
    state.counters[prefix] = isFiniteNumber(v) && v >= 0 && v <= 1e6 ? Math.floor(v) : maxCounterFor(state, prefix);
  }
  return state;
}

export { polylineLength };
