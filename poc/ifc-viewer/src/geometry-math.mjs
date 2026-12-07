// Общая геометрия и преобразование координат.
// Единицы: вся «инженерная» геометрия — в миллиметрах, СК модели — IFC (X-восток,
// Y-север, Z-вверх). Рендерер Three.js работает в метрах и Y-вверх; связь задаётся
// двумя функциями ниже. Чистый модуль без зависимостей — тестируется в Node.

export const MM_PER_M = 1000;

// IFC(mm, Z-up) -> Three(м, Y-up). Совпадает с преобразованием, которое
// применяет web-ifc при выдаче геометрии (поворот -90° вокруг X и масштаб).
export function ifcToGraphics(p) {
  return { x: p.x / MM_PER_M, y: p.z / MM_PER_M, z: -p.y / MM_PER_M };
}

// Three(м, Y-up) -> IFC(mm, Z-up)
export function graphicsToIfc(g) {
  return { x: g.x * MM_PER_M, y: -g.z * MM_PER_M, z: g.y * MM_PER_M };
}

export const V = {
  sub: (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z }),
  add: (a, b) => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z }),
  scale: (a, s) => ({ x: a.x * s, y: a.y * s, z: a.z * s }),
  len: (a) => Math.hypot(a.x, a.y, a.z),
  len2d: (a) => Math.hypot(a.x, a.y),
  dist: (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z),
  dist2d: (a, b) => Math.hypot(a.x - b.x, a.y - b.y),
};

// Габаритный параллелепипед по массиву точек.
export function computeBbox(points) {
  const min = { x: Infinity, y: Infinity, z: Infinity };
  const max = { x: -Infinity, y: -Infinity, z: -Infinity };
  for (const p of points) {
    if (p.x < min.x) min.x = p.x; if (p.x > max.x) max.x = p.x;
    if (p.y < min.y) min.y = p.y; if (p.y > max.y) max.y = p.y;
    if (p.z < min.z) min.z = p.z; if (p.z > max.z) max.z = p.z;
  }
  const dims = { x: max.x - min.x, y: max.y - min.y, z: max.z - min.z };
  const center = { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2, z: (min.z + max.z) / 2 };
  return { min, max, dims, center };
}

// Плоскостная (в плане) геометрия стены/перекрытия по её bbox в IFC(mm).
// Возвращает ось длины, центр линии, концевые точки (углы) и толщину.
// Ограничение: корректно для стен, выровненных по осям X/Y (типичный случай).
export function wallPlan(bbox) {
  const { min, max, dims } = bbox;
  const cx = (min.x + max.x) / 2;
  const cy = (min.y + max.y) / 2;
  const axis = dims.x >= dims.y ? 'x' : 'y';
  if (axis === 'x') {
    return {
      axis, lengthMm: dims.x, thicknessMm: dims.y,
      cornerA: { x: min.x, y: cy }, cornerB: { x: max.x, y: cy },
      centerLine: cy, fixedCoord: 'y', zMin: min.z, zMax: max.z,
    };
  }
  return {
    axis, lengthMm: dims.y, thicknessMm: dims.x,
    cornerA: { x: cx, y: min.y }, cornerB: { x: cx, y: max.y },
    centerLine: cx, fixedCoord: 'x', zMin: min.z, zMax: max.z,
  };
}

// Положение точки относительно стены в плане (всё в мм).
//  offsetMm — отклонение от осевой линии (перпендикулярно),
//  alongMm  — координата вдоль оси от cornerA,
//  distanceToCornerA / B — расстояние в плане до соответствующего угла.
export function pointOnWallPlan(point, plan) {
  let along, perp, dA, dB;
  if (plan.axis === 'x') {
    along = point.x - plan.cornerA.x;
    perp = Math.abs(point.y - plan.centerLine);
    dA = Math.hypot(point.x - plan.cornerA.x, point.y - plan.cornerA.y);
    dB = Math.hypot(point.x - plan.cornerB.x, point.y - plan.cornerB.y);
  } else {
    along = point.y - plan.cornerA.y;
    perp = Math.abs(point.x - plan.centerLine);
    dA = Math.hypot(point.x - plan.cornerA.x, point.y - plan.cornerA.y);
    dB = Math.hypot(point.x - plan.cornerB.x, point.y - plan.cornerB.y);
  }
  return {
    offsetMm: perp,
    alongMm: along,
    distanceToCornerAMm: dA,
    distanceToCornerBMm: dB,
    nearestCorner: dA <= dB ? 'A' : 'B',
    nearestCornerDistanceMm: Math.min(dA, dB),
  };
}

// Длина ломаной по массиву точек (мм).
export function polylineLength(points) {
  let s = 0;
  for (let i = 1; i < points.length; i++) s += V.dist(points[i - 1], points[i]);
  return s;
}

// Простейшая ортогональная кабельная трасса между точками A и B (мм):
// вертикальный участок от A до высоты кабеля, два горизонтальных участка
// (сначала по X, затем по Y) на высоте кабеля, вертикальный участок к B.
// Возвращает { waypoints, lengthMm }.
export function orthogonalRoute(a, b, cableHeightMm) {
  const ch = cableHeightMm;
  const wp = [
    { x: a.x, y: a.y, z: a.z },
    { x: a.x, y: a.y, z: ch },
    { x: b.x, y: a.y, z: ch },
    { x: b.x, y: b.y, z: ch },
    { x: b.x, y: b.y, z: b.z },
  ];
  return { waypoints: wp, lengthMm: polylineLength(wp) };
}

// Прямая трасса (для сравнения/варианта «по прямой»).
export function straightRoute(a, b) {
  return { waypoints: [{ ...a }, { ...b }], lengthMm: V.dist(a, b) };
}
