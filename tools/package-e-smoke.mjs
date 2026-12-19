// Alpha 8 · пакет E: браузерная проверка палитры, поиска и сквозного выбора.
// Запуск: node tools/package-e-smoke.mjs [url]
// Снимки: docs/screenshots/alpha8-e-{palette,search,cross-selection}.png

import { existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const url = process.argv[2] || 'http://127.0.0.1:5174/shell.html';
const shots = resolve(root, 'docs/screenshots');
mkdirSync(shots, { recursive: true });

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

const browser = await chromium.launch({ executablePath, headless: true });
const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, acceptDownloads: true });
const page = await context.newPage();
const pageErrors = [];
let downloads = 0;
page.on('pageerror', (e) => pageErrors.push(String(e)));
page.on('download', () => { downloads += 1; });

const results = [];
function check(name, ok, extra = '') {
  results.push({ name, ok: Boolean(ok) });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ` — ${extra}` : ''}`);
}
const shot = (name) => page.screenshot({ path: resolve(shots, `alpha8-e-${name}.png`), fullPage: false });
// Подпись предметной модели берётся с холста: фильтр дерева её не меняет.
const modelSignature = async () => [
  await page.locator('[data-device]').count(),
  await page.locator('[data-wire]').count(),
  await page.locator('[data-mount]').count(),
].join('/');

try {
  await page.goto(url, { waitUntil: 'load', timeout: 30000 });
  await page.locator('.shell-app').waitFor({ timeout: 15000 });
  await page.locator('[data-world]').waitFor({ state: 'attached', timeout: 15000 });
  check('оболочка с реальным редактором загружена', pageErrors.length === 0, pageErrors.join(' | '));

  // Тестовый документ: добавляем реальный аппарат через штатный каталог,
  // чтобы в дереве и в проекции палитры были настоящие объекты.
  await page.getByRole('tab', { name: 'Каталог' }).click();
  await page.locator('.shell-left .catalog-item').first().waitFor({ state: 'attached', timeout: 10000 });
  await page.locator('.shell-left .catalog-item').first().click();
  await page.waitForTimeout(250);
  await page.getByRole('tab', { name: 'Проект' }).click();
  await page.getByRole('button', { name: /^Развернуть: Монтажная панель/ }).click();
  await page.getByRole('button', { name: /^Развернуть: Оборудование/ }).click();
  await page.locator('.shell-left .tree-item.leaf').first().waitFor({ state: 'visible', timeout: 10000 });

  const before = await modelSignature();
  await page.locator('#shell-search').click();
  const dialog = page.getByRole('dialog', { name: 'Палитра команд' });
  await dialog.waitFor({ timeout: 5000 });
  check('Ctrl+K-кнопка открывает палитру', await dialog.isVisible());
  check('результаты сгруппированы', await page.locator('.cmd-group h4').count() >= 6);
  const labels = await page.locator('.cmd-group h4').allTextContents();
  check('если категории файлов, инструментов и объектов', labels.includes('Файловые операции')
    && labels.includes('Инструменты редактора') && labels.includes('Действия над объектами'), labels.join(' / '));
  check('отображаются сочетания клавиш', await page.locator('.cmd-row kbd').count() > 0);
  const paletteSearch = page.getByRole('combobox', { name: 'Поиск команд и объектов' });
  await paletteSearch.fill('вставить');
  await page.waitForTimeout(100);
  const pasteRow = page.locator('.cmd-row[data-command-id="object.paste"]');
  check('недоступная команда показывает причину', await pasteRow.getAttribute('aria-disabled') === 'true'
    && /Буфер/.test(await pasteRow.innerText()));
  await paletteSearch.fill('');
  await shot('palette');

  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden', timeout: 5000 });
  await page.waitForFunction(() => document.activeElement?.id === 'shell-search');
  const restored = await page.evaluate(() => document.activeElement?.id ?? '');
  check('Escape закрывает палитру и возвращает фокус', restored === 'shell-search', restored);

  await page.keyboard.press('Control+k');
  await dialog.waitFor({ timeout: 5000 });
  check('Ctrl+K открывает палитру с клавиатуры', await dialog.isVisible());

  const leaf = page.locator('.shell-left .tree-item.leaf').first();
  const label = (await leaf.innerText()).trim();
  const query = page.getByRole('combobox', { name: 'Поиск команд и объектов' });
  await query.fill(label);
  await page.waitForTimeout(150);
  const objectHits = page.locator('.cmd-row[data-command-id^="object.focus:"]');
  check('поиск находит объекты активного документа', await objectHits.count() > 0, label);
  check('найденный объект показан с маркировкой', (await objectHits.first().innerText()).includes(label));
  await shot('search');

  await query.fill('несуществующий-артикул-0000');
  await page.waitForTimeout(100);
  check('понятное пустое состояние', /Ничего не найдено/.test(await page.locator('.cmd-empty').innerText()));
  await query.fill('');
  await page.waitForTimeout(100);

  const activeBefore = await page.locator('.cmd-row.active').getAttribute('data-command-id');
  await page.keyboard.press('ArrowDown');
  const activeAfter = await page.locator('.cmd-row.active').getAttribute('data-command-id');
  check('стрелки перемещаются по доступным командам', Boolean(activeAfter) && activeAfter !== activeBefore,
    `${activeBefore} → ${activeAfter}`);
  await query.fill(label);
  await objectHits.first().hover();
  const focusedId = await page.locator('.cmd-row.active').getAttribute('data-command-id');
  check('активная строка — объект активного документа', Boolean(focusedId?.startsWith('object.focus:')), String(focusedId));
  await page.locator('.cmd-preview').waitFor();
  await page.keyboard.press('Enter');
  await dialog.waitFor({ state: 'hidden', timeout: 5000 });
  const selectedByPalette = await page.locator('.shell-left .tree-item.leaf.selected').count();
  check('выбор из палитры отражается в дереве', selectedByPalette === 1);
  check('выбор из палитры отражается в инспекторе', await page.locator('.shell-right .inspector .object-title h3').count() > 0);
  await shot('cross-selection');

  await leaf.click();
  await page.waitForTimeout(120);
  check('выбор из дерева выделяет объект', await page.locator('.shell-left .tree-item.leaf.selected').count() === 1);
  check('выбор из дерева не меняет состав документа', (await modelSignature()) === before);

  const world = page.locator('[data-world]');
  const beforePan = await world.getAttribute('transform');
  await page.keyboard.press('h');
  await page.mouse.move(700, 400);
  await page.mouse.down();
  await page.mouse.move(1060, 620, { steps: 6 });
  await page.mouse.up();
  const afterPan = await world.getAttribute('transform');
  check('панорамирование смещает вид', afterPan !== beforePan, `${beforePan} → ${afterPan}`);
  await leaf.click();
  await page.waitForTimeout(150);
  const afterReveal = await world.getAttribute('transform');
  check('повторный выбор возвращает вид к объекту', afterReveal !== afterPan, `${afterPan} → ${afterReveal}`);
  await page.keyboard.press('v');

  const treeSearch = page.getByRole('searchbox', { name: 'Поиск в структуре' });
  await treeSearch.focus();
  await page.keyboard.type('k');
  await page.keyboard.press('Control+k');
  await page.keyboard.press('Delete');
  check('поле ввода имеет приоритет над глобальными клавишами', await dialog.count() === 0);
  check('ввод в поле не меняет документ', (await modelSignature()) === before);
  await treeSearch.blur();

  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 15000 }),
    page.keyboard.press('Control+s'),
  ]);
  await page.waitForTimeout(200);
  check('Ctrl+S produces ровно одно сохранение', downloads === 1 && Boolean(download.suggestedFilename()));
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+y');
  check('Ctrl+Z/Y не вызывают ошибок страницы', pageErrors.length === 0, pageErrors.join(' | '));

  check('нет ошибок страницы после сценария', pageErrors.length === 0, pageErrors.join(' | '));
} catch (err) {
  check('сценарий выполнен полностью', false, String(err));
} finally {
  await browser.close();
}

const failed = results.filter((item) => !item.ok);
console.log(`RESULT ${results.length - failed.length}/${results.length} проверок пройдено`);
process.exit(failed.length ? 1 : 0);
