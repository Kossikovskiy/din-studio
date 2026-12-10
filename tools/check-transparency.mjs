// Воспроизводимая проверка композитинга прозрачных BatchedMesh.
//
// REV-0001 №16: при depthWrite=true порядок батчей (сортировка по центроиду)
// решает, какая прозрачная категория перекроет другую, и часть геометрии
// исчезает. Проверка на реальной IFC-модели (house.ifc из приложения):
//  - у всех прозрачных батчей depthWrite=false, у непрозрачных true;
//  - непрозрачные батчи рисуются до прозрачных;
//  - при эмуляции полупрозрачных wall/slab/window (opacity 0.3, как в отчёте
//    ревью) каждая прозрачная категория даёт вклад в кадр;
//  - после обращения порядка прозрачных батчей ни одна категория не исчезает.
//
// Запуск: npm run build && npm run check:transparency
// Нужен установленный Chrome (или CHROME_PATH). Скриншот:
// docs/screenshots/alpha-5-ifc-ux/08-transparency.png

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { chromium } from 'playwright-core';

const ROOT = resolve(process.cwd());
const DIST = join(ROOT, 'dist', 'index.html');
if (!existsSync(DIST)) {
  console.error('FAIL нет dist/index.html — сначала выполните npm run build');
  process.exit(1);
}

const candidates = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  `${process.env.LOCALAPPDATA || ''}/Google/Chrome/Application/chrome.exe`,
].filter(Boolean);
const executablePath = candidates.find((p) => existsSync(p));
if (!executablePath) {
  console.error('FAIL Chrome не найден. Укажите CHROME_PATH=/путь/к/chrome(.exe).');
  process.exit(1);
}

