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

// Плоскостная (в плане) геометрия стены по её bbox в IFC(mm).
// ВНИМАНИЕ: это приближение по габаритному параллелепипеду (AABB).
// Для стен, повёрнутых относительно осей X/Y, длина/углы/расстояния
// неточны — используйте wallPlanFromPoints() по реальным вершинам.
// Возвращает ось длины, центр линии, концевые точки (углы) и толщину.
export function wallPlan(bbox) {
  const { min, max, dims } = bbox;
  const cx = (min.x + max.x) / 2;
  const cy = (min.y + max.y) / 2;
  const axis = dims.x >= dims.y ? 'x' : 'y';
  if (axis === 'x') {
    return {
      axis, accuracy: 'approx', lengthMm: dims.x, thicknessMm: dims.y,
      cornerA: { x: min.x, y: cy }, cornerB: { x: max.x, y: cy },
      centerLine: cy, fixedCoord: 'y', zMin: min.z, zMax: max.z,
      center: { x: cx, y: cy }, dir: { x: 1, y: 0 }, normal: { x: 0, y: 1 },
      angleDeg: 0,
    };
  }
  return {
    axis, accuracy: 'approx', lengthMm: dims.y, thicknessMm: dims.x,
    cornerA: { x: cx, y: min.y }, cornerB: { x: cx, y: max.y },
    centerLine: cx, fixedCoord: 'x', zMin: min.z, zMax: max.z,
    center: { x: cx, y: cy }, dir: { x: 0, y: 1 }, normal: { x: 1, y: 0 },
    angleDeg: 90,
  };
}

// ---------------------------------------------------------------------------
// Точная рамка стены по реальным вершинам её геометрии (IFC, мм).
// Строится минимальный по площади прямоугольник, описанный вокруг проекции
// вершин на XY (выпуклая оболочка + rotating calipers). Это корректно для
// повёрнутых стен и не зависит от AABB.
// Возвращает ту же структуру плана, но с accuracy: 'exact'.
// ---------------------------------------------------------------------------
export function convexHull2d(points) {
  const pts = points.map((p) => ({ x: p.x, y: p.y })).sort((a, b) => (a.x - b.x) || (a.y - b.y));
  if (pts.length <= 2) return pts;
  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  lower.pop(); upper.pop();
  return lower.concat(upper);
}

// Описанный прямоугольник минимальной площади по выпуклой оболочке.
// Возвращает { cx, cy, dir, length, thickness }.
export function minAreaRect(pointsXY) {
  const hull = convexHull2d(pointsXY);
  if (hull.length < 2) {
    return { cx: hull[0]?.x ?? 0, cy: hull[0]?.y ?? 0, dir: { x: 1, y: 0 }, length: 0, thickness: 0 };
  }
  let best = null;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i];
    const b = hull[(i + 1) % hull.length];
    let ux = b.x - a.x, uy = b.y - a.y;
    const len = Math.hypot(ux, uy);
    if (len < 1e-9) continue;
    ux /= len; uy /= len;
    const vx = -uy, vy = ux; // нормаль
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (const p of hull) {
      const su = p.x * ux + p.y * uy;
      const sv = p.x * vx + p.y * vy;
      if (su < minU) minU = su; if (su > maxU) maxU = su;
      if (sv < minV) minV = sv; if (sv > maxV) maxV = sv;
    }
    const du = maxU - minU, dv = maxV - minV;
    const area = du * dv;
    if (!best || area < best.area) {
      // центр прямоугольника в мировых координатах
      const cu = (minU + maxU) / 2, cv = (minV + maxV) / 2;
      best = {
        area, dir: { x: ux, y: uy }, length: du, thickness: dv,
        cx: cu * ux + cv * vx, cy: cu * uy + cv * vy,
      };
    }
  }
  if (!best) {
    return { cx: hull[0].x, cy: hull[0].y, dir: { x: 1, y: 0 }, length: 0, thickness: 0 };
  }
  // Длина — большая сторона, толщина — меньшая.
  let dir = best.dir, length = best.length, thickness = best.thickness;
  let normal = { x: -dir.y, y: dir.x };
  if (thickness > length) {
    [length, thickness] = [thickness, length];
    [dir, normal] = [normal, { x: -dir.x, y: -dir.y }];
  }
  // Канонизируем направление оси стены в диапазон [0°, 180°): ось стены
  // ненаправленная, поэтому углы 110° и -70° — один и тот же случай.
  let angleRad = Math.atan2(dir.y, dir.x);
  let angleDeg = (angleRad * 180) / Math.PI;
  angleDeg = ((angleDeg % 180) + 180) % 180;
  angleRad = (angleDeg * Math.PI) / 180;
  dir = { x: Math.cos(angleRad), y: Math.sin(angleRad) };
  normal = { x: -dir.y, y: dir.x };
  return { cx: best.cx, cy: best.cy, dir, normal, length, thickness, angleDeg };
}

