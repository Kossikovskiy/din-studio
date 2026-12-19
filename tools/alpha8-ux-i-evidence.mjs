import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import JSZip from 'jszip';

const [input = 'dist-shell/shell.html', phase = 'after'] = process.argv.slice(2);
assert.match(phase, /^(before|after)$/);
const url = /^https?:/.test(input) ? input : pathToFileURL(resolve(input)).href;
const output = resolve(process.env.SMOKE_SCREENSHOTS || 'docs/reports/evidence/ALPHA8-UX-I', phase);
mkdirSync(output, { recursive: true });

const executablePath = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find(candidate => candidate && existsSync(candidate));
const browser = await chromium.launch({ executablePath });
const catalog = JSON.parse(readFileSync('src/equipment-library.json', 'utf8')).models;
const modelIds = ['visio-1-8108', 'visio-1-8184', 'visio-1-8414', 'visio-1-8462', 'visio-1-8364', 'visio-1-808'];
const models = modelIds.map(id => catalog.find(model => model.id === id));
const locations = ['Ввод и защита', 'Освещение', 'Розеточные группы', 'Автоматика'];
const devices = locations.flatMap((location, row) => {
  let x = 40;
  const sequence = [models[row], ...Array.from({ length: 10 }, (_, index) => models[1 + (index + row) % 5])];
  return sequence.map((model, column) => {
    const number = row * sequence.length + column + 1;
    const device = {
      id: `device-${number}`, model: model.id, label: `QF${number}`,
      notes: `${location} · ${column + 1}`, layerId: 'base',
      x, y: 70 + row * 145 - model.height / 2,
    };
    x += Math.ceil(model.width / 18) * 18;
    return device;
  });
});
const wires = devices.slice(0, 27).filter((_, index) => index % 3 !== 2).map((from, index) => ({
  id: `wire-${index + 1}`, from: { device: from.id, side: 'bottom', pole: 0 },
  to: { device: devices[devices.indexOf(from) + 11].id, side: 'top', pole: 0 },
  layerId: 'base', index: index + 1, color: ['#c15324', '#2568cc', '#344055'][index % 3], section: 1.5,
}));
const project = {
  format: 'panel-workbench', version: 4, title: 'ЩА-120 · Главный щит', layout: 'panel',
  panel: { modulesPerRail: 30, totalModules: 120, rows: 4, moduleWidth: 18, rowSpacing: 145, frameGap: 50 },
  layers: [{ id: 'base', name: 'Основной', hidden: false, locked: false, exclude: false }],
  customFigures: [], guides: [], devices, wires,
};
const fixture = { name: 'alpha8-ux-i.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)) };

try {
  const sizes = process.env.POLISH_VISUAL === '1'
    ? [[1366, 768], [1920, 1080], [2560, 1440]]
    : [[1920, 1080], [1366, 768], [1024, 600]];
  if (phase === 'after' && process.env.POLISH_VISUAL !== '1') sizes.push([2560, 1440]);
  for (const [width, height] of sizes) {
    const size = `${width}x${height}`;
    const context = await browser.newContext({ viewport: { width, height }, acceptDownloads: true });
    const page = await context.newPage();
    page.setDefaultTimeout(7500);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('dialog', dialog => dialog.accept());
    const shot = async name => {
      assert.deepEqual(errors, [], size);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, size);
      await page.screenshot({ path: resolve(output, `${size}-${name}.png`), animations: 'disabled', timeout: 15000 });
      console.log(`${phase} ${size} ${name}`);
    };
    await page.goto(url, { timeout: 30000 });
    await page.locator('[data-world]').waitFor({ state: 'attached' });
    await shot('01-new');
    const file = page.getByLabel('Файл проекта', { exact: true });
    await file.setInputFiles(fixture);
    const selectedDevice = page.locator('[data-device="device-4"]');
    await selectedDevice.waitFor().catch(async error => {
      throw new Error(await page.locator('.toast-error').allTextContents(), { cause: error });
    });
    const wire = page.getByRole('button', { name: 'Выбрать провод 1', exact: true });
    await wire.waitFor({ timeout: 15000 });
    assert.equal(await page.locator('[data-device]').count(), devices.length);
    assert.equal(await page.locator('[data-wire]').count(), wires.length);
    await page.locator('.toast').waitFor({ state: 'hidden' });
    await shot('02-board');
    const left = page.locator('.shell-left');
    const right = page.locator('.shell-right');
    const leftToggle = page.locator('#shell-toggle-left');
    const rightToggle = page.locator('#shell-toggle-right');
    if (!await left.isVisible()) await leftToggle.click();
    await left.getByRole('tab', { name: /^(Проект|Структура)$/ }).click();
    const branch = left.locator('details.tree-node:not([open]) > summary').filter({ hasText: /^Монтажная панель/ }).first();
    if (await branch.isVisible()) await branch.click();
    const expand = left.getByRole('button', { name: /^Развернуть: / }).first();
    if (await expand.isVisible()) await expand.click();
    const equipment = left.locator('details.tree-node:not([open]) > summary').filter({ hasText: /^Оборудование/ }).first();
    if (await equipment.isVisible()) await equipment.click();
    const expandEquipment = left.getByRole('button', { name: /^Развернуть: Оборудование/ }).first();
    if (await expandEquipment.isVisible()) await expandEquipment.click();
    await shot('03-tree');
    await left.getByRole('tab', { name: 'Каталог', exact: true }).click();
    await left.locator('.catalog-item').first().waitFor();
    await shot('04-catalog');

    await left.getByRole('tab', { name: /^(Проект|Структура)$/ }).click();
    if (width < 1280 && await left.isVisible()) {
      await leftToggle.click();
      await left.waitFor({ state: 'hidden' });
    }
    await selectedDevice.click();
    if (!await right.isVisible()) await rightToggle.click();
    await right.locator('.inspector .object-title h3').waitFor();
    assert.equal(await right.getByRole('textbox').first().inputValue(), 'QF4');
    await shot('05-device');
    await wire.press('Enter');
    await right.locator('.inspector').getByText(/Провод 1/).first().waitFor();
    await shot('06-wire');

    if (width < 1280 && await right.isVisible()) {
      await rightToggle.click();
      await right.waitFor({ state: 'hidden' });
    }
    await selectedDevice.click({ button: 'right' });
    await page.getByRole('menu').filter({ has: page.getByRole('menuitem', { name: 'Копировать', exact: true }) }).waitFor();
    await shot('07-context');
    await page.keyboard.press('Escape');

    if (await left.isVisible()) await leftToggle.click();
    if (await right.isVisible()) await rightToggle.click();
    const nav = page.getByRole('button', { name: 'Компактный режим навигации' });
    if (await nav.isVisible()) await nav.click();
    await shot('08-collapsed');
    await page.getByRole('button', { name: 'Полноэкранное пространство', exact: true }).click();
    await shot('09-focus');
    await page.keyboard.press('Escape');
    console.log(`PASS ${phase} ${size}: 9 screenshots, ${devices.length} devices, ${wires.length} wires`);

    if (phase === 'after') {
      await page.keyboard.press('Control+k');
      const query = page.getByRole('combobox', { name: 'Поиск команд и объектов' });
      await query.fill('QF4');
      await page.locator('.cmd-preview svg').waitFor();
      assert(await page.locator('.cmd-row mark').first().isVisible());
      await query.press('ArrowDown');
      assert(await query.getAttribute('aria-activedescendant'));
      await shot('10-search');
      await query.press('Escape');
      await query.waitFor({ state: 'hidden' });
      await page.keyboard.press('Control+k');
      assert.equal(await query.inputValue(), 'QF4');
      await query.press('Escape');
      await query.waitFor({ state: 'hidden' });
      console.log(`PASS ${size}: search highlighting, preview, keyboard, retained query`);
      if (process.env.POLISH_VISUAL === '1' && width === 1366) {
        await page.getByRole('button', { name: 'Электроточки', exact: true }).hover({ force: true });
        const tooltip = page.locator('.workspace-tooltip');
        await tooltip.waitFor();
        assert.match(await tooltip.innerText(), /Электроточки|Планируемый модуль/);
        await shot('11-tooltip');
        await page.mouse.move(width / 2, height - 10);
      }
    }

    if (phase === 'after' && width === 1920 && process.env.VISUAL_ONLY !== '1') {
      const saved = page.waitForEvent('download');
      await page.keyboard.press('Control+s');
      const download = await saved;
      assert.match(download.suggestedFilename(), /\.dinproj$/);
      const downloadedPath = await download.path();
      const savedProject = readFileSync(downloadedPath);
      if (process.env.DINPROJ_SCREENSHOT_FIXTURE) {
        writeFileSync(process.env.DINPROJ_SCREENSHOT_FIXTURE, savedProject);
      }
      const zip = await JSZip.loadAsync(savedProject);
      const manifest = JSON.parse(await zip.file('manifest.json').async('text'));
      assert.equal(manifest.version, 3);
      await file.setInputFiles({
        name: download.suggestedFilename(), mimeType: 'application/zip',
        buffer: savedProject,
      });
      await page.locator('.toast').getByText(/Открыт проект DINPROJ/).waitFor();
      await page.waitForFunction(expected => document.querySelectorAll('[data-wire]').length === expected,
        wires.length, { timeout: 15000 });
      assert.equal(await page.locator('[data-device]').count(), devices.length);
      assert.equal(await page.locator('[data-wire]').count(), wires.length);
      if (!await right.isVisible()) await rightToggle.click();
      await right.getByRole('button', { name: 'Спецификация', exact: true }).click();
      const csv = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Скачать CSV', exact: true }).click();
      const specification = await csv;
      assert.match(specification.suggestedFilename(), /\.csv$/);
      const rows = readFileSync(await specification.path(), 'utf8');
      assert.match(rows, /Systeme9/);
      assert.match(rows, /QF1/);
      await page.keyboard.press('Escape');
      await page.getByRole('dialog', { name: 'Спецификация' }).waitFor({ state: 'hidden' });
      await selectedDevice.click();
      await page.keyboard.press('Delete');
      await selectedDevice.waitFor({ state: 'detached' });
      await page.waitForFunction(() => {
        const undo = document.querySelector('.canvas-toolbar button[aria-label="Отменить"]');
        return undo && !undo.disabled;
      });
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await page.keyboard.press('Control+z');
      await selectedDevice.waitFor();
      assert.equal(await page.locator('[data-device]').count(), devices.length);
      await page.waitForFunction(() => {
        const redo = document.querySelector('.canvas-toolbar button[aria-label="Повторить"]');
        return redo && !redo.disabled;
      });
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await page.keyboard.press('Control+y');
      await selectedDevice.waitFor({ state: 'detached' });
      assert.deepEqual(errors, []);
      console.log('PASS after: Delete, Undo, Redo, DINPROJ v3 save and reopen with routed wires, specification CSV');
    }
    await context.close();
  }
} finally {
  await browser.close();
}
