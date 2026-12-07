// Проверка реального импорта ПУБЛИЧНЫХ моделей через UI (input file) в Chrome.
// Требует наличия fixtures/external/*.ifc (см. tools/fetch-models.mjs).
import { chromium } from 'playwright-core';
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath, pathToFileURL } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url)); const root = path.resolve(here, '..');
const dist = path.resolve(root, 'dist/index.html');
const ext = path.resolve(root, 'fixtures/external');
const out = path.resolve(root, 'results/screenshots'); fs.mkdirSync(out, { recursive: true });
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('pageerror', (e) => console.log('PAGEERR', String(e)));
await page.goto(pathToFileURL(dist).href, { waitUntil: 'load' });
await page.waitForSelector('body[data-ready="1"]', { timeout: 40000 });

async function loadModel(file) {
  const p = path.join(ext, file);
  if (!fs.existsSync(p)) { console.log('MISSING', file); return null; }
  const t0 = Date.now();
  await page.setInputFiles('#file-input', p);
  // ждём, пока app загрузит новую модель
  for (let i = 0; i < 600; i++) {
    const st = await page.evaluate(() => window.__poc.getState());
    if (st.modelName === file && st.elementCount > 0) {
      return { file, ms: Date.now() - t0, state: st };
    }
    await page.waitForTimeout(50);
  }
  return { file, error: 'timeout' };
}

for (const file of ['IfcOpenHouse_IFC4.ifc', 'AC20-FZK-Haus.ifc']) {
  const r = await loadModel(file);
  console.log(JSON.stringify(r && { file: r.file, ms: r.ms, schema: r.state?.schema, units: r.state?.units, elementCount: r.state?.elementCount, counts: r.state?.elementCounts, storeys: r.state?.storeyCount, tris: r.state?.triangleCount, parseMs: r.state?.timings?.parseMs }));
  if (r && r.state) {
    await page.evaluate(() => { window.__poc.setProjection('persp'); window.__poc.app.viewer.fitView(); });
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(out, 'real-' + file.replace('.ifc', '') + '.png') });
  }
}
await browser.close();
console.log('done');
