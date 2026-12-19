// ALPHA8-G: браузерные регрессии исправлений ревью REV-ALPHA8-G.
// G-01 — локальная копия переживает запуск оболочки и повторный старт;
// G-02 — выбор объектов со старыми ID через дерево, поиск и холст;
// G-03 — модалка перехватывает фоновые горячие клавиши; R-02 — повторный выбор.
// Запуск: node tools/alpha8-g-smoke.mjs [url]
// По умолчанию: file:///.../dist-shell/shell.html

import { existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import JSZip from 'jszip';
import { chromium } from 'playwright-core';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const shell = resolve(root, 'dist-shell/shell.html');
const url = process.argv[2] || `file:///${shell.replace(/\\/g, '/')}`;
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
page.setDefaultTimeout(10_000);
const pageErrors = [];
let downloads = 0;
page.on('pageerror', (e) => pageErrors.push(String(e)));
page.on('download', () => { downloads += 1; });

const results = [];
function check(name, ok, extra = '') {
  results.push({ name, ok: Boolean(ok) });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ` — ${extra}` : ''}`);
}
const signature = async () => [
  await page.locator('[data-device]').count(),
  await page.locator('[data-wire]').count(),
  await page.locator('[data-mount]').count(),
].join('/');

async function readLocal() {
  const readBytes = () => page.evaluate(async () => {
    const databases = await indexedDB.databases();
    if (!databases.some(db => db.name === 'din-studio-projects')) return null;
    const db = await new Promise((res, rej) => {
      const r = indexedDB.open('din-studio-projects', 1);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    const value = await new Promise((res, rej) => {
      const r = db.transaction('projects', 'readonly').objectStore('projects').get('dinproj');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    db.close();
    return value instanceof Uint8Array ? Array.from(value) : null;
  });
  const end = Date.now() + 10_000;
  while (Date.now() < end) {
    const bytes = await readBytes();
    if (bytes) {
      const zip = await JSZip.loadAsync(Uint8Array.from(bytes));
      const manifest = JSON.parse(await zip.file('manifest.json').async('string'));
      const board = manifest.documents.find(document => document.kind === 'board');
      const { project } = JSON.parse(await zip.file(board.path).async('string'));
      return { project, version: manifest.version };
    }
    await delay(150);
  }
  throw new Error('Автосохранение DINPROJ v3 отсутствует в IndexedDB');
}
const writeLocal = (project) => page.evaluate(async (value) => {
  try {
    const db = await new Promise((res, rej) => {
      const r = indexedDB.open('din-studio-projects', 1);
      r.onupgradeneeded = () => {
        if (!r.result.objectStoreNames.contains('projects')) r.result.createObjectStore('projects');
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    await new Promise((res, rej) => {
      const tx = db.transaction('projects', 'readwrite');
      tx.objectStore('projects').delete('dinproj');
      tx.objectStore('projects').put(value, 'current');
      tx.oncomplete = () => res(true);
      tx.onerror = () => rej(tx.error);
    });
    db.close();
  } catch { /* fallback: localStorage читается loadInitial(). */ }
  localStorage.setItem('panel-workbench-v4', JSON.stringify(value));
}, project);

async function bootEditor() {
  await page.goto(url, { waitUntil: 'load', timeout: 30000 });
  await page.locator('.shell-app').waitFor({ timeout: 15000 });
  await page.locator('[data-world]').waitFor({ state: 'attached', timeout: 15000 });
  await page.waitForTimeout(220);
}

try {
  await bootEditor();
  check('оболочка с редактором загружена без ошибок', pageErrors.length === 0, pageErrors.join(' | '));

  // --- G-01: автосохранение и восстановление локальной копии ---
  await page.getByRole('tab', { name: 'Каталог' }).click();
  await page.locator('.shell-left .catalog-item').first().waitFor({ state: 'attached', timeout: 10000 });
  await page.locator('.shell-left .catalog-item').first().click();
  const { project: saved, version } = await readLocal();
  check('автосохранение записало локальную копию DINPROJ v3', version === 3 && saved.devices.length > 0,
    `devices=${saved?.devices?.length}`);
  const sig = await signature();

  await page.reload({ waitUntil: 'load' });
  await page.locator('[data-world]').waitFor({ state: 'attached', timeout: 15000 });
  await page.waitForTimeout(250);
  const { project: afterRestart } = await readLocal();
  check('запуск оболочки не затирает локальную копию пустым проектом',
    afterRestart?.devices?.length === saved.devices.length,
    `${saved.devices.length} → ${afterRestart?.devices?.length}`);
  check('ранее сохранённый проект восстановлен после повторного запуска',
    (await signature()) === sig, `${sig} → ${await signature()}`);

  // --- G-02: старый идентификатор с пробелом ---
  const legacy = structuredClone(saved);
  legacy.devices[0].id = 'QF 1';
  legacy.devices[0].label = 'QF 1';
  await writeLocal(legacy);
  await page.reload({ waitUntil: 'load' });
  await page.locator('[data-world]').waitFor({ state: 'attached', timeout: 15000 });
  await page.waitForTimeout(250);
  check('проект с ID «QF 1» загружен без ошибок', pageErrors.length === 0, pageErrors.join(' | '));

  await page.getByRole('tab', { name: 'Проект', exact: true }).click();
  await page.getByRole('button', { name: 'Развернуть: Монтажная панель', exact: true }).click();
  await page.getByRole('button', { name: /^Развернуть: Оборудование \(/ }).click();
  const leaf = page.locator('.shell-left .tree-node[data-kind="device"] > .tree-row > .tree-item').first();
  await leaf.waitFor({ state: 'visible', timeout: 10000 });
  check('дерево показывает объект с пробелом в ID', (await leaf.innerText()).includes('QF 1'));
  await leaf.click();
  await page.waitForTimeout(150);
  check('выбор через дерево не падает', pageErrors.length === 0, pageErrors.join(' | '));
  check('выбранный узел дерева — объект «QF 1»',
    (await page.locator('.shell-left .tree-item.leaf.selected').innerText()).includes('QF 1'));

  // R-02: повторный выбор того же объекта, затем другой выбор на холсте.
  await leaf.click();
  await page.waitForTimeout(100);
  await page.locator('[data-device]').first().click();
  await page.waitForTimeout(150);
  check('повторный выбор и переход на холст не теряют событие', pageErrors.length === 0, pageErrors.join(' | '));

  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Палитра команд' });
  await palette.waitFor({ timeout: 5000 });
  const search = palette.getByLabel('Поиск команд и объектов');
  await search.fill('QF 1');
  await page.waitForTimeout(150);
  const hit = page.locator('.cmd-row[data-command-id^="object.focus:"]').first();
  check('поиск находит объект с пробелом в ID', await hit.count() > 0);
  await hit.click();
  await palette.waitFor({ state: 'hidden', timeout: 5000 });
  check('выбор через поиск не падает', pageErrors.length === 0, pageErrors.join(' | '));

  // --- G-03: приоритет модального окна ---
  await page.evaluate(() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); });
  const beforeModal = await signature();
  const downloadsBefore = downloads;
  // Справка доступна через блок управления библиотекой во вкладке «Каталог».
  await page.getByRole('tab', { name: 'Каталог' }).click();
  const libraryActions = page.locator('.equipment-library-actions');
  await libraryActions.locator(':scope > summary').click();
  await libraryActions.getByRole('button', { name: 'Справка и клавиши' }).click();
  const help = page.getByRole('dialog', { name: 'Справка' });
  check('справка открыта', await help.isVisible());
  for (const key of ['Delete', 'Control+z', 'Control+y', 'Control+o', 'Control+s']) {
    await page.keyboard.press(key);
  }
  await page.waitForTimeout(200);
  check('Delete/Ctrl+Z/Y/O/S за модалкой не меняют документ', (await signature()) === beforeModal);
  check('Ctrl+S в модалке не создаёт скачивание', downloads === downloadsBefore);
  check('модалка остаётся открытой после фоновых клавиш', await help.isVisible());
  await page.keyboard.press('Escape');
  check('Escape закрывает справку', await help.count() === 0);

  await page.screenshot({ path: resolve(shots, 'alpha8-g-final.png'), fullPage: false });
  check('нет ошибок страницы после сценария', pageErrors.length === 0, pageErrors.join(' | '));
} catch (err) {
  check('сценарий выполнен полностью', false, String(err));
} finally {
  await browser.close();
}

const failed = results.filter((item) => !item.ok);
console.log(`RESULT ${results.length - failed.length}/${results.length} проверок пройдено`);
process.exit(failed.length ? 1 : 0);
