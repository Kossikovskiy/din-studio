#!/usr/bin/env node
// Исследование viewport culling / LOD на синтетических фикстурах.
// Чистые функции-прототипы (предлагаемые для Board.tsx — НЕ меняют алгоритмы трассировки и формат проекта):
//   deviceBounds/wireBounds + inViewport -> сколько устройств/проводов реально в кадре при заданном View
//   (холст, zoom/x/y). Эти цифры обосновывают рекомендацию «не трассировать и не отрисовывать невидимое».
//
// Использование: node tools/perf-cull.mjs [fixtures-dir]
// Сценарии: (a) рабочий масштаб zoom=1 (левый верх щита в кадре), (b) panned −4000/−900 (середина),
//            (c) fit-all (весь щит в кадре, zoom ограничен снизу 0.55 — как maxZoom/initialView в Board.tsx).

import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { stripTypeScriptTypes } from 'node:module';

const outDir = process.argv.find((a, i) => i > 1 && !a.startsWith('--')) ?? path.resolve(import.meta.dirname, 'perf-fixtures');
const source = fs.readFileSync(new URL('../src/model.ts', import.meta.url), 'utf8')
  .replace("import equipmentLibrary from './equipment-library.json';", 'const equipmentLibrary = ' + fs.readFileSync(new URL('../src/equipment-library.json', import.meta.url), 'utf8') + ';')
  .replace("import terminalCatalogData from './terminal-catalog.json';", 'const terminalCatalogData = ' + fs.readFileSync(new URL('../src/terminal-catalog.json', import.meta.url), 'utf8') + ';');
const m = await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(source, { mode: 'strip' })).toString('base64'));

const manifest = JSON.parse(fs.readFileSync(path.join(outDir, 'manifest.json'), 'utf8'));
const files = manifest.specs.sort((a, b) => a.devices - b.devices || a.wires - b.wires);

// --- прототип culling (чистые функции) ------------------------------------------------------------
function deviceBounds(project, d) {
  const model = m.deviceModel(d);
  if (!model) return { x: d.x, y: d.y, w: 0, h: 0 };
  return { x: d.x, y: d.y, w: model.width, h: model.height };
}
function rectIntersects(a, b) { return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h; }
// дешёвая аппроксимация габарита трассы: ограничивающий прямоугольник концов + запас 120 мм на обход
function wireBounds(devices, w) {
  const a = m.contactPoint(devices, w.from), b = m.contactPoint(devices, w.to);
  const minX = Math.min(a.x, b.x), maxX = Math.max(a.x, b.x), minY = Math.min(a.y, b.y), maxY = Math.max(a.y, b.y);
  return { x: minX - 120, y: minY - 120, w: maxX - minX + 240, h: maxY - minY + 240 };
}
function viewportWorld(surfaceW, surfaceH, view, fit) {
  const scale = fit * view.zoom;
  const origin = { x: surfaceW / 2, y: surfaceH / 2 }; // free layout: origin в центре (Board.tsx)
  const offset = { x: origin.x + view.x, y: origin.y + view.y };
  return { x: -offset.x / scale, y: -offset.y / scale, w: surfaceW / scale, h: surfaceH / scale };
}
function inViewport(vp, r) { return rectIntersects(vp, r); }

const surface = { w: 1200, h: 800 };
const scenarios = {
  'work-zoom1': { view: { zoom: 1, x: 0, y: 0 }, fit: 0.85 },
  'panned': { view: { zoom: 1, x: -4000, y: -900 }, fit: 0.85 },
};

