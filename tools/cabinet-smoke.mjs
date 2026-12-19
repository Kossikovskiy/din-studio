// DIN-0011A: целевой smoke параметрического шкафа в автономной HTML-сборке.
// Запуск: node tools/cabinet-smoke.mjs [путь к dist/index.html]
// Требует playwright-core и установленный Chrome/Edge (как tools/panel-interaction-smoke.mjs).
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const html = path.resolve(process.argv[2] || 'dist/index.html');
const url = pathToFileURL(html).href;
const executablePath = process.env.CHROME_PATH || [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find(candidate => fs.existsSync(candidate));
if (!executablePath) throw new Error('Не найден Chrome/Edge. Укажите CHROME_PATH.');
if (!fs.existsSync(html)) throw new Error('Нет сборки: ' + html);

const reportDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cabinet-smoke-'));
const results = [];
function check(name, ok, extra = '') {
  results.push({ name, ok: !!ok, extra });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);
}

const browser = await chromium.launch({ executablePath, headless: true });
const page = await browser.newPage({ viewport: { width: 1500, height: 950 }, acceptDownloads: true });
page.setDefaultTimeout(15000);
const problems = [];
page.on('pageerror', error => problems.push('pageerror: ' + error.message));
page.on('console', msg => { if (msg.type() === 'error') problems.push('console: ' + msg.text()); });
page.on('dialog', dialog => dialog.accept());

const caseSize = () => page.$eval('rect[data-cabinet-case]', node => ({ width: +node.getAttribute('width'), height: +node.getAttribute('height') }));
const boardText = () => page.$eval('[data-board-size]', node => node.textContent.trim());
const scale = () => page.evaluate(() => {
  const svg = [...document.querySelectorAll('svg')].find(s => (s.getAttribute('aria-label') || '').startsWith('Рабочее поле'));
  const group = [...svg.querySelectorAll('g')].find(g => (g.getAttribute('transform') || '').includes('scale('));
  const a = new DOMPoint(0, 0).matrixTransform(group.getScreenCTM());
  const b = new DOMPoint(100, 0).matrixTransform(group.getScreenCTM());
  return b.x - a.x;
});
const deviceTransforms = () => page.$$eval('[data-device]', list => list.map(node => node.getAttribute('transform')));
const outsideWarning = () => page.locator('.callout.warning').count();

