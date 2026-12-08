import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ifcToGraphics, graphicsToIfc, computeBbox, wallPlan, pointOnWallPlan,
  orthogonalRoute, polylineLength, V, MM_PER_M,
} from '../src/geometry-math.mjs';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);

test('координаты IFC<->графика обратимы', () => {
  const p = { x: 4000, y: 3000, z: 1200 };
  const g = ifcToGraphics(p);
  near(g.x, 4); near(g.y, 1.2); near(g.z, -3);
  const back = graphicsToIfc(g);
  near(back.x, 4000); near(back.y, 3000); near(back.z, 1200);
});

test('bbox и габариты', () => {
  const b = computeBbox([{ x: 0, y: 0, z: 0 }, { x: 8000, y: 6000, z: 2800 }]);
  assert.deepEqual(b.dims, { x: 8000, y: 6000, z: 2800 });
  assert.deepEqual(b.center, { x: 4000, y: 3000, z: 1400 });
});

test('wallPlan для стены вдоль X', () => {
  const bbox = computeBbox([{ x: 0, y: 0, z: 0 }, { x: 8000, y: 200, z: 2800 }]);
  const plan = wallPlan(bbox);
  assert.equal(plan.axis, 'x');
  near(plan.lengthMm, 8000);
  near(plan.thicknessMm, 200);
  near(plan.cornerA.x, 0); near(plan.cornerB.x, 8000);
  near(plan.centerLine, 100);
});

test('wallPlan для стены вдоль Y', () => {
  const bbox = computeBbox([{ x: 0, y: 0, z: 0 }, { x: 200, y: 6000, z: 2800 }]);
  const plan = wallPlan(bbox);
  assert.equal(plan.axis, 'y');
  near(plan.lengthMm, 6000);
  near(plan.thicknessMm, 200);
});

test('расстояния до углов стены', () => {
  const bbox = computeBbox([{ x: 0, y: 0, z: 0 }, { x: 8000, y: 200, z: 2800 }]);
  const plan = wallPlan(bbox);
  // точка на поверхности стены (y=200 — наружная грань), x=2000
  const res = pointOnWallPlan({ x: 2000, y: 200, z: 300 }, plan);
  near(res.distanceToCornerAMm, Math.hypot(2000, 100));  // до (0, 100)
  near(res.distanceToCornerBMm, Math.hypot(6000, 100));  // до (8000, 100)
  near(res.offsetMm, 100); // отклонение от осевой линии y=100
  assert.equal(res.nearestCorner, 'A');
});

test('ортогональная трасса: длина = сумма участков', () => {
  const a = { x: 1000, y: 1000, z: 300 };
  const b = { x: 4000, y: 3000, z: 900 };
  const ch = 2300;
  const r = orthogonalRoute(a, b, ch);
  // верт.(a->ch)=2000, X(1000->4000)=3000, Y(1000->3000)=2000, верт.(ch->b)=1400
  const expected = 2000 + 3000 + 2000 + 1400;
  near(r.lengthMm, expected);
  near(polylineLength(r.waypoints), expected);
});

test('ортогональная трасса на одной оси', () => {
  const a = { x: 0, y: 0, z: 1000 };
  const b = { x: 0, y: 0, z: 1000 };
  const r = orthogonalRoute(a, b, 2300);
  near(r.lengthMm, 2 * 1300); // вверх и вниз на 1300
});

test('V.len', () => {
  near(V.dist({ x: 0, y: 0, z: 0 }, { x: 3000, y: 4000, z: 0 }), 5000);
});

// ---------------------------------------------------------------------------
// Регрессия по ревью: точные измерения для повёрнутых стен (не AABB),
// явная пометка точности, межэтажная трасса, проверка принадлежности стене.
// ---------------------------------------------------------------------------
import {
  wallPlanFromPoints, minAreaRect, convexHull2d, interStoreyRoute,
} from '../src/geometry-math.mjs';

// Прямоугольник length×thickness с центром (cx,cy) под углом angleDeg.
function rectPoints(cx, cy, length, thickness, angleDeg) {
  const a = (angleDeg * Math.PI) / 180;
  const ux = Math.cos(a), uy = Math.sin(a);
  const vx = -uy, vy = ux;
  const pts = [];
  for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    pts.push({
      x: cx + ux * (su * length / 2) + vx * (sv * thickness / 2),
      y: cy + uy * (su * length / 2) + vy * (sv * thickness / 2),
      z: 0,
    });
  }
  return pts;
}

test('AABB-план помечается как приближённый', () => {
  const bbox = computeBbox([{ x: 0, y: 0, z: 0 }, { x: 8000, y: 200, z: 2800 }]);
  assert.equal(wallPlan(bbox).accuracy, 'approx');
});

