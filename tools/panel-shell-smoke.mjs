// Alpha 8 · пакет D: браузерная проверка реальной Щитовой внутри оболочки.
// Запуск: node tools/panel-shell-smoke.mjs [url]
// По умолчанию ожидает dev-сервер http://127.0.0.1:5174/shell.html
// Снимки: docs/screenshots/alpha8-d-*.png

import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const url = process.argv[2] || 'http://127.0.0.1:5174/shell.html';
const shots = resolve(process.env.SMOKE_SCREENSHOTS || resolve(root, 'docs/screenshots'));
mkdirSync(shots, { recursive: true });

const candidates = [
  process.env.CHROME_PATH,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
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
const consoleErrors = [];
page.on('pageerror', (e) => pageErrors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error' && !/favicon/i.test(m.text())) consoleErrors.push(m.text()); });

const results = [];
function check(name, ok, extra = '') {
  results.push({ name, ok: Boolean(ok) });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ` — ${extra}` : ''}`);
}
const box = async (selector) => page.locator(selector).first().boundingBox();
const shot = (name) => page.screenshot({ path: resolve(shots, `alpha8-d-${name}.png`), fullPage: false });

try {
  await page.goto(url, { waitUntil: 'load', timeout: 30000 });
  await page.locator('.shell-app').waitFor({ timeout: 15000 });
  await page.locator('.drawing-area').waitFor({ timeout: 15000 });

  check('интегрированная оболочка загружена без ошибок страницы', pageErrors.length === 0, pageErrors.join(' | '));
  check('нет второй шапки редактора', await page.locator('.app-shell .topbar').count() === 0);
  check('реальный борд Щитовой на месте', await page.locator('.drawing-area svg').count() > 0 && await page.locator('[data-world]').count() > 0);
  check('реальный каталог в левом доке', await page.locator('.shell-left .library .catalog-item').count() > 0);
  check('реальный инспектор в правом доке', await page.locator('.shell-right .inspector').count() === 1);
  const toolbar = page.getByRole('toolbar', { name: 'Инструменты редактора', exact: true });
  check('инструменты редактора в панели инструментов', await toolbar.getByRole('button', { name: 'Выбор', exact: true }).isVisible());
  const overflowButton = toolbar.getByRole('button', { name: 'Другие инструменты' });
  await overflowButton.click();
  const overflowMenu = toolbar.locator('.workbench-tool-menu:popover-open');
  check('переполнение открывает группы команд', await overflowMenu.getByRole('group').count() > 0);
  await page.keyboard.press('Escape');
  check('Escape закрывает меню инструментов', await overflowMenu.count() === 0);
  check('высота верхней панели 42 px', Math.round((await box('.shell-topbar')).height) === 42);
  check('контекст щита и инструменты в одном ряду', await page.locator('.shell-toolbar').getByText('Щитовая', { exact: true }).isVisible());
  check('высота инструментов 40 px', Math.round((await box('.shell-toolbar')).height) === 40);
  check('высота строки состояния 25 px', Math.round((await box('.status-bar')).height) === 25);
  const overflow = await page.evaluate(() => ({ s: document.documentElement.scrollWidth, c: document.documentElement.clientWidth }));
  check('нет горизонтального переполнения', overflow.s <= overflow.c + 1, `scroll=${overflow.s}, client=${overflow.c}`);

  await page.setViewportSize({ width: 1366, height: 768 });
  await shot('overview');

  await page.getByRole('tab', { name: 'Каталог' }).click();
  await page.locator('.shell-left .catalog-item').first().waitFor({ timeout: 10000 });
  await shot('catalog');
  const devices = page.locator('[data-device]');
  const countBefore = await devices.count();
  const before = await page.locator('.status-bar').innerText();
  await page.locator('.shell-left .catalog-item').first().click();
  await page.waitForTimeout(250);
  const after = await page.locator('.status-bar').innerText();
  check('установка оборудования меняет реальный проект', before !== after && await devices.count() === countBefore + 1, `${before} -> ${after}`);
  check('инспектор показывает выбранный модуль', await page.locator('.shell-right .inspector .object-title h3').count() > 0);
  await page.getByRole('tab', { name: 'Проект' }).click();
  const label = await page.locator('.status-selection').innerText();
  await page.getByRole('searchbox', { name: 'Поиск в структуре' }).fill(label);
  check('дерево показывает объект активного документа', await page.locator('.shell-left [data-kind="device"] .tree-item.selected').isVisible());
  await shot('device-inspector');

  await page.getByRole('button', { name: 'Провод', exact: true }).click();
  check('режим прокладки провода активен', /Провод|жилы/i.test(await page.locator('.status-bar .status-message').innerText()));
  await shot('wire-tool');

  await page.keyboard.press('Control+z');
  await page.waitForTimeout(150);
  const afterUndo = await page.locator('.status-bar').innerText();
  check('Undo отменяет установку оборудования', afterUndo !== after && await devices.count() === countBefore);
  await page.keyboard.press('Control+y');
  await page.waitForTimeout(150);
  check('Redo восстанавливает правку', await devices.count() === countBefore + 1);

  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 15000 }),
    page.getByRole('button', { name: 'Сохранить', exact: true }).click(),
  ]);
  const savedPath = await download.path();
  check('сохранение проекта создаёт файл', Boolean(savedPath), download.suggestedFilename());
  const replaceTestProject = (dialog) => dialog.type() === 'confirm' ? dialog.accept() : dialog.dismiss();
  page.on('dialog', replaceTestProject);
  try {
    await page.locator('.file-menu > summary').click();
    await page.getByRole('menuitem', { name: 'Новый проект' }).click();
    await devices.first().waitFor({ state: 'detached' });
    await page.locator('input[aria-label="Файл проекта"]').setInputFiles(savedPath);
    await devices.first().waitFor();
  } finally {
    page.off('dialog', replaceTestProject);
  }
  check('сохранённый проект открывается повторно', pageErrors.length === 0 && await devices.count() === countBefore + 1);

  await page.getByRole('button', { name: 'Спецификация', exact: true }).click();
  const specification = page.getByRole('dialog', { name: 'Спецификация' });
  check('спецификация показывает ведомость открытого проекта', await specification.getByRole('heading', { name: 'Ведомость проекта' }).isVisible()
    && await specification.getByRole('row').count() > 1);
  const [csv] = await Promise.all([
    page.waitForEvent('download', { timeout: 15000 }),
    specification.getByRole('button', { name: 'Скачать CSV' }).click(),
  ]);
  const csvText = readFileSync(await csv.path(), 'utf8');
  check('спецификация выгружается в CSV', csv.suggestedFilename().endsWith('.csv')
    && csvText.includes('Оборудование') && csvText.split('\r\n').length > 2);
  await page.keyboard.press('Escape');
  await specification.waitFor({ state: 'hidden' });
  check('закрытие спецификации сохраняет щит', await devices.count() === countBefore + 1);

  await page.getByRole('button', { name: 'Полноэкранное пространство' }).click();
  check('полноэкранный режим скрывает доки', await page.locator('.shell-left:not([hidden])').count() === 0 && await page.locator('.shell-right:not([hidden])').count() === 0);
  await shot('fullscreen');
  await page.keyboard.press('Escape');
  check('Escape восстанавливает доки', await page.locator('.shell-left:not([hidden])').count() === 1);

  const points = page.getByRole('button', { name: 'Электроточки' });
  check('недоступный модуль показывает причину', /Планируемый модуль/.test(await points.getAttribute('aria-description') || ''));
  await points.evaluate(el => el.click());
  check('недоступный модуль сохраняет борд', await page.getByLabel('Рабочее поле щита').isVisible());

  await page.getByRole('separator', { name: 'Ширина левого дока' }).focus();
  await page.keyboard.press('ArrowLeft');
  check('изменение ширины дока с клавиатуры', (await page.locator('.shell-left').first().evaluate((el) => el.style.getPropertyValue('--dock-width'))) === '248px');
  check('борд сохраняет размеры холста', (await box('.drawing-area')).width > 400);

  check('нет ошибок страницы после сценария', pageErrors.length === 0, pageErrors.join(' | '));
  if (consoleErrors.length) console.log(`INFO console errors: ${consoleErrors.join(' | ')}`);
} catch (err) {
  check('сценарий выполнен полностью', false, String(err));
} finally {
  await browser.close();
}

const failed = results.filter((r) => !r.ok);
console.log(`RESULT ${results.length - failed.length}/${results.length} проверок пройдено`);
if (failed.length) process.exit(1);
