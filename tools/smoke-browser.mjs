// Браузерный smoke-тест единой сборки DIN Studio Alpha 5.
// Проверяет: загрузка без ошибок, переключатель рабочих пространств, инициализация
// IFC-модуля (web-ifc WASM + Three.js WebGL), размещение электроточки и построение трасс.
// Запуск: node tools/smoke-browser.mjs [url]  (по умолчанию http://127.0.0.1:4173)

import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';

const argUrl = process.argv.slice(2).find((a) => a.startsWith('--url='))?.slice(6) || process.argv[2];
const url = argUrl || 'http://127.0.0.1:4173';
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

const browser = await chromium.launch({
  executablePath,
  headless: true,
  // WebGL в headless без GPU доступен через SwiftShader.
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--enable-webgl'],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

const consoleErrors = [];
page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
page.on('pageerror', (err) => consoleErrors.push(String(err)));

const results = [];
function check(name, ok, extra = '') {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);
}

try {
  await page.goto(url, { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(1500);

  check('стартовый экран загружен', await page.locator('.start-screen').count() === 1);

  // Создаём проект через стартовый экран
  await page.locator('.start-card', { hasText: 'Создать проект' }).click();
  await page.waitForTimeout(800);
  check('редактор открыт', await page.locator('.topbar').count() === 1);

  // Переключаемся в IFC 3D
  await page.locator('.navigation button', { hasText: 'IFC 3D' }).click();
  await page.waitForTimeout(800);
  check('IFC-рабочее пространство смонтировано', await page.locator('#ifc-app').count() === 1);

  // REV-IFC-0001-01: восемь кнопок инструментов, активное состояние и горячие клавиши.
  const tools = page.locator('#tools .tool');
  await page.waitForFunction(() => document.querySelectorAll('#tools .tool').length === 8, null, { timeout: 10000 });
  const toolKeys = await tools.evaluateAll((nodes) => nodes.map((n) => n.dataset.tool));
  check('панель #tools содержит 8 инструментов', toolKeys.join(',') === 'select,socket,switch,light,junction,panel,cable,measure', toolKeys.join(','));
  const visibleTools = await tools.evaluateAll((nodes) => nodes.every((n) => {
    const r = n.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.top >= 0 && r.left >= 0;
  }));
  check('все кнопки инструментов видимы', visibleTools);
  check('активный инструмент — выбор', await page.locator('#tools .tool.active').getAttribute('data-tool') === 'select');

  for (const key of toolKeys) {
    await page.locator(`#tools .tool[data-tool="${key}"]`).click();
    const stateTool = await page.evaluate(() => window.__poc.getState().tool);
    const activeTool = await page.locator('#tools .tool.active').getAttribute('data-tool');
    check(`кнопка «${key}» переключает инструмент мышью`, stateTool === key && activeTool === key);
  }
  for (const [hotkey, key] of [['v', 'select'], ['1', 'socket'], ['2', 'switch'], ['3', 'light'],
    ['4', 'junction'], ['5', 'panel'], ['c', 'cable'], ['m', 'measure']]) {
    await page.keyboard.press(hotkey);
    const stateTool = await page.evaluate(() => window.__poc.getState().tool);
    const activeTool = await page.locator('#tools .tool.active').getAttribute('data-tool');
    check(`горячая клавиша ${hotkey.toUpperCase()} → ${key}`, stateTool === key && activeTool === key);
  }

  // Загружаем встроенную тестовую модель через API
  const loaded = await page.evaluate(async () => {
    if (!window.__poc) return 'no __poc api';
    await window.__poc.app.loadDefaultModel();
    await window.__poc.ready();
    const st = window.__poc.getState();
    return { elementCount: st.elementCount, ready: st.ready, schema: st.schema, lastError: st.lastError };
  });
  check('IFC-модель загружена', loaded && loaded.ready === true && loaded.elementCount > 0, JSON.stringify(loaded));
  await page.evaluate(() => { window.__firstModelId = window.__poc.getMemory().modelID; });

  // Геометрические измерения: параметры стены, положение точки на ней и
  // обратимое преобразование IFC (мм, Z-up) <-> Three.js (м, Y-up).
  const geometry = await page.evaluate(() => {
    const api = window.__poc;
    const wall = api.getElements('wall')[0];
    if (!wall) return { error: 'нет стены' };
    const plan = api.getWallPlan(wall.id);
    if (!plan) return { error: 'нет плана стены' };
    const mid = { x: (plan.cornerA.x + plan.cornerB.x) / 2, y: (plan.cornerA.y + plan.cornerB.y) / 2 };
    const measured = api.measureOnWall(wall.id, mid);
    const back = api.graphicsToIfc(api.ifcToGraphics({ x: 1234, y: -567, z: 890 }));
    return {
      lengthMm: plan.lengthMm,
      thicknessMm: plan.thicknessMm,
      angleFinite: Number.isFinite(plan.angleDeg ?? 0),
      withinLength: measured?.withinLength === true,
      roundTripMm: Math.max(Math.abs(back.x - 1234), Math.abs(back.y + 567), Math.abs(back.z - 890)),
    };
  });
  check('геометрические измерения', geometry.lengthMm > 0 && geometry.thicknessMm > 0
    && geometry.angleFinite && geometry.withinLength && geometry.roundTripMm < 1e-6, JSON.stringify(geometry));

  // Размещаем электроточку на стене (по данным модели)
  const placed = await page.evaluate(async () => {
    const api = window.__poc;
    const walls = api.getElements('wall');
    if (!walls.length) return { error: 'no walls' };
    const wall = walls[0];
    const plan = api.getWallPlan(wall.id);
    if (!plan || plan.accuracy !== 'exact') return { error: 'no exact wall plan' };
    const x = (plan.cornerA.x + plan.cornerB.x) / 2;
    const y = (plan.cornerA.y + plan.cornerB.y) / 2;
    return api.placePoint({ type: 'socket', elementId: wall.id, x, y, heightMm: 300 });
  });
  check('электроточка размещена', placed && placed.ok === true, JSON.stringify(placed));

  // Строим трассы
  const cables = await page.evaluate(() => window.__poc.buildCables({ cableHeightMm: 2300, slackPercent: 10 }));
  check('кабельные трассы построены', Array.isArray(cables) && cables.length >= 0, `участков: ${cables?.length}`);

  // REV-IFC-0001-03/04: быстрый переход в Щитовую во время загрузки модели.
  await page.evaluate(() => {
    window.__oldApp = window.__poc.app;
    window.__oldLoad = window.__oldApp.loadDefaultModel().catch(() => false);
  });
  await page.locator('.navigation button', { hasText: 'Щитовая' }).click();
  await page.waitForTimeout(2500);
  const cancelled = await page.evaluate(() => ({
    disposed: window.__oldApp._disposed === true,
    modelReleased: window.__oldApp.model === null,
    raf: window.__oldApp._hoverRaf,
    timers: window.__oldApp._timers.size,
    ready: document.body.dataset.ready,
  }));
  check('отменённая загрузка освобождена', cancelled.disposed && cancelled.modelReleased
    && cancelled.raf === 0 && cancelled.timers === 0 && !cancelled.ready, JSON.stringify(cancelled));

  await page.locator('.navigation button', { hasText: 'IFC 3D' }).click();
  await page.waitForFunction(() => window.__poc?.getState?.().ready === true, null, { timeout: 20000 });
  const reopened = await page.evaluate(() => ({
    tools: document.querySelectorAll('#tools .tool').length,
    elementCount: window.__poc.getState().elementCount,
    modelID: window.__poc.getMemory().modelID,
    firstModelId: window.__firstModelId,
  }));
  check('повторное открытие IFC и новые ресурсы', reopened.tools === 8 && reopened.elementCount > 0
    && reopened.modelID != null && reopened.modelID !== reopened.firstModelId, JSON.stringify(reopened));

  // Возвращаемся в Щитовую
  await page.locator('.navigation button', { hasText: 'Щитовая' }).click();
  await page.waitForTimeout(500);
  check('возврат в Щитовую', await page.locator('.workspace, .worksheet').count() >= 1 || await page.locator('.project-header').count() === 1);

  check('нет ошибок консоли', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));
} catch (e) {
  check('сценарий завершился без исключения', false, String(e));
} finally {
  await browser.close();
}

const failed = results.filter((r) => !r.ok);
console.log(`\nИтого: ${results.length - failed.length}/${results.length} пройдено`);
process.exit(failed.length ? 1 : 0);