export function wallPlanFromPoints(pointsIFC) {
  if (!Array.isArray(pointsIFC) || pointsIFC.length < 3) return null;
  let zMin = Infinity, zMax = -Infinity;
  for (const p of pointsIFC) {
    if (p.z < zMin) zMin = p.z;
    if (p.z > zMax) zMax = p.z;
  }
  const rect = minAreaRect(pointsIFC);
  const half = rect.length / 2;
  const ax = rect.dir.x, ay = rect.dir.y;
  const cornerA = { x: rect.cx - ax * half, y: rect.cy - ay * half };
  const cornerB = { x: rect.cx + ax * half, y: rect.cy + ay * half };
  const angleDeg = ((rect.angleDeg % 180) + 180) % 180;
  const axis = Math.abs(ax) >= Math.abs(ay) ? 'x' : 'y';
  return {
    axis, accuracy: 'exact',
    lengthMm: rect.length, thicknessMm: rect.thickness,
    center: { x: rect.cx, y: rect.cy },
    dir: rect.dir, normal: rect.normal, angleDeg,
    cornerA, cornerB, zMin, zMax,
  };
}

// Положение точки относительно стены в плане (всё в мм).
// Работает и для точной рамки (dir/normal), и для AABB-плана.
//  offsetMm — расстояние от осевой линии (перпендикулярно оси стены),
//  offsetSignedMm — то же со знаком (плюс — в сторону normal),
//  alongMm  — координата вдоль стены от cornerA,
//  distanceToCornerA / B — расстояние в плане до соответственного угла.
export function pointOnWallPlan(point, plan) {
  if (!plan) return null;
  const dir = plan.dir || (plan.axis === 'x' ? { x: 1, y: 0 } : { x: 0, y: 1 });
  const dx = point.x - plan.cornerA.x;
  const dy = point.y - plan.cornerA.y;
  const along = dx * dir.x + dy * dir.y;
  const normal = plan.normal || { x: -dir.y, y: dir.x };
  const offsetSigned = dx * normal.x + dy * normal.y;
  const length = plan.lengthMm;
  return {
    accuracy: plan.accuracy || 'approx',
    offsetMm: Math.abs(offsetSigned),
    offsetSignedMm: offsetSigned,
    alongMm: along,
    distanceToCornerAMm: Math.hypot(along, offsetSigned),
    distanceToCornerBMm: Math.hypot(along - length, offsetSigned),
    nearestCorner: Math.abs(along) <= Math.abs(along - length) ? 'A' : 'B',
    nearestCornerDistanceMm: Math.min(Math.hypot(along, offsetSigned), Math.hypot(along - length, offsetSigned)),
    withinLength: along >= -1 && along <= length + 1,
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
// cableHeightMm — АБСОЛЮТНАЯ отметка кабеля в координатах модели (мм).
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

// Межэтажная трасса: подъём/спуск к потолку своего этажа, горизонтальный
// участок к точке стояка над целевой точкой, вертикальный участок (стояк
// через перекрытие) и спуск/подъём к целевой точке на её этаже.
// cableHeightMm — высота кабеля ОТ ПОЛА соответствующего этажа.
// Возвращает { waypoints, lengthMm, riserMm }.
export function interStoreyRoute(a, b, {
  fromFloorMm, toFloorMm, cableHeightMm,
}) {
  const zA = fromFloorMm + cableHeightMm;
  const zB = toFloorMm + cableHeightMm;
  const wp = [
    { x: a.x, y: a.y, z: a.z },
    { x: a.x, y: a.y, z: zA },
    { x: b.x, y: b.y, z: zA },
    { x: b.x, y: b.y, z: zB },
    { x: b.x, y: b.y, z: b.z },
  ];
  return { waypoints: wp, lengthMm: polylineLength(wp), riserMm: Math.abs(zB - zA) };
}

// Прямая трасса (для сравнения/варианта «по прямой»).
export function straightRoute(a, b) {
  return { waypoints: [{ ...a }, { ...b }], lengthMm: V.dist(a, b) };
}
