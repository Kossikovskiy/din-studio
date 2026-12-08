import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// E2E на собранной автономной странице (dist/index.html) в системном Chrome.
// Пропускается, если нет сборки или браузера.
//
// ВАЖНО: это проверка Chromium (Chrome/Edge), а НЕ Tauri/WebView2. WebView2
// требует отдельного хоста и здесь не проверяется.

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const distHtml = path.resolve(root, 'dist/index.html');
const houseIfc = path.resolve(root, 'fixtures/house.ifc');
const auditIfc = path.resolve(root, 'fixtures/audit-metres-rotated.ifc');
const chrome = [process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium']
  .filter(Boolean).find((p) => { try { return fs.existsSync(p); } catch { return false; } });
const available = fs.existsSync(distHtml) && !!chrome;
const skip = available ? false : 'нужны dist/index.html (npm run build) и Chrome/Edge (или CHROME_PATH)';

const b64 = (p) => fs.readFileSync(p).toString('base64');

test('e2e: IFC-загрузка, 3D, этажи, размещение, сохранение, офлайн', { skip }, async (t) => {
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ executablePath: chrome, headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const external = [];
  page.on('request', (req) => { const u = req.url(); if (!u.startsWith('file:') && !u.startsWith('data:') && !u.startsWith('blob:')) external.push(u); });
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  page.on('dialog', (d) => { pageErrors.push('DIALOG: ' + d.message()); d.dismiss().catch(() => {}); });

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
        return { sel: window.__poc.getSelectedElement(), id: w.id, emissive: m.material.emissive.getHex() };
      });
      assert.equal(r.sel, r.id);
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
      assert.ok(r.ok, 'не удалось попасть по стене/перекрытию');
      assert.equal(r.after, r.before + 1, 'точка не добавилась');
      assert.ok(Math.abs(r.pt.position.x - r.pick.ifcPoint.x) < 1, 'X: ' + r.pt.position.x + ' vs ' + r.pick.ifcPoint.x);
      assert.ok(Math.abs(r.pt.position.y - r.pick.ifcPoint.y) < 1, 'Y: ' + r.pt.position.y + ' vs ' + r.pick.ifcPoint.y);
      assert.equal(Math.round(r.pt.heightFromFloorMm), 300, 'высота от пола');
    });

    await t.test('детерминированное размещение: координаты, высота и расстояния до углов', async () => {
      const r = await page.evaluate(() => {
        window.__poc.clearElectrical();
        const south = window.__poc.getElements('wall').find((e) => Math.abs(e.dims.x - 8000) < 5 && Math.abs(e.dims.y - 200) < 5 && e.center.y < 300);
        const res = window.__poc.placePoint({ type: 'socket', elementId: south.id, x: 2000, y: 200, heightMm: 300 });
        const pt = res.point;
        const g = window.__poc.pointWorld(pt.id);
        return { res, pt, g };
      });
      assert.equal(r.res.ok, true, JSON.stringify(r.res));
      assert.deepEqual([r.pt.position.x, r.pt.position.y, r.pt.position.z], [2000, 200, 300]);
      const expDA = Math.hypot(2000, 100);
      assert.ok(Math.abs(r.pt.wall.distanceToCornerAMm - expDA) < 2, 'dA=' + r.pt.wall.distanceToCornerAMm + ' ожид ' + expDA);
      assert.ok(Math.abs(r.pt.wall.offsetMm - 100) < 2, 'offset=' + r.pt.wall.offsetMm);
      assert.equal(r.pt.wall.accuracy, 'exact');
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
      assert.equal(r.totals.interStoreyCables, 0);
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
      assert.ok(r.cam.position.y > 3, 'камера сверху: ' + JSON.stringify(r.cam));
    });

    // ---------------------------------------------------------------------
    // P1/P2 регрессии по ревью
    // ---------------------------------------------------------------------
    await t.test('XSS: имя элемента IFC выводится как ТЕКСТ, а не HTML', async () => {
      const evil = fs.readFileSync(houseIfc, 'utf8')
        .replace("'South wall L1'", `'<img src=x onerror="window.__xss=1">'`);
      const r = await page.evaluate(async (text) => {
        window.__xss = undefined;
        const bytes = new TextEncoder().encode(text);
        const res = await window.__poc.loadBytes(bytes, 'evil-name.ifc');
        if (!res.ok) return { loaded: false, error: res.error };
        const w = window.__poc.getElements('wall')[0];
        window.__poc.selectElement(w.id);
        await new Promise((r2) => setTimeout(r2, 250));
        const card = document.getElementById('selection-card');
        return {
          loaded: true,
          xss: window.__xss ?? null,
          headText: card.querySelector('h4')?.textContent ?? '',
          headHTML: card.querySelector('h4')?.innerHTML ?? '',
          scriptTags: card.querySelectorAll('script, img').length,
        };
      }, evil);
      assert.equal(r.loaded, true, JSON.stringify(r.error));
      assert.equal(r.xss, null, 'XSS-пейлоад из IFC не должен исполняться');
      assert.match(r.headText, /<img src=x onerror=/, 'текст должен отображаться буквально');
      assert.equal(r.headHTML.includes('<img'), false, 'в разметке не должно быть <img>: ' + r.headHTML);
      assert.equal(r.scriptTags, 0, 'в карточке не должно быть посторонних узлов');
    });

    await t.test('XSS: вредоносный electrical.json отклоняется без изменения состояния', async () => {
      const r = await page.evaluate(() => {
        window.__xss = undefined;
        const good = window.__poc.getElectrical();
        const before = window.__poc.getState().pointCount;
        const evil = JSON.parse(JSON.stringify(good));
        evil.points = [{ id: '<img src=x onerror="window.__xss=1">', type: 'socket', position: { x: 0, y: 0, z: 300 } }];
        const res1 = window.__poc.importElectricalText(JSON.stringify(evil));
        const res2 = window.__poc.importElectricalText('{ not valid json');
        const after = window.__poc.getState().pointCount;
        return { res1: { ok: res1.ok, code: res1.code }, res2: { ok: res2.ok, code: res2.code }, before, after, xss: window.__xss ?? null };
      });
      assert.equal(r.res1.ok, false);
      assert.equal(r.res1.code, 'BAD_POINT_ID');
      assert.equal(r.res2.ok, false);
      assert.equal(r.res2.code, 'BAD_JSON');
      assert.equal(r.before, r.after, 'состояние не должно меняться');
      assert.equal(r.xss, null);
    });

    await t.test('повреждённые IFC: понятные ошибки, модель не подменяется', async () => {
      const r = await page.evaluate(async () => {
        const before = window.__poc.getState();
        const cases = {};
        const tryLoad = async (bytes, name) => {
          const res = await window.__poc.loadBytes(bytes, name);
          return { ok: res.ok, code: res.error?.code, message: res.error?.message };
        };
        cases.garbage = await tryLoad(new TextEncoder().encode('hello'), 'garbage.ifc');
        cases.empty = await tryLoad(new Uint8Array(0), 'empty.ifc');
        cases.truncated = await tryLoad(
          new TextEncoder().encode('ISO-10303-21;\nHEADER;\nENDSEC;\nDATA;\n#1=IFCPROJECT();'), 'trunc.ifc');
        cases.zip = await tryLoad(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]), 'doc.ifc');
        const after = window.__poc.getState();
        const wallsAlive = window.__poc.getElements('wall').length;
        // старая модель должна остаться работоспособной: ставим точку
        const w = window.__poc.getElements('wall')[0];
        const probe = window.__poc.placePoint({ type: 'socket', elementId: w.id, x: w.center.x, y: w.center.y, heightMm: 300 });
        return {
          cases,
          before: { count: before.elementCount, schema: before.schema },
          after: { count: after.elementCount, schema: after.schema },
          wallsAlive, probeOk: probe.ok,
          status: window.__poc.getStatusText(),
        };
      });
      assert.equal(r.cases.garbage.ok, false);
      assert.equal(r.cases.garbage.code, 'NOT_IFC');
      assert.equal(r.cases.empty.ok, false);
      assert.equal(r.cases.empty.code, 'EMPTY_FILE');
      assert.equal(r.cases.truncated.ok, false);
      assert.equal(r.cases.truncated.code, 'TRUNCATED_IFC');
      assert.equal(r.cases.zip.ok, false);
      assert.equal(r.cases.zip.code, 'NOT_IFC');
      // модель и состояние не подменяются при неудачном импорте
      assert.deepEqual(r.after, r.before, 'модель не должна меняться при ошибке');
      assert.ok(r.wallsAlive > 0, 'старая модель должна остаться в сцене');
      assert.equal(r.probeOk, true, 'старая модель должна оставаться работоспособной');
      assert.match(r.status, /Ошибка импорта/, 'должно быть понятное сообщение: ' + r.status);
    });

    await t.test('лимиты: размер файла и сложность модели отклоняются контролируемо', async () => {
      const r = await page.evaluate(async (b64house) => {
        const res1 = await window.__poc.loadBytes(b64house, 'h.ifc', { maxIfcBytes: 1024 });
        const res2 = await window.__poc.loadBytes(b64house, 'h.ifc', { maxElements: 5 });
        const res3 = await window.__poc.loadBytes(b64house, 'h.ifc', { maxTriangles: 10 });
        const ok = await window.__poc.loadBytes(b64house, 'h.ifc');
        return {
          size: res1.error?.code, elements: res2.error?.code, tris: res3.error?.code, recovered: ok.ok,
          count: ok.state?.elementCount,
        };
      }, b64(houseIfc));
      assert.equal(r.size, 'TOO_LARGE');
      assert.equal(r.elements, 'TOO_COMPLEX');
      assert.equal(r.tris, 'TOO_COMPLEX');
      assert.equal(r.recovered, true, 'после отказов модель должна загружаться');
      assert.equal(r.count, 27);
    });

    await t.test('память: переоткрытие модели не накапливает ресурсы', async () => {
      const r = await page.evaluate(async (b64house) => {
        const samples = [];
        samples.push(window.__poc.getMemory());
        for (let i = 0; i < 4; i++) {
          await window.__poc.loadBytes(b64house, 'reload-' + i + '.ifc');
          samples.push(window.__poc.getMemory());
        }
        return samples.map((s) => ({
          heapMb: Math.round((s.wasmHeapBytes || 0) / 1048576),
          geometries: s.renderer.geometries,
          textures: s.renderer.textures,
          meshes: s.renderer.modelMeshes,
        }));
      }, b64(houseIfc));
      // Первый замер — до перезагрузок (там могут быть маркеры предыдущих
      // подтестов), поэтому стабильность проверяем по замерам после перезагрузки.
      const after = r.slice(1);
      const heaps = after.map((x) => x.heapMb);
      const geoms = after.map((x) => x.geometries);
      // Куча WASM может выйти на плато, но не должна расти линейно.
      assert.ok(heaps[heaps.length - 1] <= Math.max(heaps[0] * 1.5, heaps[0] + 32), 'рост памяти WASM: ' + heaps.join(','));
      // Число GPU-геометрий стабильно (нет утечки при переоткрытии).
      assert.equal(new Set(geoms).size, 1, 'число геометрий меняется: ' + geoms.join(','));
      assert.ok(r.every((x) => x.meshes > 0));
    });

    await t.test('аудит: метры + локальные СК + повёрнутые стены — точные углы', async () => {
      const r = await page.evaluate(async (b64audit) => {
        const res = await window.__poc.loadBytes(b64audit, 'audit.ifc');
        const walls = window.__poc.getElements('wall').map((w) => {
          const plan = window.__poc.getWallPlan(w.id);
          return {
            acc: w.planAccuracy, len: Math.round(plan.lengthMm), th: Math.round(plan.thicknessMm),
            ang: +plan.angleDeg.toFixed(2),
            cx: Math.round((plan.cornerA.x + plan.cornerB.x) / 2),
            cy: Math.round((plan.cornerA.y + plan.cornerB.y) / 2),
          };
        });
        return { ok: res.ok, scaleToMm: res.state?.units?.scaleToMm, walls };
      }, b64(auditIfc));
      assert.equal(r.ok, true);
      assert.equal(r.scaleToMm, 1000, 'модель в метрах должна приводиться к мм');
      const expected = JSON.parse(fs.readFileSync(path.resolve(root, 'fixtures/audit-expected.json'), 'utf8'));
      assert.equal(r.walls.length, 3);
      const byAngle = new Map(r.walls.map((w) => [w.ang, w]));
      for (const [name, exp] of Object.entries(expected.walls)) {
        const w = r.walls.find((x) => Math.abs(x.ang - exp.worldAngleDeg) < 0.6);
        assert.ok(w, `${name}: нет стены с углом ${exp.worldAngleDeg} (есть ${r.walls.map((x) => x.ang)})`);
        assert.equal(w.acc, 'exact', name + ': рамка должна быть точной');
        assert.ok(Math.abs(w.len - exp.lengthMm) <= 2, `${name}: длина ${w.len} vs ${exp.lengthMm}`);
        assert.ok(Math.abs(w.th - exp.thicknessMm) <= 2, `${name}: толщина ${w.th} vs ${exp.thicknessMm}`);
        assert.ok(Math.abs(w.cx - exp.center.x) <= 3 && Math.abs(w.cy - exp.center.y) <= 3,
          `${name}: центр (${w.cx},${w.cy}) vs (${exp.center.x},${exp.center.y})`);
      }
      void byAngle;
    });

    await t.test('привязка к повёрнутой стене: точные расстояния и отказ вне поверхности', async () => {
      const r = await page.evaluate(() => {
        const walls = window.__poc.getElements('wall');
        // Стена W2 (50°) — вторая по expressID.
        const w2 = walls.map((w) => ({ w, plan: window.__poc.getWallPlan(w.id) }))
          .find((x) => Math.abs(x.plan.angleDeg - 50) < 0.6);
        if (!w2) return { error: 'нет стены 50°' };
        const a = (w2.plan.angleDeg * Math.PI) / 180;
        const normal = { x: -Math.sin(a), y: Math.cos(a) };
        const dir = { x: Math.cos(a), y: Math.sin(a) };
        const c = {
          x: (w2.plan.cornerA.x + w2.plan.cornerB.x) / 2,
          y: (w2.plan.cornerA.y + w2.plan.cornerB.y) / 2,
        };
        const half = w2.plan.thicknessMm / 2;
        // На грани, 500 мм от угла A вдоль стены.
        const onFace = {
          x: w2.plan.cornerA.x + dir.x * 500 + normal.x * half,
          y: w2.plan.cornerA.y + dir.y * 500 + normal.y * half,
          z: 300,
        };
        const resOn = window.__poc.placePoint({ type: 'socket', elementId: w2.w.id, position: onFace, heightMm: 300 });
        const far = { x: c.x + normal.x * 2000, y: c.y + normal.y * 2000, z: 300 };
        const resFar = window.__poc.placePoint({ type: 'socket', elementId: w2.w.id, position: far, heightMm: 300 });
        return { resOn, resFar };
      });
      assert.ok(!r.error, r.error);
      assert.equal(r.resOn.ok, true, JSON.stringify(r.resOn));
      const wall = r.resOn.point.wall;
      assert.equal(wall.accuracy, 'exact');
      assert.ok(Math.abs(wall.alongMm - 500) < 1, 'along=' + wall.alongMm);
      assert.ok(Math.abs(wall.offsetMm - 60) < 1, 'offset=' + wall.offsetMm);
      assert.ok(Math.abs(wall.distanceToCornerAMm - Math.hypot(500, 60)) < 1, 'dA=' + wall.distanceToCornerAMm);
      assert.equal(r.resFar.ok, false);
      assert.equal(r.resFar.code, 'POINT_OUT_OF_SURFACE');
    });

    await t.test('межэтажная трасса: стояк, пометки и отдельный учёт', async () => {
      const r = await page.evaluate(() => {
        const walls = window.__poc.getElements('wall');
        const planOf = (id) => window.__poc.getWallPlan(id);
        const center = (p) => ({ x: (p.cornerA.x + p.cornerB.x) / 2, y: (p.cornerA.y + p.cornerB.y) / 2 });
        const groundWall = walls.find((w) => w.storeyId === walls[0].storeyId && Math.abs(planOf(w.id).angleDeg - 20) < 0.6);
        const upperWall = walls.find((w) => {
          const pl = planOf(w.id);
          return Math.abs(pl.angleDeg - 110) < 0.6;
        });
        window.__poc.clearElectrical();
        const cG = center(planOf(groundWall.id));
        const cU = center(planOf(upperWall.id));
        const panel = window.__poc.placePoint({ type: 'panel', elementId: groundWall.id, position: { ...cG, z: 1600 }, heightMm: 1600 });
        const up = window.__poc.placePoint({ type: 'socket', elementId: upperWall.id, position: { ...cU, z: 3300 }, heightMm: 300 });
        const cables = window.__poc.buildCables({ cableHeightMm: 2300, slackPercent: 10 });
        const spec = window.__poc.getSpecification();
        return {
          panelOk: panel.ok, upOk: up.ok,
          cable: cables[0] ? {
            interStorey: cables[0].interStorey, throughSlab: cables[0].throughSlab,
            riserMm: cables[0].riserMm, lengthMm: cables[0].lengthMm, waypoints: cables[0].waypoints.length,
          } : null,
          totals: spec.totals,
        };
      });
      assert.equal(r.panelOk, true);
      assert.equal(r.upOk, true);
      assert.ok(r.cable, 'межэтажный кабель должен быть построен');
      assert.equal(r.cable.interStorey, true);
      assert.equal(r.cable.throughSlab, true);
      assert.equal(r.cable.riserMm, 3000, 'стояк равен разнице отметок этажей');
      assert.equal(r.cable.waypoints, 5);
      assert.equal(r.totals.interStoreyCables, 1);
    });

    await t.test('неизвестная отметка этажа: участок не строится, причина видна', async () => {
      const r = await page.evaluate(() => {
        const data = window.__poc.getElectrical();
        // Подменяем этаж на несуществующий: отметка неизвестна.
        const clone = JSON.parse(JSON.stringify(data));
        for (const p of clone.points) p.storeyId = 999;
        const imported = window.__poc.importElectricalText(JSON.stringify(clone));
        const cables = window.__poc.buildCables({ cableHeightMm: 2300 });
        const spec = window.__poc.getSpecification();
        return { imported: imported.ok, cables: cables.length, skipped: spec.totals.skippedCables };
      });
      assert.equal(r.imported, true);
      assert.equal(r.cables, 0, 'неподдерживаемый сценарий не должен давать кабель');
      assert.ok(r.skipped > 0, 'причина пропуска должна фиксироваться');
    });

    await t.test('повторное открытие одного файла даёт тот же результат', async () => {
      const r = await page.evaluate(async (b64house) => {
        const results = [];
        for (let i = 0; i < 3; i++) {
          const res = await window.__poc.loadBytes(b64house, 'same.ifc');
          results.push({ ok: res.ok, count: res.state.elementCount, walls: res.state.elementCounts.wall });
        }
        return results;
      }, b64(houseIfc));
      assert.ok(r.every((x) => x.ok));
      assert.equal(new Set(r.map((x) => x.count)).size, 1, 'количество элементов должно совпадать');
      assert.equal(new Set(r.map((x) => x.walls)).size, 1);
    });

    await t.test('производительность: время разбора/построения зафиксировано', async () => {
      const st = await page.evaluate(() => window.__poc.getStats());
      assert.ok(typeof st.parseMs === 'number' && st.parseMs > 0, 'parseMs: ' + st.parseMs);
      assert.ok(st.parseMs < 60000, 'разбор слишком долгий: ' + st.parseMs);
      assert.ok(st.triangles > 0);
    });

    await t.test('нет ошибок страницы и диалогов', () => {
      assert.deepEqual(pageErrors, []);
    });
  } finally {
    await browser.close();
  }
});