const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.wasm': 'application/wasm' };
const server = createServer(async (req, res) => {
  const path = decodeURIComponent((req.url || '/').split('?')[0]);
  if (path === '/' || path === '/index.html') {
    res.writeHead(200, { 'content-type': mime['.html'] });
    res.end(await readFile(DIST));
    return;
  }
  res.writeHead(404);
  res.end('not found');
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const url = `http://127.0.0.1:${server.address().port}/`;

const failures = [];
function check(name, ok, extra = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);
  if (!ok) failures.push(name);
}

const browser = await chromium.launch({
  executablePath,
  headless: true,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--enable-webgl'],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const pageErrors = [];
page.on('pageerror', (err) => pageErrors.push(String(err)));

try {
  await page.goto(url, { waitUntil: 'load', timeout: 60000 });
  await page.waitForTimeout(800);
  // На чистом профиле приложение показывает стартовый экран.
  const example = page.getByRole('button', { name: /Открыть пример/ });
  if (await example.count()) await example.first().click();
  await page.getByRole('button', { name: 'IFC 3D' }).click();
  await page.waitForSelector('#ifc-app');
  await page.waitForFunction(() => !!window.__poc, null, { timeout: 30000 });

  const load = await page.evaluate(async () => {
    const ok = await window.__poc.app.loadDefaultModel();
    return { ok, error: window.__poc.app.lastError, state: window.__poc.getState() };
  });
  check('модель house.ifc загружена', load.ok, `${load.state.elementCount} элементов, ${load.state.triangleCount} треугольников`);
  check('в модели есть прозрачные помещения', (load.state.elementCounts?.space || 0) > 0);

  const hasTransparent = await page.evaluate(() => window.__poc.app.viewer._batches.some((b) => b.material.transparent));
  check('в сцене есть прозрачные батчи', hasTransparent);

  const stats = await page.evaluate(() => {
    const app = window.__poc.app;
    const v = app.viewer;
    const spaceCat = 'space';
    const emulated = ['wall', 'slab', 'window', spaceCat];
    const result = { batches: [], checks: {}, contributions: {}, order: '' };

    // Эмуляция полупрозрачных конструкций на реальной IFC-геометрии:
    // в house.ifc нет материалов с Transparency, поэтому задаём opacity
    // исходным мешам и пересобираем батчи штатным setModel(). Так проверяется
    // именно правило приложения «transparent → depthWrite:false», а не ручная
    // подмена материала в тесте.
    for (const m of app.model.meshes) {
      if (m.category === 'wall' || m.category === 'slab' || m.category === 'window') m.opacity = 0.3;
    }
    v.setModel(app.model);

    for (const b of v._batches) {
      result.batches.push({
        category: b.userData.category,
        transparent: b.material.transparent,
        depthWrite: b.material.depthWrite,
        opacity: b.material.opacity,
        count: b.instanceCount ?? b.count ?? null,
      });
    }

    v.setCategoryVisible(spaceCat, false);
    // Крыша непрозрачна и закрывает интерьер: для проверки прозрачных
    // помещений смотрим «кукольный дом» сверху, как при инспекции модели.
    v.setCategoryVisible('roof', false);
    v.setIsoView();
    v.resetView();

    const gl = v.renderer.getContext();
    const renderFrame = () => {
      v.renderer.render(v.scene, v.camera);
      const w = gl.drawingBufferWidth;
      const h = gl.drawingBufferHeight;
      const buf = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
      return buf;
    };
    const diff = (a, b, threshold = 10) => {
      let n = 0;
      for (let i = 0; i < a.length; i += 4) {
        if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > threshold) n++;
      }
      return n;
    };

    v.setCategoryVisible(spaceCat, false);
    const withoutSpace = renderFrame();
    v.setCategoryVisible(spaceCat, true);
    const withSpace = renderFrame();

    result.checks.spaceContribution = diff(withoutSpace, withSpace);

    const measure = () => {
      const base = renderFrame();
      const out = {};
      for (const cat of emulated) {
        v.setCategoryVisible(cat, false);
        const hidden = renderFrame();
        // Для 16%-помещений вклад в цвет невелик, поэтому считаем и по
        // низкому порогу: важно, что слой не исчезает, а не яркость.
        out[cat] = { t2: diff(base, hidden, 2), t6: diff(base, hidden, 6), t10: diff(base, hidden, 10) };
        v.setCategoryVisible(cat, true);
      }
      return out;
    };
    result.contributions.normal = measure();

    // Обратный порядок отрисовки прозрачных батчей.
    const transparent = v._batches.filter((b) => b.material.transparent);
    transparent.forEach((b, i) => { b.renderOrder = 100 - i; });
    const reversed = renderFrame();
    result.checks.orderDiff = diff(withSpace, reversed);
    result.contributions.reversed = measure();

    // Порядок вызовов: все непрозрачные батчи должны идти до прозрачных.
    const seen = [];
    for (const b of v._batches) b.onBeforeRender = () => seen.push(b.material.transparent ? 'T' : 'O');
    v.renderer.render(v.scene, v.camera);
    for (const b of v._batches) b.onBeforeRender = () => {};
    result.order = seen.join('');

    // Вернуть прямой порядок и нормальную видимость для скриншота.
    transparent.forEach((b, i) => { b.renderOrder = i; });
    v.setCategoryVisible(spaceCat, true);
    v.setIsoView();
    v.resetView();
    v.renderer.render(v.scene, v.camera);

    result.pixels = gl.drawingBufferWidth * gl.drawingBufferHeight;
    return result;
  });

  const transparentBatches = stats.batches.filter((b) => b.transparent);
  const opaqueBatches = stats.batches.filter((b) => !b.transparent);
  check('прозрачные батчи: transparent=true', transparentBatches.length > 0);
  const transparentCategories = new Set(transparentBatches.map((b) => b.category));
  check(
    'эмуляция прозрачности: wall/slab/window стали прозрачными',
    ['wall', 'slab', 'window'].every((c) => transparentCategories.has(c)),
    [...transparentCategories].join(', '),
  );
  check(
    'прозрачные батчи не пишут глубину',
    transparentBatches.every((b) => b.depthWrite === false),
    transparentBatches.map((b) => `${b.category}:${b.depthWrite}`).join(', '),
  );
  check('непрозрачные батчи пишут глубину', opaqueBatches.every((b) => b.depthWrite === true));

  const firstTransparent = stats.order.indexOf('T');
  const lastOpaque = stats.order.lastIndexOf('O');
  check('непрозрачные батчи рисуются до прозрачных', firstTransparent > lastOpaque && lastOpaque >= 0, stats.order);

  const minPixels = Math.max(100, Math.round(stats.pixels * 0.0002));
  for (const cat of ['space', 'wall', 'slab', 'window']) {
    const normal = stats.contributions.normal[cat]?.t2 || 0;
    const reversed = stats.contributions.reversed[cat]?.t2 || 0;
    check(
      `категория «${cat}» видна в обоих порядках`,
      normal >= minPixels && reversed >= minPixels,
      `normal=${normal}, reversed=${reversed}, порог=${minPixels}`,
    );
  }

  const orderRatio = stats.checks.orderDiff / stats.pixels;
  check('обратный порядок не скрывает прозрачную геометрию', orderRatio < 0.5, `${(orderRatio * 100).toFixed(1)}% пикселей изменилось`);

  await page.screenshot({ path: join(ROOT, 'docs', 'screenshots', 'alpha-5-ifc-ux', '08-transparency.png') });
  check('нет ошибок страницы', pageErrors.length === 0, pageErrors.join('; '));
} finally {
  await browser.close();
  await new Promise((done) => server.close(done));
}

if (failures.length) {
  console.error(`FAIL всего: ${failures.length}`);
  process.exit(1);
}
console.log('PASS проверка прозрачности завершена');
