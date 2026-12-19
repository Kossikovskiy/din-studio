#!/usr/bin/env node
// Генератор синтетических проектов для нагрузочного исследования редактора DIN Studio.
// Воспроизводимость: детерминированный seeded-PRNG (xorshift128+), регулярная сетка размещения без пересечений.
// Формат проекта НЕ изменяется: файлы — обычные JSON v4, создаваемые через model.blankProject/parseProject.
// Использование: node tools/perf-gen.mjs [<каталог>] [--no-wires]
//   По умолчанию создаёт tools/perf-fixtures/ с 9 проектами: devices-200/500/1000 × wires-0/100|250|500/1000.

import fs from 'node:fs';
import path from 'node:path';
import { stripTypeScriptTypes } from 'node:module';

const source = fs.readFileSync(new URL('../src/model.ts', import.meta.url), 'utf8')
  .replace("import equipmentLibrary from './equipment-library.json';", 'const equipmentLibrary = ' + fs.readFileSync(new URL('../src/equipment-library.json', import.meta.url), 'utf8') + ';')
  .replace("import terminalCatalogData from './terminal-catalog.json';", 'const terminalCatalogData = ' + fs.readFileSync(new URL('../src/terminal-catalog.json', import.meta.url), 'utf8') + ';');
const m = await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(source, { mode: 'strip' })).toString('base64'));

const model1p = m.catalog.find((x) => x.contacts.length === 1 && !x.graphic) || m.catalog.find((x) => x.contacts.length === 1);
const model2p = m.catalog.find((x) => x.contacts.length === 2 && !x.graphic) || m.catalog.find((x) => x.contacts.length === 2);
const model4p = m.catalog.find((x) => x.contacts.length === 4 && !x.graphic) || m.catalog.find((x) => x.contacts.length === 4);
if (!model1p) throw new Error('В каталоге нет модели с контактами для генератора');
const mix = [
  { id: model1p.id, w: model1p.width, h: model1p.height, poles: model1p.contacts.length, weight: 7 },
  ...(model2p ? [{ id: model2p.id, w: model2p.width, h: model2p.height, poles: model2p.contacts.length, weight: 2 }] : []),
  ...(model4p ? [{ id: model4p.id, w: model4p.width, h: model4p.height, poles: model4p.contacts.length, weight: 1 }] : []),
];

class Rng {
  constructor(seed = 0x5deece66d) { this.a = seed >>> 0; this.b = 0xbb67ae85; }
  next() {
    let a = this.a, b = this.b;
    a = (a ^ (a << 23)) >>> 0; a = (a ^ (a >> 18)) >>> 0; b = (b ^ (b << 31)) >>> 0; b = (b ^ (b >> 11)) >>> 0;
    this.a = b; this.b = a ^ b;
    return ((a ^ b) >>> 0) / 4294967296;
  }
  range(lo, hi) { return lo + Math.floor(this.next() * (hi - lo + 1)); }
  pick(arr) { return arr[this.range(0, arr.length - 1)] ?? arr[0]; }
}

function overlaps(rects, x, y, w, h) {
  return rects.some((r) => x < r.x + r.w - 0.001 && r.x < x + w - 0.001 && y < r.y + r.h - 0.001 && r.y < y + h - 0.001);
}

function placeDevices(count, rng) {
  const cellW = 90, cellH = 160, cols = Math.max(8, Math.ceil(Math.sqrt(count * (1000 / 700))));
  const placed = [], rects = [];
  let row = 0, col = 0;
  for (let i = 0; i < count; i++) {
    const base = rng.pick(mix);
    // центрирование в ячейке + jitter строго в пределах свободной зоны: пересечения невозможны
    const jx = rng.range(0, Math.max(0, cellW - base.w));
    const jy = rng.range(0, Math.max(0, cellH - base.h));
    const x = 20 + col * cellW + jx;
    const y = 20 + row * cellH + jy;
    placed.push({ id: `d${i + 1}`, modelId: base.id, x, y, w: base.w, h: base.h, poles: base.poles });
    rects.push({ x, y, w: base.w, h: base.h });
    col++; if (col >= cols) { col = 0; row++; }
  }
  return placed;
}

function contactEndpoint(device, rng) {
  const model = m.getModel(device.modelId);
  const contacts = (model ? model.contacts : []) || [];
  const c = rng.pick(contacts);
  if (!c) return { device: device.id, side: 'top', pole: 0 };
  const side = c.side;
  const pole = m.contactsOn(model, side).indexOf(c);
  return { device: device.id, side, pole, contactId: c.id };
}

function buildProject({ devices: devicesCount, wires: wiresCount, seed }) {
  const rng = new Rng(seed);
  const p = m.blankProject(`Синтетика ${devicesCount}x${wiresCount}`, 'free');
  const placed = placeDevices(devicesCount, rng);
  const withContacts = placed.filter((d) => d.poles > 0);
  for (const d of placed) {
    p.devices.push({ id: d.id, model: d.modelId, label: d.id, notes: 'Синтетический нагрузочный проект; не монтажная схема.', x: d.x, y: d.y, layerId: 'base' });
  }
  while (p.wires.length < wiresCount && withContacts.length >= 2) {
    const a = rng.pick(withContacts), b = rng.pick(withContacts);
    if (a.id === b.id) continue;
    p.wires.push({
      id: `w${p.wires.length + 1}`, index: p.wires.length + 1, layerId: 'base',
      from: contactEndpoint(a, rng),
      to: contactEndpoint(b, rng),
      color: '#344055', section: 1.5,
      style: { ...m.defaultWireStyle, guideX: false, guideY: false },
      avoidObstacles: true, // стиль по умолчанию приложения — самый тяжёлый путь маршрутизации
    });
    if (p.wires.length >= 10000) break;
  }
  return m.parseProject(JSON.stringify(p));
}

const outDir = process.argv.find((a, i) => i > 1 && !a.startsWith('--')) ?? path.resolve(import.meta.dirname, 'perf-fixtures');
fs.mkdirSync(outDir, { recursive: true });

const matrix = [];
for (const n of [200, 500, 1000]) {
  matrix.push({ devices: n, wires: 0, seed: 1000 + n });
  matrix.push({ devices: n, wires: Math.round(n * 0.5), seed: 2000 + n });
  matrix.push({ devices: n, wires: n, seed: 3000 + n });
}
if (process.argv.includes('--no-wires')) matrix.splice(0, matrix.length, ...matrix.filter((x) => x.wires === 0));

const meta = [];
for (const spec of matrix) {
  const t0 = performance.now();
  let project, error;
  try { project = buildProject(spec); } catch (e) { error = e instanceof Error ? e.message : String(e); }
  if (error) { console.error(`devices-${spec.devices}-wires-${spec.wires}: ${error}`); process.exitCode = 1; continue; }
  const json = JSON.stringify(project);
  const file = path.join(outDir, `devices-${spec.devices}-wires-${spec.wires}.json`);
  fs.writeFileSync(file, json);
  meta.push({ ...spec, file: path.basename(file), bytes: fs.statSync(file).size, parsedDevices: project.devices.length, parsedWires: project.wires.length, buildMs: Math.round(performance.now() - t0) });
}
fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify({ generatedAt: new Date().toISOString(), argv: process.argv, specs: meta }, null, 2));
for (const r of meta) console.log(`devices-${r.devices}-wires-${r.wires}.json  ${r.bytes} B  build ${r.buildMs} ms`);
console.log(`\nФикстуры: ${outDir}`);