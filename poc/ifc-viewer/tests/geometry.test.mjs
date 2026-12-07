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
