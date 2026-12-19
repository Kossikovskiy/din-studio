// DIN-0011B: целевой браузерный smoke монтажных панелей и редактируемых реек.
// Запуск: node tools/mounting-smoke.mjs [путь к dist/index.html]
// Требует playwright-core и установленный Chrome/Edge (как tools/cabinet-smoke.mjs).
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const html = path.resolve(process.argv[2] || 'dist/index.html');
if (!fs.existsSync(html)) throw new Error('Нет сборки: ' + html);
const reportDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mounting-smoke-'));
const results = [];
const problems = [];
const confirmed = [];
function check(name, ok, extra = '') {
  results.push({ name, ok: !!ok, extra });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);
}

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find(candidate => fs.existsSync(candidate)), headless: true });
const page = await browser.newPage({ viewport: { width: 1500, height: 950 }, acceptDownloads: true });
page.setDefaultTimeout(15000);
page.on('pageerror', error => { problems.push('pageerror: ' + error.message); });
page.on('console', msg => { if (msg.type() === 'error') problems.push('console: ' + msg.text()); });
page.on('dialog', async dialog => { confirmed.push(dialog.message()); await dialog.accept(); });

const boardGroup = `[...document.querySelectorAll('svg')].find(s => (s.getAttribute('aria-label') || '').startsWith('Рабочее поле'))`;
const toScreen = (x, y) => page.evaluate(([x, y, selector]) => {
  const svg = eval(selector);
  const group = [...svg.querySelectorAll('g')].find(g => (g.getAttribute('transform') || '').includes('scale('));
  const point = new DOMPoint(x, y).matrixTransform(group.getScreenCTM());
  return { x: point.x, y: point.y };
}, [x, y, boardGroup]);
const mmPerPixel = async () => page.evaluate(selector => {
  const svg = eval(selector);
  const group = [...svg.querySelectorAll('g')].find(g => (g.getAttribute('transform') || '').includes('scale('));
  const a = new DOMPoint(0, 0).matrixTransform(group.getScreenCTM());
  const b = new DOMPoint(100, 0).matrixTransform(group.getScreenCTM());
  return 100 / (b.x - a.x);
}, boardGroup);
const drag = async (from, to) => {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 10 });
  await page.mouse.move(to.x, to.y, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(180);
};
const mounts = () => page.$$eval('[data-mount-kind]', list => list.map(g => {
  const rect = g.querySelector('[data-mount-surface]');
  return { id: g.getAttribute('data-mount'), kind: g.getAttribute('data-mount-kind'),
    x: +rect.getAttribute('x'), y: +rect.getAttribute('y'), width: +rect.getAttribute('width'), height: +rect.getAttribute('height') };
}));
const devices = () => page.$$eval('[data-device]', list => list.map(g => {
  const [, x, y] = /translate\(([-\d.]+),\s*([-\d.]+)\)/.exec(g.getAttribute('transform'));
  const box = g.getBBox();
  return { id: g.getAttribute('data-device'), x: +x, y: +y, width: box.width, height: box.height };
}));
const caseSize = () => page.$eval('rect[data-cabinet-case]', node => ({ width: +node.getAttribute('width'), height: +node.getAttribute('height') }));
const warning = () => page.locator('aside.inspector .callout.warning').count();
const addMount = async (kind, name, width, x, y, height) => {
  await page.getByRole('button', { name: kind === 'rail' ? 'Добавить DIN-рейку' : 'Добавить монтажную панель' }).click();
  const dialog = page.locator('section[role="dialog"]');
  await dialog.locator('[aria-label="Наименование монтажного элемента"]').fill(name);
  await dialog.locator('[aria-label="' + (kind === 'rail' ? 'Длина рейки, мм' : 'Ширина панели, мм') + '"]').fill(String(width));
  if (kind === 'panel') await dialog.locator('[aria-label="Высота панели, мм"]').fill(String(height));
  await dialog.locator('[aria-label="X монтажного элемента, мм"]').fill(String(x));
  await dialog.locator('[aria-label="Y монтажного элемента, мм"]').fill(String(y));
  await dialog.locator('.button.primary').click();
  await page.waitForTimeout(160);
};

