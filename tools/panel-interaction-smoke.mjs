// Проверка взаимодействия «аппарат ↔ DIN-рейка» и «конец жилы ↔ контакт» в настоящем браузере.
// Требует playwright-core (как tools/smoke-browser.mjs) и собранного приложения:
//   npm run build && npm run preview -- --port 4173
//   npm run test:smoke -- <каталог отчёта>
// Отчёт (JSON) и скриншоты пишутся в каталог из первого аргумента (по умолчанию — временный).
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const url = process.env.APP_URL || 'http://127.0.0.1:4173/';
const reportDir = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'panel-smoke-'));
fs.mkdirSync(reportDir, { recursive: true });
const executablePath = process.env.CHROME_PATH || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(candidate => fs.existsSync(candidate));
if (!executablePath) throw new Error('Не найден Chrome/Edge. Укажите путь в CHROME_PATH.');
const reportFile = path.join(reportDir, 'panel-interaction-report.json');
const report = { url, steps: [], problems: [] };
const save = () => fs.writeFileSync(reportFile, JSON.stringify(report, null, 1), 'utf8');
const step = (name, data) => { report.steps.push({ name, ...data }); save(); };
const METER = 18;

const browser = await chromium.launch({ executablePath, headless: true });
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
page.on('pageerror', error => { report.problems.push('pageerror: ' + error.message); save(); });
page.on('dialog', dialog => dialog.accept());
page.setDefaultTimeout(15000);

const boardGroup = `[...document.querySelectorAll('svg')].find(s => (s.getAttribute('aria-label') || '').startsWith('\u0420\u0430\u0431\u043e\u0447'))`;
const toScreen = (x, y) => page.evaluate(([x, y, selector]) => {
  const svg = eval(selector);
  const group = [...svg.querySelectorAll('g')].find(g => (g.getAttribute('transform') || '').includes('scale('));
  const point = new DOMPoint(x, y).matrixTransform(group.getScreenCTM());
  return { x: point.x, y: point.y };
}, [x, y, boardGroup]);
const scalePercent = () => page.evaluate(selector => {
  const svg = eval(selector);
  const group = [...svg.querySelectorAll('g')].find(g => (g.getAttribute('transform') || '').includes('scale('));
  return new DOMPoint(100, 0).matrixTransform(group.getScreenCTM()).x - new DOMPoint(0, 0).matrixTransform(group.getScreenCTM()).x;
}, boardGroup);
const rails = () => page.$$eval('rect[data-panel-part="rail"]', list => list.map(r => ({ x: +r.getAttribute('x'), y: +r.getAttribute('y'), width: +r.getAttribute('width'), height: +r.getAttribute('height') })));
const device = id => page.$eval(`[data-device="${id}"]`, g => {
  const [, x, y] = /translate\(([-\d.]+),\s*([-\d.]+)\)/.exec(g.getAttribute('transform'));
  const box = g.getBBox();
  return { x: +x, y: +y, width: box.width, height: box.height };
});
const contacts = () => page.$$eval('.port-target', list => list.map((el, i) => {
  const [, x, y] = /translate\(([-\d.]+),\s*([-\d.]+)\)/.exec(el.getAttribute('transform'));
  return { i, x: +x, y: +y };
}));
const handles = () => page.$$eval('[data-wire-end]', list => list.map(h => ({ end: h.getAttribute('data-wire-end'), cx: +h.getAttribute('cx'), cy: +h.getAttribute('cy') })));
const drag = async (from, to) => {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 8 });
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(150);
};
const onGrid = (value, origin) => Math.abs((value - origin) / METER - Math.round((value - origin) / METER)) < 1e-6;