test('minAreaRect восстанавливает прямоугольник под углом 30°', () => {
  const pts = rectPoints(3000, 4000, 5000, 200, 30);
  const r = minAreaRect(pts);
  near(r.length, 5000, 0.01);
  near(r.thickness, 200, 0.01);
  near(r.cx, 3000, 0.01);
  near(r.cy, 4000, 0.01);
  near(r.angleDeg, 30, 0.01);
});

test('выпуклая оболочка отбрасывает внутренние точки', () => {
  const hull = convexHull2d([
    { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }, { x: 5, y: 5 },
  ]);
  assert.equal(hull.length, 4);
});

test('точная рамка повёрнутой стены: длина/толщина/угол/углы', () => {
  const pts = rectPoints(10000, 5000, 4000, 120, 50);
  const plan = wallPlanFromPoints(pts);
  assert.equal(plan.accuracy, 'exact');
  near(plan.lengthMm, 4000, 0.02);
  near(plan.thicknessMm, 120, 0.02);
  near(plan.angleDeg, 50, 0.02);
  // Углы — концы осевой линии, расстояния между ними = длина.
  near(Math.hypot(plan.cornerB.x - plan.cornerA.x, plan.cornerB.y - plan.cornerA.y), 4000, 0.02);
});

test('точные расстояния до углов на повёрнутой стене', () => {
  const plan = wallPlanFromPoints(rectPoints(10000, 5000, 4000, 120, 50));
  const a = (plan.angleDeg * Math.PI) / 180;
  const dir = { x: Math.cos(a), y: Math.sin(a) };
  const normal = { x: -dir.y, y: dir.x };
  const center = { x: (plan.cornerA.x + plan.cornerB.x) / 2, y: (plan.cornerA.y + plan.cornerB.y) / 2 };
  // Точка на внешней грани, на расстоянии 500 мм от угла A вдоль стены.
  const p = {
    x: plan.cornerA.x + dir.x * 500 + normal.x * 60,
    y: plan.cornerA.y + dir.y * 500 + normal.y * 60,
  };
  const rel = pointOnWallPlan(p, plan);
  near(rel.alongMm, 500, 0.05);
  near(rel.offsetMm, 60, 0.05);
  near(rel.distanceToCornerAMm, Math.hypot(500, 60), 0.05);
  near(rel.distanceToCornerBMm, Math.hypot(3500, 60), 0.05);
  assert.equal(rel.nearestCorner, 'A');
  assert.equal(rel.withinLength, true);
});

test('AABB-план даёт неточный угол и помечается approx', () => {
  const pts = rectPoints(0, 0, 4000, 120, 45);
  const bbox = computeBbox(pts);
  const approx = wallPlan(bbox);
  assert.equal(approx.accuracy, 'approx');
  // AABB даёт неверную длину (для 45° — занижение ~27%), тогда как точная
  // рамка даёт 4000 мм. Это и есть причина не выдавать AABB за измерение.
  const err = Math.abs(approx.lengthMm - 4000) / 4000;
  assert.ok(err > 0.1, 'AABB должен заметно ошибаться: ' + approx.lengthMm);
  const exact = wallPlanFromPoints(pts);
  near(exact.lengthMm, 4000, 0.05);
});

test('точка вне длины стены помечается withinLength=false', () => {
  const plan = wallPlanFromPoints(rectPoints(0, 0, 4000, 120, 0));
  const rel = pointOnWallPlan({ x: 5000, y: 0 }, plan);
  assert.equal(rel.withinLength, false);
});

test('межэтажная трасса: стояк равен разнице отметок', () => {
  const a = { x: 0, y: 0, z: 1600 };
  const b = { x: 3000, y: 4000, z: 3300 };
  const r = interStoreyRoute(a, b, { fromFloorMm: 0, toFloorMm: 3000, cableHeightMm: 2300 });
  near(r.riserMm, 3000);
  assert.equal(r.waypoints.length, 5);
  // 700 (вверх) + 5000 (по плану) + 3000 (стояк) + 2000 (вниз к точке)
  near(r.lengthMm, 700 + 5000 + 3000 + 2000);
});

test('кабельная трасса на этаже считается от пола этажа', () => {
  const a = { x: 0, y: 0, z: 3300 };
  const b = { x: 1000, y: 0, z: 3300 };
  const r = orthogonalRoute(a, b, 3000 + 2300); // абсолютная отметка = пол + 2300
  assert.equal(r.waypoints[1].z, 5300);
  near(r.lengthMm, 2000 + 1000 + 2000);
});