const rows = [];
for (const spec of files) {
  const jsonText = fs.readFileSync(path.join(outDir, spec.file), 'utf8');
  const project = m.parseProject(jsonText);
  const bounds = project.devices.map((d) => deviceBounds(project, d));
  const allBox = bounds.reduce((acc, b) => {
    const x1 = Math.min(acc.x1, b.x), y1 = Math.min(acc.y1, b.y);
    const x2 = Math.max(acc.x2, b.x + b.w), y2 = Math.max(acc.y2, b.y + b.h);
    return { x1, y1, x2, y2 };
  }, { x1: Infinity, y1: Infinity, x2: -Infinity, y2: -Infinity });
  const spanW = Math.round(allBox.x2 - allBox.x1), spanH = Math.round(allBox.y2 - allBox.y1);
  const fitZoom = Math.max(0.55, Math.min(10, Math.min((surface.w - 80) / Math.max(1, spanW), (surface.h - 80) / Math.max(1, spanH)) / 0.85));
  const wireB = project.wires.map((w) => wireBounds(project.devices, w));

  const r1 = viewportWorld(surface.w, surface.h, scenarios['work-zoom1'].view, scenarios['work-zoom1'].fit);
  const d1 = bounds.filter((b) => inViewport(r1, b)).length;
  const w1 = wireB.filter((b) => inViewport(r1, b)).length;

  const r2 = viewportWorld(surface.w, surface.h, scenarios.panned.view, scenarios.panned.fit);
  const d2 = bounds.filter((b) => inViewport(r2, b)).length;
  const w2 = wireB.filter((b) => inViewport(r2, b)).length;

  const r3 = viewportWorld(surface.w, surface.h, { zoom: fitZoom, x: 0, y: 0 }, 0.85);
  const d3 = bounds.filter((b) => inViewport(r3, b)).length;
  const w3 = wireB.filter((b) => inViewport(r3, b)).length;

  rows.push({ ...spec, spanW, spanH, fitZoom: Math.round(fitZoom * 100) / 100, workZoom1: { devicesVisible: d1, wiresVisible: w1 }, panned: { devicesVisible: d2, wiresVisible: w2 }, fitAll: { devicesVisible: d3, wiresVisible: w3 } });
}

console.log('== Видимость при разных View (холст 1200×800, origin free-layout как в Board.tsx) ==');
console.log('work-zoom1: левый верхний угол щита; panned: сдвиг −4000/−900 (середина); fit-all: весь щит в кадре (zoom ограничен min 0.55)');
console.log('устройств | проводов | охват W×H | fit-zoom | zoom1 устр/пров | panned устр/пров | fit-all устр/пров');
for (const r of rows) console.log(`${String(r.devices).padStart(8)} | ${String(r.wires).padStart(8)} | ${r.spanW}×${r.spanH} | ${String(r.fitZoom).padStart(6)} | ${String(r.workZoom1.devicesVisible).padStart(5)}/${String(r.workZoom1.wiresVisible).padStart(5)} | ${String(r.panned.devicesVisible).padStart(5)}/${String(r.panned.wiresVisible).padStart(5)} | ${String(r.fitAll.devicesVisible).padStart(5)}/${String(r.fitAll.wiresVisible).padStart(5)}`);

const p200 = m.parseProject(fs.readFileSync(path.join(outDir, 'devices-200-wires-200.json'), 'utf8'));
const auto200 = p200.wires.filter((w) => w.avoidObstacles).length;
console.log('\nПровода с avoidObstacles=true (тяжёлая ветка routeSingle/avoidRectangles): ' + auto200 + '/' + p200.wires.length + ' (fixtures; генератор создаёт все провода с avoidObstacles:true — как стиль по умолчанию приложения)');

const pBig = m.parseProject(fs.readFileSync(path.join(outDir, 'devices-1000-wires-1000.json'), 'utf8'));
const bb = pBig.devices.map((d) => deviceBounds(pBig, d));
const wb = pBig.wires.map((w) => wireBounds(pBig.devices, w));
const vpLast = viewportWorld(surface.w, surface.h, { zoom: 1, x: 0, y: 0 }, 0.85);
const t0 = performance.now();
for (let i = 0; i < 100; i++) { void bb.filter((b) => inViewport(vpLast, b)); void wb.filter((b) => inViewport(vpLast, b)); }
console.log('Стоимость фильтра culling (100 прогонов, 1000 устр./1000 проводов): ' + ((performance.now() - t0) * 10).toFixed(1) + ' мкс суммарно (пренебрежимо)');

fs.writeFileSync(path.join(outDir, 'perf-cull.json'), JSON.stringify({ surface, scenarios: Object.keys(scenarios), rows }, null, 2));
console.log('\nСырые данные: ' + path.join(outDir, 'perf-cull.json'));