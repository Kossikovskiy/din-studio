// Проверка REV-0001 №17: авторасчёт кабелей не запускается безусловно,
// не перезаписывает статус действия и не вызывает setCables() дважды.
//
// Запуск: npm run build && npm run check:cables
// Нужен Chrome (или CHROME_PATH). Сценарий: house.ifc, две точки на стене,
// ручной кабель; затем refresh/import/явный расчёт с подсчётом вызовов.

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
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

const server = createServer(async (req, res) => {
  const path = decodeURIComponent((req.url || '/').split('?')[0]);
  if (path === '/' || path === '/index.html') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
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
  const example = page.getByRole('button', { name: /Открыть пример/ });
  if (await example.count()) await example.first().click();
  await page.getByRole('button', { name: 'IFC 3D' }).click();
  await page.waitForSelector('#ifc-app');
  await page.waitForFunction(() => !!window.__poc, null, { timeout: 30000 });

  const loaded = await page.evaluate(() => window.__poc.app.loadDefaultModel());
  check('модель house.ifc загружена', loaded);

  const result = await page.evaluate(() => {
    const app = window.__poc.app;
    const v = app.viewer;
    const out = {};
    const canvas = document.querySelector('#canvas canvas');
    const rect = canvas.getBoundingClientRect();

    const findSurface = (fromY) => {
      for (let y = fromY; y < rect.bottom - 60; y += 16) {
        for (let x = rect.left + 60; x < rect.right - 60; x += 16) {
          const hit = v.pick(x, y);
          if (!hit || hit.kind !== 'element') continue;
          if (['wall', 'slab', 'covering', 'member', 'plate', 'proxy'].includes(hit.category)) return [x, y];
        }
      }
      return null;
    };

    const placed = [];
    for (let i = 0; i < 2; i++) {
      const spot = findSurface(rect.top + 80 + i * 80);
      if (!spot) break;
      const p = app.placeAtScreen(placed.length ? 'switch' : 'socket', spot[0], spot[1], 300);
      if (p) placed.push(p.id);
    }
    out.placed = placed.length;
    if (placed.length < 2) return out;

    app.connectPoints(placed[0], placed[1]);
    out.cablesAfterConnect = app.state.cables.length;
    out.manual = app.state.cables.filter((c) => c.manual).length;

    let setCableCalls = 0;
    let buildCalls = 0;
    const origSetCables = v.setCables.bind(v);
    const origBuild = app.buildCables.bind(app);
    v.setCables = (...args) => { setCableCalls++; return origSetCables(...args); };
    app.buildCables = (...args) => { buildCalls++; return origBuild(...args); };
    const reset = () => { setCableCalls = 0; buildCalls = 0; };
    const status = () => document.querySelector('#status')?.textContent || '';

    app.setStatus('Проверка статуса');
    reset();
    app._refreshElectrical({ rebuild: true });
    out.refreshRebuild = { buildCalls, setCableCalls, status: status(), cables: app.state.cables.length };

    app.setStatus('Проверка статуса');
    reset();
    app._refreshElectrical();
    out.refreshPlain = { buildCalls, setCableCalls, status: status(), cables: app.state.cables.length };

    reset();
    app.loadElectrical(app.getElectricalData());
    out.load = { buildCalls, setCableCalls, cables: app.state.cables.length, status: status() };

    reset();
    app.buildCables();
    out.explicit = { buildCalls, setCableCalls, status: status() };

    // Размещение точки не должно затирать сообщение инструмента.
    reset();
    const spot = findSurface(rect.top + 220);
    app.setStatus('Подсказка инструмента');
    const before = status();
    const extra = spot ? app.placeAtScreen('socket', spot[0], spot[1], 300) : null;
    out.place = { ok: !!extra, before, after: status(), setCableCalls, buildCalls };

    v.setCables = origSetCables;
    app.buildCables = origBuild;
    return out;
  });

  check('две точки размещены', result.placed === 2, `placed=${result.placed}`);
  check('ручной кабель создан', result.cablesAfterConnect === 1 && result.manual === 1, JSON.stringify(result));
  check(
    'refresh(rebuild): один buildCables, один setCables, статус сохранён',
    result.refreshRebuild?.buildCalls === 1 &&
      result.refreshRebuild?.setCableCalls === 1 &&
      result.refreshRebuild?.status === 'Проверка статуса',
    JSON.stringify(result.refreshRebuild),
  );
  check(
    'refresh без rebuild: авторасчёта нет, один setCables',
    result.refreshPlain?.buildCalls === 0 && result.refreshPlain?.setCableCalls === 1 && result.refreshPlain?.cables === 1,
    JSON.stringify(result.refreshPlain),
  );
  check(
    'импорт: авторасчёта нет, двойного setCables нет',
    result.load?.buildCalls === 0 && result.load?.setCableCalls === 1 && result.load?.cables === 1,
    JSON.stringify(result.load),
  );
  check(
    'явный расчёт сообщает результат',
    result.explicit?.buildCalls === 1 &&
      result.explicit?.setCableCalls === 1 &&
      /Построено кабельных участков/.test(result.explicit?.status || ''),
    JSON.stringify(result.explicit),
  );
  check(
    'сообщение инструмента после размещения не перезаписано',
    result.place?.ok === true && result.place?.after === result.place?.before,
    JSON.stringify(result.place),
  );
  check('нет ошибок страницы', pageErrors.length === 0, pageErrors.join('; '));
} finally {
  await browser.close();
  await new Promise((done) => server.close(done));
}

if (failures.length) {
  console.error(`FAIL всего: ${failures.length}`);
  process.exit(1);
}
console.log('PASS проверка авторасчёта кабелей завершена');
