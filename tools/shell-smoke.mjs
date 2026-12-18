// Alpha 8: браузерная проверка интегрированной оболочки с реальным редактором.
// Демонстрационные документы пакета C удалены: сценарий проверяет каталог,
// борд Щитовой и палитру команд. Запуск: node tools/shell-smoke.mjs [url]
// По умолчанию ожидает dev-сервер http://127.0.0.1:5174/shell.html
// (npm run dev:shell). Снимки сохраняются в docs/screenshots/.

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
const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
const page = await context.newPage();
const pageErrors = [];
const consoleErrors = [];
page.on('pageerror', (e) => pageErrors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });

const results = [];
function check(name, ok, extra = '') {
  results.push({ name, ok: Boolean(ok) });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);
}
const box = async (selector) => page.locator(selector).first().boundingBox();
const widthOf = async (selector) => (await box(selector))?.width ?? 0;
const cssWidth = async (selector) => page.locator(selector).first().evaluate((el) => el.style.width);
const overflow = () => page.evaluate(() => ({
  scroll: document.documentElement.scrollWidth,
  client: document.documentElement.clientWidth,
}));

try {
  await page.goto(url, { waitUntil: 'load', timeout: 30000 });
  await page.locator('.shell-app').waitFor({ timeout: 10000 });

  check('оболочка загружена без ошибок страницы', pageErrors.length === 0, pageErrors.join(' | '));
  check('высота верхней панели 40 px', Math.round((await box('.shell-topbar')).height) === 40);
  check('высота вкладок 32 px', Math.round((await box('.shell-tabs')).height) === 32);
  check('высота инструментов 36 px', Math.round((await box('.shell-toolbar')).height) === 36);
  check('высота строки состояния 24 px', Math.round((await box('.status-bar')).height) === 24);
  check('обычная навигация 72 px', Math.round(await widthOf('.shell-nav')) === 72);
  check('левый док 264 px, правый 304 px',
    Math.round(await widthOf('.shell-left')) === 264 && Math.round(await widthOf('.shell-right')) === 304);

  // Три разрешения: логическая ширина 2560 соответствует 4K при 150%.
  for (const [w, h] of [[1366, 768], [1920, 1080], [2560, 1440]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(120);
    const o = await overflow();
    check(`${w}×${h}: нет горизонтального переполнения`, o.scroll <= o.client + 1, `scroll=${o.scroll}, client=${o.client}`);
    await page.screenshot({ path: resolve(shots, `shell-${w}x${h}.png`), fullPage: false });
  }
  await page.setViewportSize({ width: 1366, height: 768 });

  // Компактный режим.
  await page.getByRole('button', { name: 'Компактный режим навигации' }).click();
  check('компактная навигация 48 px', Math.round(await widthOf('.shell-nav')) === 48);
  await page.getByRole('button', { name: 'Обычная навигация' }).click();
  check('возврат к навигации 72 px', Math.round(await widthOf('.shell-nav')) === 72);

  // Реальный редактор вместо удалённых демонстрационных документов.
  await page.getByRole('tab', { name: 'Каталог' }).click();
  await page.locator('.shell-left .catalog-item').first().waitFor({ state: 'attached', timeout: 10000 });
  check('каталог реального редактора доступен', await page.locator('.shell-left .catalog-item').count() > 0);
  check('борд Щитовой смонтирован в оболочке', await page.locator('[data-world]').count() > 0);

  // Скрытие и изменение размеров доков.
  await page.getByRole('button', { name: 'Структура', exact: true }).click();
  check('левый док скрыт', await page.locator('.shell-left:not([hidden])').count() === 0);
  await page.getByRole('button', { name: 'Структура', exact: true }).click();
  check('левый док показан', await page.locator('.shell-left:not([hidden])').count() === 1);
  await page.getByRole('button', { name: 'Свойства', exact: true }).click();
  check('правый док скрыт', await page.locator('.shell-right:not([hidden])').count() === 0);
  await page.getByRole('button', { name: 'Свойства', exact: true }).click();

  const separator = page.getByRole('separator', { name: 'Ширина левого дока' });
  await separator.focus();
  await page.keyboard.press('ArrowLeft');
  check('изменение ширины с клавиатуры', (await cssWidth('.shell-left')) === '248px', await cssWidth('.shell-left'));
  await separator.focus();
  await page.keyboard.press('Home');
  check('минимум левого дока 208 px', (await cssWidth('.shell-left')) === '208px');
  await separator.focus();
  await page.keyboard.press('End');
  check('максимум левого дока 420 px', (await cssWidth('.shell-left')) === '420px');

  // Фокус: контур 2 px цвета #125CBC.
  await page.locator('#shell-search').focus();
  const focus = await page.locator('#shell-search').evaluate((el) => {
    const s = getComputedStyle(el);
    return { width: s.outlineWidth, color: s.outlineColor, active: document.activeElement === el };
  });
  // ALPHA8-UX-H: контур задаётся токеном Powder Precision --pp-accent-700 (#7A4F5D).
  // Проверка остаётся строгой: активный элемент, ровно 2 px и точный цвет.
  check('клавиатурный фокус имеет видимый контур 2 px',
    focus.active && focus.width === '2px' && focus.color === 'rgb(122, 79, 93)', JSON.stringify(focus));

  // Полноэкранный режим и восстановление раскладки по Escape.
  await page.getByRole('button', { name: 'Полноэкранное пространство' }).click();
  check('полноэкранный режим скрывает доки',
    await page.locator('.shell-left:not([hidden])').count() === 0 && await page.locator('.shell-right:not([hidden])').count() === 0);
  await page.keyboard.press('Escape');
  check('Escape восстанавливает доки',
    await page.locator('.shell-left:not([hidden])').count() === 1 && await page.locator('.shell-right:not([hidden])').count() === 1);

  // Панель проблем.
  await page.getByRole('button', { name: 'Показать проблемы' }).click();
  const problemsHeight = (await box('.problems-panel')).height;
  check('панель проблем 180–320 px', problemsHeight >= 180 && problemsHeight <= 320, String(problemsHeight));
  await page.getByRole('button', { name: 'Свернуть панель проблем' }).click();
  check('панель проблем свернута', await page.locator('.problems-panel').count() === 0);

  // Недоступный модуль сохраняет объяснение и доступ к файлу.
  await page.getByRole('button', { name: /Точки/ }).first().click();
  check('недоступный модуль показывает причину', /недоступен|Планируемый модуль точек/.test(await page.locator('.state-panel').innerText()));
  await page.getByRole('button', { name: /Щитовая/ }).first().click();

  // Палитра команд — реально поддерживаемая функциональность оболочки.
  await page.locator('#shell-search').click();
  const palette = page.getByRole('dialog', { name: 'Палитра команд' });
  check('поиск открывает палитру команд', await palette.isVisible());
  await page.keyboard.press('Escape');
  check('Escape закрывает палитру', await palette.count() === 0);

  // Восстановление раскладки и сохранение профиля между перезагрузками.
  await page.locator('.file-menu > summary').click();
  await page.getByRole('menuitem', { name: /Восстановить раскладку/ }).click();
  check('восстановление раскладки', (await cssWidth('.shell-left')) === '264px' && Math.round(await widthOf('.shell-nav')) === 72);
  await page.getByRole('button', { name: 'Компактный режим навигации' }).click();
  await page.reload({ waitUntil: 'load' });
  await page.locator('.shell-app').waitFor();
  check('профиль сохраняется после перезагрузки', Math.round(await widthOf('.shell-nav')) === 48);
  await page.getByRole('button', { name: 'Обычная навигация' }).click();

  await page.screenshot({ path: resolve(shots, 'shell-final.png'), fullPage: false });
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