try {
  await page.goto(pathToFileURL(html).href, { waitUntil: 'load' });
  await page.waitForTimeout(700);
  check('автономная сборка открыта', await page.locator('.start-screen').count() === 1);

  // 1. Шкаф 1000 × 1600 × 400 мм.
  await page.locator('.start-card', { hasText: 'Создать проект' }).click();
  await page.locator('button[title="Новый проект или пример"]').click();
  await page.getByRole('button', { name: 'Шкаф с размерами' }).click();
  const cabinet = page.locator('section[aria-label="Шкаф с размерами"]');
  await cabinet.locator('[aria-label="Наименование шкафа"]').fill('Компоновка 1000');
  await cabinet.locator('[aria-label="Ширина шкафа, мм"]').fill('1000');
  await cabinet.locator('[aria-label="Высота шкафа, мм"]').fill('1600');
  await cabinet.locator('[aria-label="Глубина шкафа, мм"]').fill('400');
  await cabinet.locator('[aria-label="Тип монтажа"]').selectOption('combined');
  await cabinet.getByRole('button', { name: 'Создать шкаф' }).click();
  await page.waitForTimeout(350);
  const size = await caseSize();
  check('создан шкаф 1000 × 1600 × 400 мм', size.width === 1000 && size.height === 1600
    && /1\s*000\s*×\s*1\s*600\s*×\s*400\s*мм/.test(await page.$eval('[data-board-size]', n => n.textContent)), JSON.stringify(size));

  // 2. Монтажная панель.
  await addMount('panel', 'Панель', 800, 100, 300, 1000);
  let list = await mounts();
  const panel = list.find(item => item.kind === 'panel');
  check('монтажная панель создана с заданными размерами', !!panel && panel.width === 800 && panel.height === 1000 && panel.x === 100 && panel.y === 300, JSON.stringify(panel));
  check('панель отрисована фоновым монтажным элементом', await page.locator('[data-mount-kind="panel"] [data-mount-surface]').count() === 1);

  // 3. Пять DIN-реек разной длины.
  const lengths = [500, 420, 360, 300, 240];
  const ys = [170, 330, 490, 650, 810];
  for (let i = 0; i < lengths.length; i++) await addMount('rail', 'Рейка ' + (i + 1), lengths[i], 30, ys[i]);
  const rails = (await mounts()).filter(item => item.kind === 'rail');
  check('созданы пять реек разной длины', rails.length === 5 && new Set(rails.map(r => r.width)).size === 5, JSON.stringify(rails.map(r => r.width)));

  // 4. Автоматика на рейках: добавляем из каталога и переносим мышью на нужные рейки.
  await page.locator('[aria-label="Поиск оборудования"]').fill('Автомат');
  await page.waitForTimeout(250);
  const items = page.locator('.catalog-item');
  for (let i = 0; i < 5; i++) { await items.nth(0).click(); await page.waitForTimeout(140); }
  const placed = await devices();
  check('автоматика добавлена из каталога', placed.length === 5, `модулей: ${placed.length}`);
  for (let i = 0; i < Math.min(placed.length, rails.length); i++) {
    const d = (await devices()).find(item => item.id === placed[i].id);
    const rail = rails[i];
    await drag(await toScreen(d.x + d.width / 2, d.y + d.height / 2), await toScreen(rail.x + 50 + i * 20, rail.y + rail.height / 2));
  }
  const onRails = await devices();
  const railIds = rails.map(r => r.id);
  const attachedBefore = onRails.filter(d => railIds.some(id => {
    const rail = rails.find(r => r.id === id);
    const cx = d.x + d.width / 2;
    return cx >= rail.x - 2 && cx <= rail.x + rail.width + 2 && Math.abs(d.y + d.height / 2 - (rail.y + rail.height / 2)) <= 25;
  }));
  check('автоматика размещена на пяти рейках', attachedBefore.length === 5, `на рейках: ${attachedBefore.length}`);

  // 4b. Немодульное оборудование на панели (графическая фигура с din:false).
  await page.locator('[aria-label="Поиск оборудования"]').fill('Блок шин 3L+PEN');
  await page.waitForTimeout(250);
  await page.locator('.catalog-item').first().click();
  await page.waitForTimeout(180);
  const graphic = (await devices()).find(d => !placed.some(p => p.id === d.id));
  if (graphic) await drag(await toScreen(graphic.x + graphic.width / 2, graphic.y + graphic.height / 2), await toScreen(400, 900));
  check('немодульная фигура размещена на панели', !!graphic && (await devices()).some(d => d.id === graphic.id && d.x >= panel.x && d.x + d.width <= panel.x + panel.width && d.y >= panel.y && d.y + d.height <= panel.y + panel.height));

  // 5. Перемещение одной рейки вместе с оборудованием — реальное перетаскивание мышью.
  const target = rails[2];
  const deviceIds = attachedBefore.map(d => d.id);
  const before = await devices();
  const targetDevices = before.filter(d => {
    const cx = d.x + d.width / 2;
    return cx >= target.x - 2 && cx <= target.x + target.width + 2 && Math.abs(d.y + d.height / 2 - (target.y + target.height / 2)) <= 25;
  });
  check('целевая рейка имеет оборудование', targetDevices.length >= 1, `модулей: ${targetDevices.length}`);
  const handle = await toScreen(target.x + target.width - 20, target.y + target.height / 2);
  await drag(handle, { x: handle.x + 40 * (1 / (await mmPerPixel())), y: handle.y + 30 * (1 / (await mmPerPixel())) });
  const afterMove = await devices();
  const movedRail = (await mounts()).find(r => r.id === target.id);
  const shifted = targetDevices.every(d => {
    const a = afterMove.find(item => item.id === d.id);
    return a && Math.abs((a.x - d.x) - (movedRail.x - target.x)) < 0.6 && Math.abs((a.y - d.y) - (movedRail.y - target.y)) < 0.6;
  });
  check('рейка перемещена мышью', Math.abs(movedRail.x - target.x) > 20 && Math.abs(movedRail.y - target.y) > 15, `${target.x},${target.y} → ${movedRail.x},${movedRail.y}`);
  check('оборудование переместилось вместе с рейкой, ID сохранены', shifted && afterMove.length === before.length && deviceIds.every(id => afterMove.some(d => d.id === id)));

  // 6. Изменение длины ручкой на конце и предупреждение о выходе за границы.
  const endHandle = await page.locator('[data-mount-handle="end"]').boundingBox();
  const shrinkPx = (movedRail.width - 40) * (1 / (await mmPerPixel()));
  await drag({ x: endHandle.x + endHandle.width / 2, y: endHandle.y + endHandle.height / 2 }, { x: endHandle.x + endHandle.width / 2 - shrinkPx, y: endHandle.y + endHandle.height / 2 });
  const shortened = (await mounts()).find(r => r.id === target.id);
  check('длина рейки уменьшена ручкой', shortened.width < movedRail.width - 40, `${movedRail.width} → ${shortened.width}`);
  const afterResize = await devices();
  check('оборудование не удалено и не перемещено при укорочении', afterResize.length === afterMove.length
    && targetDevices.every(d => {
      const a = afterResize.find(item => item.id === d.id);
      const b = afterMove.find(item => item.id === d.id);
      return a && b && a.x === b.x && a.y === b.y;
    }));
  check('предупреждение о выходе оборудования за границы рейки', await warning() === 1);

  // 7. Undo/Redo.
  await page.locator('.statusbar').click();
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(220);
  const undone = (await mounts()).find(r => r.id === target.id);
  check('undo вернул длину рейки', Math.abs(undone.width - movedRail.width) < 0.6, `${undone.width} против ${movedRail.width}`);
  await page.keyboard.press('Control+y');
  await page.waitForTimeout(220);
  check('redo снова укоротил рейку', Math.abs((await mounts()).find(r => r.id === target.id).width - shortened.width) < 0.6);

  // 8. Сохранение JSON и повторное открытие.
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: /Скачать проект/ }).click();
  const download = await downloadPromise;
  const saved = path.join(reportDir, 'mounting-project.json');
  await download.saveAs(saved);
  const data = JSON.parse(fs.readFileSync(saved, 'utf8'));
  check('JSON содержит монтажные элементы и привязку оборудования', data.mounts?.length === 6
    && data.mounts.filter(r => r.kind === 'rail').length === 5
    && data.devices.some(d => d.mountId === panel.id)
    && data.devices.filter(d => d.mountId && railIds.includes(d.mountId)).length >= 4,
  `элементов: ${data.mounts?.length}, привязанных: ${data.devices.filter(d => d.mountId).length}`);
  await page.locator('input[aria-label="Файл проекта"]').setInputFiles(saved);
  await page.waitForTimeout(500);
  const reopened = await mounts();
  check('после повторного открытия геометрия элементов сохранена', JSON.stringify(reopened.map(r => [r.id, r.kind, r.x, r.y, r.width, r.height])) === JSON.stringify((await mounts()).map(r => [r.id, r.kind, r.x, r.y, r.width, r.height]))
    && reopened.length === 6);
  check('после повторного открытия оборудование на месте', (await devices()).length === data.devices.length);

  // 9. Подтверждение удаления панели с зависимыми объектами и undo.
  const panelScreen = await toScreen(panel.x + panel.width - 60, panel.y + panel.height - 60);
  await page.mouse.click(panelScreen.x, panelScreen.y);
  await page.waitForTimeout(120);
  const selectedPanel = await page.locator('aside.inspector [aria-label="Наименование монтажного элемента"]').inputValue().catch(() => '');
  const panelLabel = await page.locator('[data-mount-kind="panel"]').getAttribute('aria-label').catch(() => '');
  if (selectedPanel && (panelLabel || '').includes(selectedPanel)) {
    await page.getByRole('button', { name: 'Удалить элемент' }).click();
    await page.waitForTimeout(180);
    check('удаление панели с зависимым оборудованием подтверждено', confirmed.some(message => /размещено/.test(message)) && (await mounts()).filter(m => m.kind === 'panel').length === 0, `диалоги: ${confirmed.join(' | ')}`);
    await page.locator('.statusbar').click();
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(180);
    check('undo восстановил панель', (await mounts()).filter(m => m.kind === 'panel').length === 1);
  } else {
    check('удаление панели с зависимым оборудованием подтверждено', false, 'панель не выбрана: ' + selectedPanel);
  }

  // 10. Масштаб не меняет физические размеры.
  const beforeScale = await caseSize();
  const railWidthBefore = (await mounts()).find(r => r.id === target.id).width;
  await page.locator('button[title="Увеличить масштаб"]').click();
  await page.locator('button[title="Увеличить масштаб"]').click();
  await page.waitForTimeout(180);
  check('зум не меняет физические размеры шкафа и реек', JSON.stringify(await caseSize()) === JSON.stringify(beforeScale)
    && Math.abs((await mounts()).find(r => r.id === target.id).width - railWidthBefore) < 0.001);
  check('нет ошибок страницы', problems.length === 0, problems.join('; '));
} catch (error) {
  check('smoke завершился без исключения', false, String(error));
} finally {
  await browser.close();
  fs.writeFileSync(path.join(reportDir, 'mounting-smoke-report.json'), JSON.stringify({ url: pathToFileURL(html).href, results, problems }, null, 1), 'utf8');
  console.log('Отчёт:', path.join(reportDir, 'mounting-smoke-report.json'));
}
if (results.some(item => !item.ok)) process.exitCode = 1;