try {
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.locator('.start-card').nth(0).click();
  await page.waitForTimeout(300);
  await page.locator('button[title="\u041d\u043e\u0432\u044b\u0439 \u043f\u0440\u043e\u0435\u043a\u0442 \u0438\u043b\u0438 \u043f\u0440\u0438\u043c\u0435\u0440"]').click();
  await page.getByRole('button', { name: '\u0413\u0435\u043d\u0435\u0440\u0430\u0442\u043e\u0440 \u0449\u0438\u0442\u0430' }).click();
  await page.evaluate(() => document.querySelector('.overlay .button.primary').click());
  await page.waitForTimeout(600);
  const railList = await rails();
  step('panel created', { rails: railList.length, first: railList[0], second: railList[1] });
  if (railList.length < 3) throw new Error('rails not rendered');

  await page.getByRole('button', { name: /DKC/ }).first().click();
  await page.waitForTimeout(300);
  const items = page.locator('.catalog-item');
  for (let i = 0; i < Math.min(await items.count(), 4); i += 1) { await items.nth(i).click(); await page.waitForTimeout(150); }
  const ids = await page.$$eval('[data-device]', list => list.map(g => g.getAttribute('data-device')));
  step('devices added', { ids: ids.length });
  if (ids.length < 2) throw new Error('devices not added');

  const first = await device(ids[0]);
  const modelHeight = 2 * (railList[0].y + 9 - first.y);
  step('auto placement uses the module grid', { device: first, modelHeight, rail: railList[0], gridAligned: onGrid(first.x, railList[0].x) });
  if (!onGrid(first.x, railList[0].x)) report.problems.push('auto placement is not on the module grid: x=' + first.x);

  const target = railList[1];
  await drag(await toScreen(first.x + first.width / 2, first.y + first.height / 2), await toScreen(target.x + 47, target.y + 9 + 22));
  const moved = await device(ids[0]);
  const expectedY = target.y + 9 - modelHeight / 2;
  step('drag snaps the device to the second DIN rail', {
    moved, expectedY,
    magnetized: Math.abs(moved.y - expectedY) < 1e-6,
    gridAligned: onGrid(moved.x, target.x),
    insideRail: moved.x >= target.x - 1e-6 && moved.x + moved.width <= target.x + target.width + 1e-6,
  });
  if (Math.abs(moved.y - expectedY) > 1e-6) report.problems.push('device did not magnetize to the rail: y=' + moved.y + ' expected ' + expectedY);
  if (!onGrid(moved.x, target.x)) report.problems.push('device x is not on the module grid: x=' + moved.x);
  if (!(moved.x >= target.x - 1e-6 && moved.x + moved.width <= target.x + target.width + 1e-6)) report.problems.push('device is outside the rail: x=' + moved.x + ', width=' + moved.width);

  await page.keyboard.press('Control+z');
  await page.waitForTimeout(250);
  const undone = await device(ids[0]);
  await page.keyboard.press('Control+y');
  await page.waitForTimeout(250);
  const redone = await device(ids[0]);
  const undoOk = Math.abs(undone.x - first.x) < 1e-6 && Math.abs(undone.y - first.y) < 1e-6;
  const redoOk = Math.abs(redone.x - moved.x) < 1e-6 && Math.abs(redone.y - moved.y) < 1e-6;
  step('undo / redo of the move', { undone, redone, undoOk, redoOk });
  if (!undoOk || !redoOk) report.problems.push('undo/redo of the device move failed');

  await page.getByRole('button', { name: '\u041f\u0440\u043e\u0432\u043e\u0434', exact: true }).click();
  await page.waitForTimeout(250);
  const dots = await contacts();
  const boxes = [];
  for (const id of ids) boxes.push({ id, ...(await device(id)) });
  const wired = boxes.map(box => ({ ...box, dots: dots.filter(dot => dot.x >= box.x - 1 && dot.x <= box.x + box.width + 1 && dot.y >= box.y - 1 && dot.y <= box.y + box.height + 1) })).filter(box => box.dots.length >= 2);
  step('contacts discovered', { totalContacts: dots.length, devices: wired.map(box => ({ id: box.id, count: box.dots.length })) });
  if (wired.length < 2) throw new Error('нужны два аппарата с контактами');

  const [a, b] = wired;
  const topA = a.dots.reduce((best, dot) => (dot.y < best.y ? dot : best));
  const topB = b.dots.reduce((best, dot) => (dot.y < best.y ? dot : best));
  const bottomB = b.dots.reduce((best, dot) => (dot.y > best.y ? dot : best));
  await page.mouse.click((await toScreen(topA.x, topA.y)).x, (await toScreen(topA.x, topA.y)).y);
  await page.waitForTimeout(150);
  await page.mouse.click((await toScreen(topB.x, topB.y)).x, (await toScreen(topB.x, topB.y)).y);
  // Первый провод запускает Worker маршрутизации: снимок приходит асинхронно,
  // поэтому ручки концов ждём до 5 с вместо фиксированных 300 мс. Условие
  // проверки не ослаблено: по-прежнему требуются ровно две ручки.
  let created = await handles();
  for (let i = 0; i < 50 && created.length !== 2; i += 1) {
    await page.waitForTimeout(100);
    created = await handles();
  }
  step('wire created and selected', { from: topA, to: topB, handles: created });
  if (created.length !== 2) report.problems.push('endpoint handles are missing for the selected wire');
  if (created.length !== 2) throw new Error('нет ручек концов жилы');
  const handleOnTop = await page.evaluate(end => {
    const handle = document.querySelector(`[data-wire-end="${end}"]`);
    if (!handle) return null;
    const box = handle.getBoundingClientRect();
    const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    return { tag: top?.tagName ?? null, end: top?.closest?.('[data-wire-end]')?.getAttribute('data-wire-end') ?? null };
  }, 'end');
  step('endpoint handle is above device figures', { handleOnTop });
  if (handleOnTop?.end !== 'end') report.problems.push('wire endpoint handle is covered by a device figure');

  const selectWire = async () => {
    const id = await page.$eval('[data-wire]', path => path.getAttribute('data-wire'));
    const box = await page.locator(`[data-wire="${id}"]`).boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForTimeout(200);
  };
  const wireEnd = () => page.$eval('[data-wire]', path => { const numbers = (path.getAttribute('d') || '').match(/-?\d+(\.\d+)?/g); const [x, y] = numbers.slice(-2).map(Number); return { x, y }; });
  const emptyPoint = (() => {
    const all = dots;
    const candidates = [];
    for (const rail of railList) for (let dx = 10; dx < rail.width - 10; dx += 12) for (const dy of [-30, 30, 55]) candidates.push({ x: rail.x + dx, y: rail.y + 9 + dy });
    return candidates.find(candidate => all.every(dot => Math.hypot(dot.x - candidate.x, dot.y - candidate.y) > 20)) || { x: target.x + 150, y: target.y + 9 + 80 };
  })();
  const endHandle = await page.locator('[data-wire-end="end"]').boundingBox();
  await drag({ x: endHandle.x + endHandle.width / 2, y: endHandle.y + endHandle.height / 2 }, await toScreen(emptyPoint.x, emptyPoint.y));
  const emptyToast = ((await page.evaluate(() => (document.querySelector('.toast-error') || {}).textContent || '')) || '').trim();
  const afterEmpty = await handles();
  const endOf = list => list.find(handle => handle.end === 'end');
  const emptyOk = afterEmpty.length === 2 && Math.abs(endOf(afterEmpty).cx - topB.x) < 1e-6 && Math.abs(endOf(afterEmpty).cy - topB.y) < 1e-6;
  step('drop on empty space keeps the wire end', { emptyPoint, toast: emptyToast, handle: afterEmpty, unchanged: emptyOk });
  if (!emptyOk) report.problems.push('drop on empty space moved the wire end');
  if (!emptyToast) report.problems.push('drop on empty space gave no error message');

  if ((await page.locator('[data-wire-end="end"]').count()) === 0) await selectWire();
  const handle2 = await page.locator('[data-wire-end="end"]').boundingBox();
  const bottomScreen = await toScreen(bottomB.x, bottomB.y);
  await drag({ x: handle2.x + handle2.width / 2, y: handle2.y + handle2.height / 2 }, { x: bottomScreen.x, y: bottomScreen.y });
  const after = await handles();
  const landed = after.length === 2 && Math.abs(endOf(after).cx - bottomB.x) < 1e-6 && Math.abs(endOf(after).cy - bottomB.y) < 1e-6;
  step('end handle dragged onto another contact', { target: bottomB, handle: after, landed });
  if (!landed) report.problems.push('wire end did not attach to the target contact');

  await page.keyboard.press('Control+z');
  await page.waitForTimeout(250);
  await selectWire();
  const undoneEnd = await wireEnd();
  const undoWireOk = Math.abs(undoneEnd.x - topB.x) < 0.2 && Math.abs(undoneEnd.y - topB.y) < 0.2;
  step('undo of the retarget', { end: undoneEnd, restored: undoWireOk });
  if (!undoWireOk) report.problems.push('undo of the retarget did not restore the old contact');
  await page.keyboard.press('Control+y');
  await page.waitForTimeout(250);
  await selectWire();
  const redoneEnd = await wireEnd();
  const redoWireOk = Math.abs(redoneEnd.x - bottomB.x) < 0.2 && Math.abs(redoneEnd.y - bottomB.y) < 0.2;
  step('redo of the retarget', { end: redoneEnd, reapplied: redoWireOk });
  if (!redoWireOk) report.problems.push('redo of the retarget did not reapply the contact');

  await page.getByRole('button', { name: '\u0412\u044b\u0431\u043e\u0440' }).click();
  await page.waitForTimeout(200);
  const scaleBefore = await scalePercent();
  const centre = await toScreen(150, 200);
  await page.mouse.move(centre.x, centre.y);
  await page.mouse.wheel(0, -600);
  await page.waitForTimeout(300);
  const scaleAfter = await scalePercent();
  const zoomedDevice = await device(ids[0]);
  const third = railList[2];
  await drag(await toScreen(zoomedDevice.x + 8, zoomedDevice.y + modelHeight / 2), await toScreen(third.x + 80, third.y + 9 + 18));
  const zoomedMoved = await device(ids[0]);
  const zoomOk = Math.abs(zoomedMoved.y - (third.y + 9 - modelHeight / 2)) < 1e-6 && onGrid(zoomedMoved.x, third.x);
  step('snap stays correct when zoomed', { scaleBefore, scaleAfter, zoomChanged: scaleAfter > scaleBefore * 1.2, moved: zoomedMoved, snapped: zoomOk });
  if (!(scaleAfter > scaleBefore * 1.2)) report.problems.push('zoom level did not change');
  if (!zoomOk) report.problems.push('device stopped magnetizing when zoomed');

  // Полная рейка: после заполнения всех модулей свободный слот отсутствует,
  // поэтому перетаскивание не должно прилипать к занятой координате.
  await page.locator('button[title="Показать весь щит"]').click();
  await page.waitForTimeout(300);
  if ((await page.locator('.catalog-item').count()) === 0) {
    await page.getByRole('button', { name: /DKC/ }).first().click();
    await page.waitForTimeout(200);
  }
  const fillItem = page.locator('.catalog-item').first();
  const capacity = Math.floor(railList[0].width / METER);
  for (let i = 0; i < capacity + 4; i += 1) { await fillItem.click(); await page.waitForTimeout(60); }
  const filled = await page.$$eval('[data-device]', list => list.map(g => {
    const [, x, y] = /translate\(([-\d.]+),\s*([-\d.]+)\)/.exec(g.getAttribute('transform'));
    const box = g.getBBox();
    return { id: g.getAttribute('data-device'), x: +x, y: +y, width: box.width, height: box.height };
  }));
  const firstCenter = railList[0].y + 9;
  const onFirstRail = filled.filter(d => Math.abs(d.y - first.y) < 1e-6
    && d.x >= railList[0].x - 1e-6 && d.x + d.width <= railList[0].x + railList[0].width + 1e-6);
  step('first rail occupancy', { capacity, devicesOnRail: onFirstRail.length, totalDevices: filled.length });

  // Перетаскиваемый аппарат должен быть с другой рейки: иначе его собственный
  // слот исключается из занятых и привязка возвращает его на прежнее место.
  // Цель — пустой зазор между рамами: нет пересечения, но при активной
  // привязке аппарат всё равно был бы притянут к занятой рейке.
  const secondRailY = railList[1].y + 9 - modelHeight / 2;
  const probeDevice = filled.find(d => Math.abs(d.y - secondRailY) < 1e-6 && d.x > railList[0].x + 40);
  if (probeDevice) {
    const freeGap = { x: railList[0].x + railList[0].width + 24, y: firstCenter + 20 };
    await drag(await toScreen(probeDevice.x + probeDevice.width / 2, probeDevice.y + probeDevice.height / 2), await toScreen(freeGap.x, freeGap.y));
    const afterFull = await device(probeDevice.id);
    const railY = first.y;
    const started = Math.abs(afterFull.y - probeDevice.y) > 1e-6;
    const fallback = started && Math.abs(afterFull.y - railY) > 1e-6;
    step('drag with a full rail uses free placement', { source: probeDevice, freeGap, after: afterFull, railY, started, fallback });
    if (!started) report.problems.push('drag with the full rail did not start');
    if (!fallback) report.problems.push('full rail still magnetized into an occupied slot');
  } else report.problems.push('no device was placed on the second rail');

  await page.screenshot({ path: path.join(reportDir, 'panel-interaction.png') });
} catch (error) {
  report.problems.push('fatal: ' + error.message);
  await page.screenshot({ path: path.join(reportDir, 'panel-interaction-fail.png') }).catch(() => {});
} finally {
  save();
  await browser.close();
}
console.log(reportFile);
if (report.problems.length) { console.error(report.problems.join('\n')); process.exitCode = 1; }
