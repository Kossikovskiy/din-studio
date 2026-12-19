#!/usr/bin/env node
// Нагрузочный замер производительности «Щитовой» DIN Studio (Node-часть).
// Воспроизводимо: фикстуры tools/perf-fixtures (tools/perf-gen.mjs), медианы по прогонам, инкрементальная запись результатов.
//
// Соответствие реальному редактору (src/Board.tsx, src/main.tsx, src/model.ts routeCache):
//  - «открытие»: JSON.parse + model.parseProject.
//  - «событие перетаскивания»: каждый pointer-move при drag создаёт новый массив devices (ghost в main.tsx);
//    wireRoute инвалидирует routeCache по identity (cache.devices !== devices) и ВНУТРИ первого вызова
//    перестраивает ВСЕ auto-трассы проекта (signature меняется). Замер = полный промах кэша, один вызов.
//  - «стоимость одного провода»: routeSingle/avoidRectangles в микро-проекте без bulk-кэша (та же функция).
//  - «холостой кадр pan/zoom»: visibleDevice-фильтр + deviceModel-map (useMemo payload до React/отрисовки).
//  - память: heapUsed с gc между шагами (--expose-gc).
//  - оценка DOM: число SVG-узлов холста по формуле от типов моделей Board.tsx.
//
// Использование: node tools/perf-measure.mjs [--runs 2] [--sample 40] [fixtures-dir]

import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { stripTypeScriptTypes } from 'node:module';

const runs = Math.max(1, Number(process.argv.find((a) => a.startsWith('--runs='))?.slice(7)) || 2);
const sample = Math.max(1, Number(process.argv.find((a) => a.startsWith('--sample='))?.slice(9)) || 40);
const outDir = process.argv.find((a, i) => i > 1 && !a.startsWith('--')) ?? path.resolve(import.meta.dirname, 'perf-fixtures');
const runGc = typeof globalThis.gc === 'function';
const resultsPath = path.join(outDir, 'perf-results.json');

const source = fs.readFileSync(new URL('../src/model.ts', import.meta.url), 'utf8')
  .replace("import equipmentLibrary from './equipment-library.json';", 'const equipmentLibrary = ' + fs.readFileSync(new URL('../src/equipment-library.json', import.meta.url), 'utf8') + ';')
  .replace("import terminalCatalogData from './terminal-catalog.json';", 'const terminalCatalogData = ' + fs.readFileSync(new URL('../src/terminal-catalog.json', import.meta.url), 'utf8') + ';');
const m = await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(source, { mode: 'strip' })).toString('base64'));

const manifest = JSON.parse(fs.readFileSync(path.join(outDir, 'manifest.json'), 'utf8'));
const files = manifest.specs.sort((a, b) => a.devices - b.devices || a.wires - b.wires);

function domEstimate(project) {
  let deviceNodes = 0, contactNodes = 0;
  for (const d of project.devices) {
    const model = m.deviceModel(d);
    if (!model) continue;
    if (model.artwork || model.graphic) deviceNodes += 3;
    else if (d.frame) deviceNodes += 2 + (d.frame.rails.length + 1) * 3;
    else if (d.bus) deviceNodes += 2 + model.contacts.length * 4;
    else if (d.cross) deviceNodes += 2 + model.contacts.length * 3;
    else deviceNodes += 5 + 7 * Math.max(1, model.contacts.length);
    contactNodes += model.contacts.length * 7; // режим «Провод»/«Контакты»: g+hit+circle+счётчик+подпись(rect+text)
  }
  const enclosure = m.projectEnclosure(project);
  const wireNodes = project.wires.length * 8; // 3 пути WireStroke + hit-path + ~4 декорации
  const enclosureNodes = project.layout === 'panel' ? 1 + (enclosure.panelParts?.length ?? 0) : 4 + enclosure.rails.length * 4;
  return { svgNodesTotal: 2 + enclosureNodes + deviceNodes + wireNodes, deviceNodes, wireNodes, contactNodesWhenWireMode: contactNodes, enclosureNodes };
}

function median(arr) { const s = [...arr].sort((a, b) => a - b); return s.length % 2 ? s[Math.floor(s.length / 2)] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; }
function p95(arr) { const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(s.length * 0.95))]; }

