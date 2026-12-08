#!/usr/bin/env node
// Генератор аудиторской IFC-модели для проверки геометрии (CC0, создаётся нами).
//
// Что специально проверяет эта модель:
//  1) ЕДИНИЦЫ: модель в МЕТРАХ (IFCSIUNIT .METRE.), поэтому все координаты в
//     файле — в метрах, а приложение обязано привести их к миллиметрам.
//  2) ЛОКАЛЬНЫЕ СИСТЕМЫ КООРДИНАТ: вложенные IfcLocalPlacement
//     (проект → площадка → здание → этаж → элемент) со смещениями и поворотом
//     здания на 20°. Итоговые мировые координаты = композиция всех СК.
//  3) ПОВЁРНУТЫЕ СТЕНЫ: стена W2 повёрнута на 30° относительно своего этажа;
//     в мире её угол = 20° (здание) + 30° = 50°, длина 4.0 м, толщина 0.12 м.
//     Расстояния до углов должны считаться точно, а не по AABB.
//
// Ожидаемые мировые координаты (для тестов, мм):
//   building offset = (12500, 7250), rotation 20°
//   wall W1: локально центр (2.5, 0), длина 5.0, толщина 0.2 => угол 20°
//   wall W2: локально центр (2.0, 3.0), длина 4.0, толщина 0.12, поворот 30°
//
// Запуск: node tools/gen-audit-ifc.mjs  -> fixtures/audit-metres-rotated.ifc

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { StepBuilder } from './step-builder.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const outFile = path.resolve(here, '../fixtures/audit-metres-rotated.ifc');

const B = new StepBuilder();

// Единицы — МЕТРЫ; площадка и здание со смещением и поворотом.
B.buildSkeleton({
  projectName: 'Audit (metres, local placements)',
  lengthUnit: 'METRE',
  siteAt: [1, 2, 0],
  buildingAt: [12.5, 7.25, 0],
  buildingRotationDeg: 20,
  storeys: [{ name: 'Ground', elevation: 0 }, { name: 'Upper', elevation: 3.0 }],
});

// --- Стена W1: ось X локальной СК здания (в мире повёрнута на 20°) ----------
const w1Body = B.boxBody({ x: 2.5, y: 0, z: 0, width: 5.0, thickness: 0.2, height: 2.8 });
const w1 = B.element(0, 'IFCWALLSTANDARDCASE', 'Wall W1 axis 20deg', w1Body, '.STANDARD.');

// --- Стена W2: повёрнута на 30° локально (в мире 50°) ----------------------
const w2Body = B.boxBody({ x: 2.0, y: 3.0, z: 0, width: 4.0, thickness: 0.12, height: 2.8, angleDeg: 30 });
const w2 = B.element(0, 'IFCWALLSTANDARDCASE', 'Wall W2 rotated 30deg', w2Body, '.STANDARD.');

// --- Стена W3: вертикальная (вдоль локальной Y), на 2-м этаже --------------
const w3Body = B.boxBody({ x: 5.0, y: 2.0, z: 0, width: 4.0, thickness: 0.2, height: 2.8, angleDeg: 90 });
const w3 = B.element(1, 'IFCWALLSTANDARDCASE', 'Wall W3 upper', w3Body, '.STANDARD.');

// --- Перекрытие 1-го этажа -------------------------------------------------
const slabBody = B.boxBody({ x: 2.5, y: 2.0, z: -0.2, width: 5.0, thickness: 4.0, height: 0.2 });
const slab = B.element(0, 'IFCSLAB', 'Floor slab', slabBody, '.FLOOR.');

// --- Помещение (простой объём) --------------------------------------------
const spaceBody = B.boxBody({ x: 2.5, y: 2.0, z: 0, width: 4.4, thickness: 3.4, height: 2.6 });
const space = B.element(0, 'IFCSPACE', 'Room', spaceBody, '.ELEMENT.,.INTERNAL.,$');

B.contain([[0, [w1, w2, slab, space]], [1, [w3]]]);

const out = B.toIfc('audit-metres-rotated.ifc');
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, out, 'utf8');
console.log(`written ${outFile} (${B.lines.length} entities, ${out.length} bytes)`);

// Аналитические ориентиры для тестов (мм, мировая СК):
const DEG = Math.PI / 180;
const rot = (x, y, deg) => ({
  x: x * Math.cos(deg * DEG) - y * Math.sin(deg * DEG),
  y: x * Math.sin(deg * DEG) + y * Math.cos(deg * DEG),
});
const site = [1000, 2000];
const building = [12500, 7250];
const toWorld = (lx, ly) => {
  const r = rot(lx, ly, 20);
  return { x: site[0] + building[0] + r.x, y: site[1] + building[1] + r.y };
};
const expect = {
  w1Center: toWorld(2500, 0),
  w2Center: toWorld(2000, 3000),
  w3CenterUpper: toWorld(5000, 2000),
};
const expectFile = path.resolve(here, '../fixtures/audit-expected.json');
fs.writeFileSync(expectFile, JSON.stringify({
  units: 'metre',
  buildingOffsetMm: [site[0] + building[0], site[1] + building[1]],
  buildingRotationDeg: 20,
  walls: {
    W1: { lengthMm: 5000, thicknessMm: 200, worldAngleDeg: 20, center: expect.w1Center },
    W2: { lengthMm: 4000, thicknessMm: 120, worldAngleDeg: 50, center: expect.w2Center },
    W3: { lengthMm: 4000, thicknessMm: 200, worldAngleDeg: 110, center: expect.w3CenterUpper },
  },
}, null, 2) + '\n', 'utf8');
console.log(`written ${expectFile}`);