try {
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForTimeout(800);
  check('автономная сборка открыта', await page.locator('.start-screen').count() === 1);

  await page.locator('.start-card', { hasText: 'Создать проект' }).click();
  await page.waitForTimeout(300);
  await page.locator('button[title="Новый проект или пример"]').click();
  await page.getByRole('button', { name: 'Шкаф с размерами' }).click();
  const dialog = page.locator('section[aria-label="Шкаф с размерами"]');
  await dialog.locator('[aria-label="Наименование шкафа"]').fill('Тестовый шкаф');
  await dialog.locator('[aria-label="Ширина шкафа, мм"]').fill('1000');
  await dialog.locator('[aria-label="Высота шкафа, мм"]').fill('1600');
  await dialog.locator('[aria-label="Глубина шкафа, мм"]').fill('400');
  await dialog.locator('[aria-label="Тип монтажа"]').selectOption('combined');
  await dialog.getByRole('button', { name: 'Создать шкаф' }).click();
  await page.waitForTimeout(500);

  const initial = await caseSize();
  const initialText = await boardText();
  check('создан шкаф 1000 × 1600 мм', initial.width === 1000 && initial.height === 1600, JSON.stringify(initial));
  check('габариты и глубина показаны в мм', /1\s*000\s*×\s*1\s*600\s*×\s*400\s*мм/.test(initialText), initialText);
  await page.locator('button[title="Новый проект или пример"]').click();
  const modes = await page.locator('.menu button').allTextContents();
  await page.keyboard.press('Escape');
  check('генератор щита и шкаф с размерами — отдельные режимы', modes.some(text => text.includes('Генератор щита')) && modes.some(text => text.includes('Шкаф с размерами')), modes.join(' | '));

  // Несколько реек и оборудование добавляются из каталога через интерфейс.
  await page.locator('[aria-label="Поиск оборудования"]').fill('DIN-рейка');
  await page.waitForTimeout(250);
  const railItems = page.locator('.catalog-item');
  // В выдаче первым идёт «Рама S9 с DIN-рейками» (выше корпуса), вторым — сама рейка.
  await railItems.nth(1).click(); await page.waitForTimeout(120);
  await railItems.nth(1).click(); await page.waitForTimeout(120);
  const railCount = 2;
  await page.locator('[aria-label="Поиск оборудования"]').fill('');
  await page.getByRole('button', { name: /DKC/ }).first().click();
  await page.waitForTimeout(250);
  const parts = page.locator('.catalog-item');
  for (let i = 0; i < Math.min(await parts.count(), 2); i += 1) { await parts.nth(i).click(); await page.waitForTimeout(120); }
  const before = await deviceTransforms();
  check('добавлены рейки и оборудование', railCount > 0 && before.length >= 3, `устройств: ${before.length}, реек: ${railCount}`);

  // Уменьшение корпуса: предупреждение, без удаления и без пересоздания проекта.
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  const inspector = page.locator('aside.inspector');
  await inspector.locator('[aria-label="Ширина шкафа, мм"]').fill('500');
  await inspector.locator('[aria-label="Ширина шкафа, мм"]').press('Tab');
  await page.waitForTimeout(300);
  const smaller = await caseSize();
  check('размер корпуса изменён без пересоздания проекта', smaller.width === 500 && smaller.height === 1600, JSON.stringify(smaller));
  check('предупреждение о выходе оборудования за границы', await outsideWarning() === 1);
  check('оборудование не удалено и не перемещено', JSON.stringify(await deviceTransforms()) === JSON.stringify(before));

  await page.locator('.statusbar').click();
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(300);
  check('undo вернул размеры', (await caseSize()).width === 1000);
  check('undo сохранил оборудование', JSON.stringify(await deviceTransforms()) === JSON.stringify(before));
  await page.keyboard.press('Control+y');
  await page.waitForTimeout(300);
  check('redo снова применил размеры', (await caseSize()).width === 500);
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(300);

  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: /Скачать проект/ }).click();
  const download = await downloadPromise;
  const saved = path.join(reportDir, 'cabinet.json');
  await download.saveAs(saved);
  const savedData = JSON.parse(fs.readFileSync(saved, 'utf8'));
  const savedRails = savedData.devices.filter(d => d.model === 'visio-1-7661');
  check('JSON содержит размеры, тип монтажа и параметры реек', savedData.layout === 'cabinet'
    && savedData.cabinet.width === 1000 && savedData.cabinet.height === 1600
    && savedData.cabinet.depth === 400 && savedData.cabinet.mount === 'combined'
    && savedRails.length === 2 && savedRails.every(d => Number.isFinite(d.x) && Number.isFinite(d.y)),
  JSON.stringify(savedData.cabinet) + '; реек: ' + savedRails.length);

  await page.locator('input[aria-label="Файл проекта"]').setInputFiles(saved);
  await page.waitForTimeout(500);
  check('после повторного открытия размеры сохранены', JSON.stringify(await caseSize()) === JSON.stringify(initial));
  check('после повторного открытия координаты сохранены', JSON.stringify(await deviceTransforms()) === JSON.stringify(before));
  check('после повторного открытия тип монтажа сохранён', await inspector.locator('[aria-label="Тип монтажа"]').inputValue() === 'combined');

  const scaleBefore = await scale();
  await page.locator('button[title="Увеличить масштаб"]').click();
  await page.locator('button[title="Увеличить масштаб"]').click();
  await page.waitForTimeout(250);
  const scaleAfter = await scale();
  check('масштаб интерфейса изменился', scaleAfter > scaleBefore + 1, `${scaleBefore} → ${scaleAfter}`);
  check('физические размеры не изменились при масштабировании', JSON.stringify(await caseSize()) === JSON.stringify(initial)
    && (await boardText()) === initialText && JSON.stringify(await deviceTransforms()) === JSON.stringify(before));

  check('нет ошибок страницы', problems.length === 0, problems.join('; '));
} catch (error) {
  check('smoke завершился без исключения', false, String(error));
} finally {
  await browser.close();
  fs.writeFileSync(path.join(reportDir, 'cabinet-smoke-report.json'), JSON.stringify({ url, results, problems }, null, 1), 'utf8');
  console.log('Отчёт:', path.join(reportDir, 'cabinet-smoke-report.json'));
}

if (results.some(item => !item.ok)) process.exitCode = 1;