const results = [];
for (const spec of files) {
  const file = path.join(outDir, spec.file);
  const jsonText = fs.readFileSync(file, 'utf8');
  let project;
  try { project = m.parseProject(jsonText); } catch (e) { console.error(`  ОШИБКА открытия ${spec.file}: ${e instanceof Error ? e.message : e}`); results.push({ ...spec, error: e instanceof Error ? e.message : String(e) }); fs.writeFileSync(resultsPath, JSON.stringify({ measuredAt: new Date().toISOString(), runs, sample, node: process.version, results }, null, 2)); continue; }

  // 1. открытие
  const openTimes = [];
  for (let r = 0; r < runs; r++) {
    if (runGc) globalThis.gc();
    const t0 = performance.now();
    m.parseProject(JSON.stringify(JSON.parse(jsonText)));
    openTimes.push(performance.now() - t0);
  }
  const openMs = median(openTimes);

  // 2. событие перетаскивания: полный промах кэша (новый identity devices) → первый вызов перестраивает все auto-трассы
  const dragTimes = [];
  for (let r = 0; r < runs; r++) {
    if (runGc) globalThis.gc();
    const devicesCopy = project.devices.map((d) => ({ ...d }));
    const t0 = performance.now();
    if (project.wires.length) m.wireRoute(devicesCopy, project.wires[0], project);
    dragTimes.push(performance.now() - t0);
  }
  const dragMs = median(dragTimes);

  // 3. стоимость одного провода (routeSingle без bulk-кэша, obstacle-список = все устройства)
  const perWireTimes = [];
  const sampleWires = project.wires.slice(0, sample);
  for (const w of sampleWires) {
    if (runGc) globalThis.gc();
    const t0 = performance.now();
    m.wireRoute(project.devices, { ...w }, { ...project, wires: [] });
    perWireTimes.push(performance.now() - t0);
  }
  const perWireMs50 = median(perWireTimes), perWireMs95 = p95(perWireTimes);

  // 4. «холостой кадр» pan/zoom: фильтр + deviceModel map (без трассировки — cache hit в реальности)
  const frameTimes = [];
  for (let r = 0; r < runs; r++) {
    if (runGc) globalThis.gc();
    const t0 = performance.now();
    const visible = project.devices.filter((d) => m.visibleDevice(project, d));
    void visible.map((d) => m.deviceModel(d));
    frameTimes.push(performance.now() - t0);
  }
  const frameMs = median(frameTimes);

  // 5. память — один раз
  if (runGc) globalThis.gc();
  const heapBeforeMb = Math.round(process.memoryUsage().heapUsed / 1048576);
  const p2 = m.parseProject(jsonText);
  if (runGc) globalThis.gc();
  const heapAfterParseMb = Math.round(process.memoryUsage().heapUsed / 1048576);
  if (p2.wires.length) m.wireRoute(p2.devices, p2.wires[0], p2); // полный прогон трасс
  if (runGc) globalThis.gc();
  const heapAfterRoutesMb = Math.round(process.memoryUsage().heapUsed / 1048576);

  const dom = domEstimate(project);
  results.push({ ...spec, openMs, dragEventMs: dragMs, perWireMs50, perWireMs95, perWireSample: perWireTimes.length, frameMs, dom, mem: { heapBeforeMb, heapAfterParseMb, heapAfterRoutesMb } });
  fs.writeFileSync(resultsPath, JSON.stringify({ measuredAt: new Date().toISOString(), runs, sample, node: process.version, results }, null, 2));
  console.log(`  ${spec.file}: open=${openMs.toFixed(1)}ms dragEvent=${dragMs.toFixed(1)}ms wireP50=${(perWireMs50 * 1000).toFixed(0)}µs wireP95=${(perWireMs95 * 1000).toFixed(0)}µs frame=${frameMs.toFixed(2)}ms dom≈${dom.svgNodesTotal} heap=${heapAfterRoutesMb}MB`);
}

console.log('\n== Открытие (JSON.parse + parseProject), медианы ==');
console.log('устройств | проводов | JSON, КБ | open мс');
for (const r of results) if (!r.error) console.log(`${String(r.devices).padStart(8)} | ${String(r.wires).padStart(8)} | ${Math.round(r.bytes / 1024).toString().padStart(7)} | ${r.openMs.toFixed(1).padStart(6)}`);

console.log('\n== Перетаскивание: один pointer-move = полный промах routeCache (все auto-трассы заново) ==');
console.log('устройств | проводов | событие, мс | на провод p50, мкс | на провод p95, мкс | > 16.7мс/кадр');
for (const r of results) if (!r.error) console.log(`${String(r.devices).padStart(8)} | ${String(r.wires).padStart(8)} | ${r.dragEventMs.toFixed(1).padStart(6)} | ${(r.perWireMs50 * 1000).toFixed(0).padStart(8)} | ${(r.perWireMs95 * 1000).toFixed(0).padStart(8)} | ${r.dragEventMs > 16.7 ? 'ДА' : 'нет'}`);

console.log('\n== Холостой кадр pan/zoom (visibleDevice фильтр + deviceModel map; без трассировки) ==');
console.log('устройств | проводов | кадр, мс | FPS | > 16.7мс');
for (const r of results) if (!r.error) console.log(`${String(r.devices).padStart(8)} | ${String(r.wires).padStart(8)} | ${r.frameMs.toFixed(2).padStart(6)} | ${(1000 / Math.max(0.01, r.frameMs)).toFixed(0).padStart(4)} | ${r.frameMs > 16.7 ? 'ДА' : 'нет'}`);

console.log('\n== Оценка SVG-узлов холста (формула по Board.tsx, режим «Выбор») ==');
console.log('устройств | проводов | всего узлов | устройства | провода | контакты(Провод) | enclosure');
for (const r of results) if (!r.error) console.log(`${String(r.devices).padStart(8)} | ${String(r.wires).padStart(8)} | ${String(r.dom.svgNodesTotal).padStart(9)} | ${String(r.dom.deviceNodes).padStart(8)} | ${String(r.dom.wireNodes).padStart(6)} | ${String(r.dom.contactNodesWhenWireMode).padStart(12)} | ${r.dom.enclosureNodes}`);

console.log('\n== Память heapUsed (--expose-gc, МБ) ==');
console.log('устройств | проводов | до | после parse | после трасс');
for (const r of results) if (!r.error) console.log(`${String(r.devices).padStart(8)} | ${String(r.wires).padStart(8)} | ${String(r.mem.heapBeforeMb).padStart(3)} | ${String(r.mem.heapAfterParseMb).padStart(8)} | ${r.mem.heapAfterRoutesMb}`);

console.log('\nСырые замеры: ' + resultsPath);