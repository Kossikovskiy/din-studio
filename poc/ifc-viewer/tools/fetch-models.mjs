#!/usr/bin/env node
// Скачивание ПУБЛИЧНЫХ тестовых IFC-моделей для ручной проверки реального импорта.
// В репозиторий они НЕ коммитятся (fixtures/external/ в .gitignore) — это внешние
// ассеты с собственными условиями использования. Собственная тестовая модель
// (fixtures/house.ifc, CC0) генерируется локально и коммитится.
//
// Источники:
//  - IfcOpenHouse (IfcOpenShell) — публичное достояние/CC0, небольшой жилой дом.
//  - AC20-FZK-Haus (KIT / FZK) — эталонный односемейный дом для исследований
//    (много стен/окон/дверей/помещений, 2 этажа). Права: тестовая модель KIT,
//    использовать только для локальной проверки; не распространять.
//
// Запуск: node tools/fetch-models.mjs

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(here, '../fixtures/external');
fs.mkdirSync(outDir, { recursive: true });

const RAW = 'https://raw.githubusercontent.com/ThatOpen/engine_web-ifc/main/tests/ifcfiles/public/';
const MODELS = [
  { name: 'IfcOpenHouse_IFC4.ifc', url: RAW + 'IfcOpenHouse_IFC4.ifc', note: 'IfcOpenShell, public domain (CC0)' },
  { name: 'AC20-FZK-Haus.ifc', url: RAW + 'AC20-FZK-Haus.ifc', note: 'KIT FZK-Haus, research/test model (do not redistribute)' },
];

for (const m of MODELS) {
  const dest = path.join(outDir, m.name);
  if (fs.existsSync(dest)) { console.log('skip (exists)', m.name); continue; }
  try {
    const res = await fetch(m.url);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const buf = Buffer.from(await res.arrayBuffer());
    fs.writeFileSync(dest, buf);
    console.log('downloaded', m.name, buf.length, 'bytes —', m.note);
  } catch (e) {
    console.error('failed', m.name, e.message);
  }
}
fs.writeFileSync(path.join(outDir, 'LICENSES.md'),
  '# Внешние модели (не коммитятся)\n\n' + MODELS.map((m) => `- ${m.name}: ${m.note}\n  source: ${m.url}`).join('\n') + '\n');
console.log('done ->', outDir);
