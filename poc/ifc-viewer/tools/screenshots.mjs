// Витринные скриншоты PoC: обзор, план, второй этаж, помещения, выделение.
import { chromium } from 'playwright-core';
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath, pathToFileURL } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url)); const root = path.resolve(here, '..');
const dist = path.resolve(root, 'dist/index.html');
const out = path.resolve(root, 'results/screenshots'); fs.mkdirSync(out, { recursive: true });
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
if (!exe) { console.error('Chrome/Edge не найден'); process.exit(1); }

const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1.5 });
page.on('pageerror', (e) => console.log('PAGEERR', String(e)));
await page.goto(pathToFileURL(dist).href, { waitUntil: 'load' });
await page.waitForSelector('body[data-ready="1"]', { timeout: 30000 });

// Подготовить раскладку электроточек на 1 этаже (на поверхностях стен).
const placed = await page.evaluate(() => {
  const poc = window.__poc;
  const walls = poc.getElements('wall');
  const slabs = poc.getElements('slab');
  const find = (pred) => walls.find(pred);
  const south = find((w) => Math.abs(w.dims.x - 8000) < 10 && Math.abs(w.dims.y - 200) < 10 && w.center.z < 1500 && w.center.y < 300);
  const north = find((w) => Math.abs(w.dims.x - 8000) < 10 && Math.abs(w.dims.y - 200) < 10 && w.center.z < 1500 && w.center.y > 5000);
  const west = find((w) => Math.abs(w.dims.y - 6000) < 10 && Math.abs(w.dims.x - 200) < 10 && w.center.z < 1500 && w.center.x < 300);
  const part = find((w) => Math.abs(w.dims.y - 6000) < 20 && Math.abs(w.dims.x - 120) < 20 && w.center.z < 1500);
  const floorSlab = slabs.find((s) => s.center.z > 2700 && s.center.z < 3100);
  const pts = [];
  const P = (spec) => { try { pts.push(poc.placePoint(spec)); } catch (e) { console.log('place err', e); } };
  // щит на внутренней грани западной стены (x=200)
  P({ type: 'panel', elementId: west.id, position: { x: 200, y: 1500, z: 1600 }, heightMm: 1600 });
  // коробка на грани перегородки в восточной комнате (x=4060)
  P({ type: 'junction', elementId: part.id, position: { x: 4060, y: 3000, z: 2300 }, heightMm: 2300 });
  // розетки (юг внутренняя грань y=200; север внутренняя y=5800)
  P({ type: 'socket', elementId: south.id, position: { x: 1500, y: 200, z: 300 }, heightMm: 300 });
  P({ type: 'socket', elementId: south.id, position: { x: 2300, y: 200, z: 300 }, heightMm: 300 });
  P({ type: 'socket', elementId: north.id, position: { x: 3000, y: 5800, z: 300 }, heightMm: 300 });
  P({ type: 'socket', elementId: north.id, position: { x: 5000, y: 5800, z: 300 }, heightMm: 300 });
  // выключатели у двери (юг)
  P({ type: 'switch', elementId: south.id, position: { x: 3600, y: 200, z: 900 }, heightMm: 900 });
  P({ type: 'switch', elementId: south.id, position: { x: 4450, y: 200, z: 900 }, heightMm: 900 });
  // светильники на потолке (перекрытие 1 этажа)
  if (floorSlab) {
    P({ type: 'light', elementId: floorSlab.id, position: { x: 2000, y: 2000, z: 2500 }, heightMm: 2500 });
    P({ type: 'light', elementId: floorSlab.id, position: { x: 5000, y: 2000, z: 2500 }, heightMm: 2500 });
    P({ type: 'light', elementId: floorSlab.id, position: { x: 3000, y: 4500, z: 2500 }, heightMm: 2500 });
  }
  const cables = poc.buildCables({ cableHeightMm: 2300, slackPercent: 10 });
  return { count: pts.length, cables: cables.length };
});
console.log('placed', placed);

async function shot(name, fn) {
  await page.evaluate(fn);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(out, name) });
  console.log('saved', name);
}

// 1) Обзор (изометрия, 1 этаж)
await shot('01-overview.png', () => {
  const v = window.__poc.app.viewer; const s = window.__poc.getStoreys();
  window.__poc.setActiveStorey(s[0].id); v.setCategoryVisible('slab', true); v.setCategoryVisible('roof', true);
  window.__poc.setProjection('persp'); v.fitView();
});
// 2) План (вид сверху, ортогонально)
await shot('02-plan.png', () => { const s = window.__poc.getStoreys(); window.__poc.setActiveStorey(s[0].id); window.__poc.setProjection('ortho'); window.__poc.setTopView(); });
// 3) Второй этаж
await shot('03-floor2.png', () => { const s = window.__poc.getStoreys(); window.__poc.setActiveStorey(s[1].id); window.__poc.setProjection('persp'); window.__poc.app.viewer.setIsoView(); });
// 4) Помещения (полупрозрачные)
await shot('04-rooms.png', () => {
  const v = window.__poc.app.viewer; const s = window.__poc.getStoreys();
  window.__poc.setActiveStorey('all'); window.__poc.setRoomsVisible(true);
  v.setCategoryVisible('slab', false); v.setCategoryVisible('roof', false);
  window.__poc.setProjection('persp'); v.fitView();
});
// 5) Выделение элемента с карточкой
await shot('05-selection.png', () => {
  const v = window.__poc.app.viewer; const s = window.__poc.getStoreys();
  window.__poc.setRoomsVisible(false); v.setCategoryVisible('slab', true); v.setCategoryVisible('roof', true);
  window.__poc.setActiveStorey(s[0].id); window.__poc.setProjection('persp'); v.fitView();
  const walls = window.__poc.getElements('wall');
  const south = walls.find((w) => Math.abs(w.dims.x - 8000) < 10 && Math.abs(w.dims.y - 200) < 10 && w.center.y < 300 && w.center.z < 1500);
  window.__poc.selectElement(south.id);
});

// 6) Аудиторская модель: метры, локальные СК, повёрнутые стены (CC0).
const auditPath = path.resolve(root, 'fixtures/audit-metres-rotated.ifc');
if (fs.existsSync(auditPath)) {
  const auditB64 = fs.readFileSync(auditPath).toString('base64');
  await page.evaluate(async (b64) => { await window.__poc.loadBytes(b64, 'audit-metres-rotated.ifc'); }, auditB64);
  await shot('06-audit-rotated.png', () => {
    const v = window.__poc.app.viewer;
    v.setCategoryVisible('slab', true); v.setCategoryVisible('roof', true);
    window.__poc.setProjection('persp'); v.fitView();
  });
}

await browser.close();
console.log('done');
