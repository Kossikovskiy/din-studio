import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// E2E на собранной автономной странице (dist/index.html) в системном Chrome.
// Пропускается, если нет сборки или браузера.

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const distHtml = path.resolve(root, 'dist/index.html');
const chrome = [process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium']
  .filter(Boolean).find((p) => { try { return fs.existsSync(p); } catch { return false; } });
const available = fs.existsSync(distHtml) && !!chrome;
const skip = available ? false : 'нужны dist/index.html (npm run build) и Chrome/Edge (или CHROME_PATH)';

test('e2e: IFC-загрузка, 3D, этажи, размещение, сохранение, офлайн', { skip }, async (t) => {
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ executablePath: chrome, headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const external = [];
  page.on('request', (req) => { const u = req.url(); if (!u.startsWith('file:') && !u.startsWith('data:') && !u.startsWith('blob:')) external.push(u); });
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));

  try {
    await page.goto(pathToFileURL(distHtml).href, { waitUntil: 'load' });
    await page.waitForSelector('body[data-ready="1"]', { timeout: 40000 });

    await t.test('нет внешних (CDN) запросов — офлайн-автономность', () => {
      assert.deepEqual(external, [], 'внешние запросы: ' + external.join(', '));
    });

    await t.test('модель реально распознана: IFC4, единицы мм, категории', async () => {
      const st = await page.evaluate(() => window.__poc.getState());
      assert.equal(st.schema, 'IFC4');
      assert.equal(st.units.lengthPrefix, 'MILLI');
      assert.equal(st.units.scaleToMm, 1);
      assert.equal(st.elementCounts.wall, 10);
      assert.equal(st.elementCounts.slab, 3);
      assert.equal(st.elementCounts.window, 7);
      assert.equal(st.elementCounts.door, 3);
      assert.equal(st.elementCounts.space, 4);
      assert.equal(st.storeyCount, 2);
      assert.ok(st.triangleCount > 0, 'треугольников: ' + st.triangleCount);
    });

    await t.test('точность единиц/размеров: стена 8000×200×2800 мм', async () => {
      const dims = await page.evaluate(() => {
        const w = window.__poc.getElements('wall').find((e) => Math.abs(e.dims.x - 8000) < 5 && Math.abs(e.dims.y - 200) < 5);
        return w ? w.dims : null;
      });
      assert.ok(dims, 'не найдена стена 8000×200');
      assert.ok(Math.abs(dims.x - 8000) < 5);
      assert.ok(Math.abs(dims.y - 200) < 5);
      assert.ok(Math.abs(dims.z - 2800) < 5);
    });

    await t.test('переключение этажей меняет набор видимых элементов', async () => {
      const r = await page.evaluate(() => {
        const s = window.__poc.getStoreys();
        window.__poc.setActiveStorey(s[0].id); const v1 = window.__poc.getVisibleElementCount();
        window.__poc.setActiveStorey(s[1].id); const v2 = window.__poc.getVisibleElementCount();
        window.__poc.setActiveStorey('all'); const va = window.__poc.getVisibleElementCount();
        window.__poc.setActiveStorey(s[0].id);
        return { v1, v2, va };
      });
      assert.ok(r.v1 > 0 && r.v2 > 0, JSON.stringify(r));
      assert.ok(r.va >= r.v1, 'все этажи должны показывать не меньше: ' + JSON.stringify(r));
    });

    await t.test('выделение элемента и подсветка', async () => {
      const r = await page.evaluate(() => {
        const w = window.__poc.getElements('wall')[0];
        window.__poc.selectElement(w.id);
        const m = window.__poc.app.viewer.elementMeshes.get(w.id)[0];
        return { sel: window.__poc.getSelectedElement(), emissive: m.material.emissive.getHex() };
      });
      assert.equal(r.sel, (await page.evaluate(() => window.__poc.getElements('wall')[0].id)));
      assert.notEqual(r.emissive, 0, 'ожидалась подсветка (emissive != 0)');
    });

    await t.test('реальное размещение кликом (raycast) на стене', async () => {
      const r = await page.evaluate(() => {
        window.__poc.clearElectrical();
        const v = window.__poc.app.viewer; const s = window.__poc.getStoreys();
        window.__poc.setActiveStorey(s[0].id); window.__poc.setProjection('persp'); v.fitView();
        const rect = v.renderer.domElement.getBoundingClientRect();
        let hit = null;
        for (let gy = 0.25; gy <= 0.8 && !hit; gy += 0.06) {
          for (let gx = 0.15; gx <= 0.85 && !hit; gx += 0.05) {
            const x = rect.left + rect.width * gx, y = rect.top + rect.height * gy;
            const h = window.__poc.pickAtScreen(x, y);
            if (h && h.kind === 'element' && (h.category === 'wall' || h.category === 'slab')) { hit = { x, y, h }; }
          }
        }
        if (!hit) return { ok: false };
        const before = window.__poc.getState().pointCount;
        const pt = window.__poc.placeAtScreen('socket', hit.x, hit.y, 300);
        const after = window.__poc.getState().pointCount;
        return { ok: true, before, after, pt, pick: hit.h };
      });
      assert.ok(r.ok, 'не удалось попасть по стене/переплите');
      assert.equal(r.after, r.before + 1, 'точка не добавилась');
      // координаты точки совпадают с точкой попадания луча (в пределах 1 мм)
      assert.ok(Math.abs(r.pt.position.x - r.pick.ifcPoint.x) < 1, 'X: ' + r.pt.position.x + ' vs ' + r.pick.ifcPoint.x);
      assert.ok(Math.abs(r.pt.position.y - r.pick.ifcPoint.y) < 1, 'Y: ' + r.pt.position.y + ' vs ' + r.pick.ifcPoint.y);
      assert.equal(Math.round(r.pt.heightFromFloorMm), 300, 'высота от пола');
    });

    await t.test('детерминированное размещение: координаты, высота и расстояния до углов', async () => {
      const r = await page.evaluate(() => {
        window.__poc.clearElectrical();
        const south = window.__poc.getElements('wall').find((e) => Math.abs(e.dims.x - 8000) < 5 && Math.abs(e.dims.y - 200) < 5 && e.center.y < 300);
        const pt = window.__poc.placePoint({ type: 'socket', elementId: south.id, x: 2000, y: 200, heightMm: 300 });
        // мировая позиция маркера = ifcToGraphics(позиция)
        const g = window.__poc.pointWorld(pt.id);
        return { pt, g, south };
      });
      assert.deepEqual([r.pt.position.x, r.pt.position.y, r.pt.position.z], [2000, 200, 300]);
      // расстояние до ближайшего угла: до (0,100) = hypot(2000,100)
      const expDA = Math.hypot(2000, 100);
      assert.ok(Math.abs(r.pt.wall.distanceToCornerAMm - expDA) < 2, 'dA=' + r.pt.wall.distanceToCornerAMm + ' ожид ' + expDA);
      assert.ok(Math.abs(r.pt.wall.offsetMm - 100) < 2, 'offset=' + r.pt.wall.offsetMm);
      // ifcToGraphics(2000,200,300) = (2, 0.3, -0.2)
      assert.ok(Math.abs(r.g.x - 2) < 1e-6 && Math.abs(r.g.y - 0.3) < 1e-6 && Math.abs(r.g.z + 0.2) < 1e-6, JSON.stringify(r.g));
    });

    await t.test('кабельные трассы и спецификация', async () => {
      const r = await page.evaluate(() => {
        window.__poc.clearElectrical();
        const south = window.__poc.getElements('wall').find((e) => Math.abs(e.dims.x - 8000) < 5 && Math.abs(e.dims.y - 200) < 5 && e.center.y < 300);
        window.__poc.placePoint({ type: 'panel', elementId: south.id, x: 500, y: 200, heightMm: 1600 });
        window.__poc.placePoint({ type: 'junction', elementId: south.id, x: 4000, y: 200, heightMm: 2300 });
        window.__poc.placePoint({ type: 'socket', elementId: south.id, x: 2000, y: 200, heightMm: 300 });
        window.__poc.placePoint({ type: 'light', elementId: south.id, x: 3000, y: 200, heightMm: 2500 });
        const cables = window.__poc.buildCables({ cableHeightMm: 2300, slackPercent: 10 });
        const spec = window.__poc.getSpecification();
        return { cables: cables.map((c) => ({ id: c.id, len: c.lengthMm, withSlack: c.withSlackMm })), totals: spec.totals };
      });
      assert.ok(r.cables.length >= 2, 'кабелей: ' + r.cables.length);
      for (const c of r.cables) { assert.ok(c.len > 0); assert.ok(c.withSlack >= c.len); }
      assert.equal(r.totals.points, 4);
      assert.ok(r.totals.cableLengthMm > 0);
    });

    await t.test('сохранение и восстановление электротехнических данных (JSON)', async () => {
      const r = await page.evaluate(() => {
        const before = window.__poc.getElectrical();
        window.__poc.clearElectrical();
        const cleared = window.__poc.getElectrical();
        const restored = window.__poc.importElectrical(before);
        return { before, cleared, restored };
      });
      assert.equal(r.cleared.points.length, 0);
      assert.deepEqual(r.restored.points.map((p) => p.id), r.before.points.map((p) => p.id));
      assert.deepEqual(r.restored.points.map((p) => p.position), r.before.points.map((p) => p.position));
      assert.equal(r.restored.cables.length, r.before.cables.length);
    });

    await t.test('совместимость с форматом DINPROJ (фрагмент electrical/)', async () => {
      const r = await page.evaluate(() => window.__poc.showDinproj());
      assert.ok(r['manifest.json']);
      assert.equal(r['manifest.json'].format, 'din-studio-dinproj');
      assert.equal(r['manifest.json'].electrical.file, 'electrical/electrical.json');
      assert.ok(r['electrical/electrical.json'].points);
    });

    await t.test('переключение перспектива/ортография и вид сверху', async () => {
      const r = await page.evaluate(() => {
        const p1 = window.__poc.setProjection('persp');
        const p2 = window.__poc.setProjection('ortho');
        const top = window.__poc.setTopView();
        const cam = window.__poc.getCamera();
        return { p1, p2, top, cam };
      });
      assert.equal(r.p2, 'ortho');
      assert.equal(r.top, 'top');
      assert.equal(r.cam.type, 'ortho');
      // сверху камера выше центра здания
      assert.ok(r.cam.position.y > 3, 'камера сверху: ' + JSON.stringify(r.cam));
    });

    await t.test('производительность: время разбора/построения зафиксировано', async () => {
      const st = await page.evaluate(() => window.__poc.getStats());
      assert.ok(typeof st.parseMs === 'number' && st.parseMs > 0, 'parseMs: ' + st.parseMs);
      assert.ok(st.parseMs < 60000, 'разбор слишком долгий: ' + st.parseMs);
      assert.ok(st.triangles > 0);
    });

    await t.test('нет ошибок страницы', () => {
      assert.deepEqual(pageErrors, []);
    });
  } finally {
    await browser.close();
  }
});
