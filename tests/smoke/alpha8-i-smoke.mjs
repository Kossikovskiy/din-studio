// Smoke-тест настольного приложения Alpha 8 пакет I: многодокументная структура.
// Portable EXE, штатное открытие через диалог, здания/щиты, независимость
// документов, Undo/Redo, сохранение и повторное открытие.
//
// Запуск и предусловия: docs/alpha8/desktop-smoke.md.
// Аргументы: <каталог запуска с EXE и данными Portable> <исходный .dinproj>.
import { chromium } from 'playwright-core';
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
const source = process.argv[3];
if (!dir || !source) {
  console.error('Использование: node tests/smoke/alpha8-i-smoke.mjs <каталог запуска> <исходный .dinproj>');
  process.exit(2);
}
const fixture = join(dir, 'smoke-project.dinproj');
const PORT = 9226;
const EXE = join(dir, 'din-studio-desktop-poc.exe');

rmSync(join(dir, 'DINStudioPortable'), { recursive: true, force: true });
copyFileSync(source, fixture);

const results = [];
const check = (name, ok, extra = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function killApp() {
  spawnSync('powershell', ['-NoProfile', '-Command',
    'Get-Process din-studio-desktop-poc -ErrorAction SilentlyContinue | Stop-Process -Force']);
}

async function launch() {
  const child = spawn(EXE, [], {
    env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}` },
    stdio: 'ignore',
  });
  let ready = false;
  for (let i = 0; i < 60 && !ready; i += 1) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      ready = (await r.json()).some((t) => t.type === 'page');
    } catch { /* ждём */ }
    if (!ready) await sleep(500);
  }
  if (!ready) throw new Error('CDP недоступен');
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
  const page = browser.contexts().flatMap((c) => c.pages()).find((p) => !p.url().startsWith('devtools'));
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.waitForTimeout(2500);
  return { child, browser, page, errors };
}

async function openViaDialog(page, pid, attempts = 2) {
  let text = '';
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    await page.keyboard.press('Control+O');
    await page.waitForTimeout(2500);
    const run = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File',
      join(import.meta.dirname ?? '.', 'dialog.ps1'), '-Path', fixture, '-ProcessId', String(pid ?? 0)], { encoding: 'utf8' });
    text = `${run.stdout ?? ''}${run.stderr ?? ''}`.trim();
    if (/SUBMITTED/.test(text) && !/Exception/i.test(text)) break;
    // Диалог мог не успеть открыться: закрываем его Esc и пробуем снова.
    await page.keyboard.press('Escape');
    await page.waitForTimeout(1500);
  }
  await page.waitForTimeout(4500);
  return text;
}

const labels = (page) => page.evaluate(() =>
  Array.from(document.querySelectorAll('.shell-left .tree-item')).map((n) => n.textContent?.trim() ?? ''));
const activeLabel = (page) => page.evaluate(() =>
  document.querySelector('.shell-left .tree-item.selected')?.textContent?.trim() ?? null);
const equipmentCount = (page) => page.evaluate(() => {
  const node = Array.from(document.querySelectorAll('.shell-left .tree-item'))
    .find((n) => /Оборудование \(\d+\)/.test(n.textContent ?? ''));
  const match = node?.textContent?.match(/Оборудование \((\d+)\)/);
  return match ? Number(match[1]) : null;
});
const statusText = (page) => page.evaluate(() => document.body.innerText.slice(0, 3000));
const board = (page, text) => page.locator('.shell-left button.tree-item.leaf', { hasText: text }).first();
const building = (page, text) => page.locator('.shell-left summary', {
  has: page.locator('.tree-actions button[title="Удалить здание (щиты останутся)"]'),
}).filter({ hasText: text }).first();
const showTree = async (page) => {
  await page.locator('.dock-tabs button', { hasText: 'Структура' }).click();
  await page.waitForTimeout(400);
};

async function createBuilding(page, title) {
  await page.locator('.structure-actions button', { hasText: 'Здание' }).click();
  await page.waitForTimeout(1500);
  await building(page, 'Новое здание').locator('.tree-actions button[title="Переименовать"]').click();
  const input = page.locator('.tree-rename');
  await input.waitFor({ timeout: 5000 });
  await input.fill(title);
  await input.press('Enter');
  await page.waitForTimeout(1200);
}

let session;
try {
  session = await launch();
  let { page, errors } = session;
  let dialogLog = await openViaDialog(page, session.child.pid);
  check('штатное открытие конверта подтверждено', /SUBMITTED/.test(dialogLog) && !/Exception/i.test(dialogLog),
    dialogLog.split('\n').filter(Boolean).slice(-1).join(''));

  const baseBoard = 'Тестовый щит DINPROJ v2';
  let list = await labels(page);
  check('открыт v2-проект с щитом', list.includes(baseBoard), JSON.stringify(list));
  check('активный щит отмечен в дереве', (await activeLabel(page)) === baseBoard, String(await activeLabel(page)));
  check('структурные действия доступны', await page.locator('.structure-actions button').count() === 2);

  // --- Два здания ---
  await createBuilding(page, 'Здание A');
  list = await labels(page);
  check('здание A создано и переименовано', list.includes('Здание A'), JSON.stringify(list));
  await createBuilding(page, 'Здание B');
  list = await labels(page);
  check('второе здание создано, имя первого сохранено', list.includes('Здание A') && list.includes('Здание B'), JSON.stringify(list));

  // --- Щит внутри здания ---
  await building(page, 'Здание A').locator('.tree-actions button[title="Создать щит в здании"]').click();
  await page.waitForTimeout(2000);
  list = await labels(page);
  check('щит создан внутри здания A', list.includes('Новый щит') && (await activeLabel(page)) === 'Новый щит', JSON.stringify(list));
  const nested = await page.evaluate(() => {
    const found = Array.from(document.querySelectorAll('.shell-left details.tree-node'))
      .find((n) => n.querySelector('summary .tree-item')?.textContent === 'Здание A');
    return Array.from(found?.querySelectorAll('.tree-children .tree-item') ?? []).map((n) => n.textContent);
  });
  check('щит отображается внутри здания A', JSON.stringify(nested).includes('Новый щит'), JSON.stringify(nested));

  // --- Оборудование независимо ---
  await page.locator('.dock-tabs button', { hasText: 'Каталог' }).click();
  await page.waitForTimeout(700);
  const catalog = page.locator('.panel-catalog-slot .catalog-item').first();
  const hasCatalog = await catalog.count() > 0;
  if (hasCatalog) await catalog.click();
  await page.waitForTimeout(1200);
  check('оборудование добавлено в новый щит', hasCatalog && (await equipmentCount(page)) === 1, String(await equipmentCount(page)));

  await showTree(page);
  await board(page, baseBoard).click();
  await page.waitForTimeout(1500);
  check('базовый щит не получил оборудование нового', (await equipmentCount(page)) === 0, String(await equipmentCount(page)));

  await board(page, 'Новый щит').click();
  await page.waitForTimeout(1500);
  check('оборудование нового щита сохранилось при переключении', (await equipmentCount(page)) === 1, String(await equipmentCount(page)));

  // --- Undo/Redo на уровне документа ---
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(1000);
  check('Undo отменяет правку активного щита', (await equipmentCount(page)) === 0, String(await equipmentCount(page)));
  await page.keyboard.press('Control+y');
  await page.waitForTimeout(1000);
  check('Redo возвращает правку', (await equipmentCount(page)) === 1, String(await equipmentCount(page)));
  await board(page, baseBoard).click();
  await page.waitForTimeout(1200);
  check('Undo/Redo не затронули второй щит', (await equipmentCount(page)) === 0, String(await equipmentCount(page)));

  // --- Удаление зданий ---
  await building(page, 'Здание B').locator('.tree-actions button[title="Удалить здание (щиты останутся)"]').click();
  await building(page, 'Здание B').locator('.tree-confirm button', { hasText: 'Да' }).click();
  await page.waitForTimeout(1500);
  list = await labels(page);
  check('пустое здание B удалено', !list.includes('Здание B') && list.includes('Здание A'), JSON.stringify(list));

  await building(page, 'Здание A').locator('.tree-actions button[title="Удалить здание (щиты останутся)"]').click();
  await building(page, 'Здание A').locator('.tree-confirm button', { hasText: 'Да' }).click();
  await page.waitForTimeout(1500);
  list = await labels(page);
  check('здание A со щитом удалено без потери щита', !list.includes('Здание A') && list.includes('Новый щит'), JSON.stringify(list));

  // --- Сохранение ---
  await page.keyboard.press('Control+s');
  await page.waitForTimeout(3000);
  const text = await statusText(page);
  check('v2 сохранён на месте без диалога', /DINPROJ v2 сохранён/.test(text), (text.match(/DINPROJ v2[^\n]*/) ?? [''])[0]);
  check('нет ошибок консоли', errors.length === 0, errors.slice(0, 2).join(' | '));

  await session.browser.close();
  killApp();
  await sleep(3000);

  // --- Повторное открытие ---
  session = await launch();
  page = session.page;
  dialogLog = await openViaDialog(page, session.child.pid);
  list = await labels(page);
  check('повторное открытие восстановило оба щита', list.includes(baseBoard) && list.includes('Новый щит'), JSON.stringify(list) + ' dialog=' + dialogLog.replace(/\s+/g, ' '));
  await board(page, 'Новый щит').click();
  await page.waitForTimeout(1500);
  check('оборудование сохранилось в файле', (await equipmentCount(page)) === 1, String(await equipmentCount(page)));
  await board(page, baseBoard).click();
  await page.waitForTimeout(1500);
  check('второй щит остался независимым', (await equipmentCount(page)) === 0, String(await equipmentCount(page)));
} catch (e) {
  check('smoke завершился без исключения', false, String(e));
} finally {
  if (session?.browser) { try { await session.browser.close(); } catch { /* ignore */ } }
  killApp();
}
const failed = results.filter((r) => !r.ok);
console.log(`\nИтого: ${results.length - failed.length}/${results.length}`);
process.exit(failed.length ? 1 : 0);
