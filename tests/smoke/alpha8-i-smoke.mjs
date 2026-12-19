// Windows Portable regression: native dialogs, independent boards, and DINPROJ v3 persistence.
import { chromium } from 'playwright-core';
import JSZip from 'jszip';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';

const args = process.argv.slice(2);
const [exeDir, source = 'docs/fixtures/dinproj-v3/ts-built.dinproj'] = args.filter(arg => arg !== '--recovery');
if (!exeDir) {
  console.error('Использование: node tests/smoke/alpha8-i-smoke.mjs <каталог с EXE> [фикстура DINPROJ v3] [--recovery]');
  process.exit(2);
}
const exeName = 'din-studio-desktop-poc.exe';
const dir = mkdtempSync(join(resolve(exeDir), 'alpha8-i-smoke-'));
const exe = join(dir, exeName);
const fixture = join(dir, 'smoke-project.dinproj');
copyFileSync(resolve(exeDir, exeName), exe);
copyFileSync(source, fixture);
writeFileSync(join(dir, 'portable.flag'), '');
console.log(`Артефакты: ${dir}`);

const endpoint = 'http://127.0.0.1:9226';
const failures = [];
let child;
let browser;
let passed = 0;
function check(label, condition) {
  console.log(`${condition ? 'PASS' : 'FAIL'} ${label}`);
  if (condition) passed++;
  else failures.push(label);
}

async function launch() {
  child = spawn(exe, [], {
    cwd: dir,
    env: {
      ...process.env,
      APPDATA: join(dir, 'portable.flag', 'Roaming'),
      LOCALAPPDATA: join(dir, 'portable.flag', 'Local'),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9226',
    },
    stdio: 'ignore',
  });
  await once(child, 'spawn');
  for (let i = 0; i < 60; i++) {
    assert.equal(child.exitCode, null, 'Portable завершился до подключения WebView2');
    const targets = await fetch(`${endpoint}/json/list`, { signal: AbortSignal.timeout(2000) })
      .then(response => response.json()).catch(() => []);
    if (targets.some(target => target.type === 'page' && !target.url.startsWith('devtools'))) {
      browser = await chromium.connectOverCDP(endpoint);
      const page = browser.contexts().flatMap(context => context.pages())
        .find(candidate => !candidate.url().startsWith('devtools'));
      const errors = [];
      page.setDefaultTimeout(10_000);
      page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
      page.on('pageerror', error => errors.push(String(error)));
      await page.locator('.shell-app').waitFor();
      return { page, errors };
    }
    await delay(500);
  }
  throw new Error('CDP WebView2 недоступен');
}

async function stop() {
  if (child?.pid && child.exitCode === null && child.signalCode === null) {
    const exited = once(child, 'exit');
    child.kill();
    await exited;
  }
  await browser?.close().catch(() => {});
  child = browser = undefined;
}

async function dialog(page, shortcut, path) {
  await page.keyboard.press(shortcut);
  const result = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File',
    join(import.meta.dirname, 'dialog.ps1'), '-Path', path, '-ProcessId', String(child.pid)],
  { encoding: 'utf8', timeout: 40_000 });
  assert.equal(result.status, 0, `${result.error ?? ''} ${result.stdout} ${result.stderr}`);
  assert.match(result.stdout, /SUBMITTED/);
  assert.equal(result.stderr.trim(), '');
}

const board = (page, name) => page.locator('.tree-node[data-kind="board"] > .tree-row')
  .getByRole('button', { name, exact: true });
const building = (page, name) => page.locator(
  `.tree-node[data-kind="building"]:has(> .tree-row > .tree-item[title=${JSON.stringify(name)}])`);
const ownRow = node => node.locator(':scope > .tree-row');
const projectTab = page => page.getByRole('tab', { name: 'Проект', exact: true });
const notifySaved = page => page.getByText(/^DINPROJ сохранён: /).first().waitFor();

async function rename(page, row, title) {
  await row.locator('button[title="Переименовать"]').click();
  const input = page.getByRole('textbox', { name: 'Новое имя' });
  await input.fill(title);
  await input.press('Enter');
  await page.locator('.tree-node:is([data-kind="board"], [data-kind="building"]) > .tree-row > .tree-item')
    .getByText(title, { exact: true }).waitFor();
}

async function createBuilding(page, title) {
  await page.locator('.structure-actions button[title="Создать здание"]').click();
  await rename(page, ownRow(building(page, 'Новое здание')), title);
}

async function expectEquipment(page, count) {
  const expander = page.getByRole('button', { name: 'Развернуть: Монтажная панель', exact: true });
  if (await expander.isVisible()) await expander.click();
  await page.getByText(`Оборудование (${count})`, { exact: true }).waitFor({ timeout: 10_000 });
}

async function selectBoard(page, name, count) {
  await board(page, name).click();
  await expectEquipment(page, count);
}

async function openProject(page, path, name, replaceCheckpoint = false) {
  const confirmReplace = prompt => {
    if (prompt.type() === 'confirm' && prompt.message().startsWith('Заменить текущий проект?')) {
      return prompt.accept();
    }
    return prompt.dismiss();
  };
  if (replaceCheckpoint) page.on('dialog', confirmReplace);
  try {
    await dialog(page, 'Control+o', path);
  } finally {
    page.off('dialog', confirmReplace);
  }
  await projectTab(page).click();
  await board(page, name).waitFor({ timeout: 15_000 });
}

async function readProject(bytes) {
  const archive = await JSZip.loadAsync(bytes);
  const json = async name => JSON.parse(await archive.file(name).async('string'));
  return {
    manifest: await json('manifest.json'),
    project: await json('project.json'),
    relations: (await json('relations.json')).relations,
    board: async id => (await json(`documents/boards/${id}/document.json`)).project,
  };
}

function sameEquipment(actual, expected) {
  const keyed = equipment => ({
    models: new Map(equipment.models.map(model => [JSON.stringify([model.modelId, model.revision]), model])),
    instances: new Map(equipment.instances.map(instance => [
      JSON.stringify([instance.documentId, instance.instanceId]), instance,
    ])),
    graphics: new Map(equipment.graphics.map(graphic => [graphic.hash, graphic])),
  });
  return isDeepStrictEqual(keyed(actual), keyed(expected));
}

async function saveCopy(page, shortcut, requestedName) {
  const before = new Set(readdirSync(dir));
  await dialog(page, shortcut, join(dir, requestedName));
  const end = Date.now() + 10_000;
  while (Date.now() < end) {
    const created = readdirSync(dir).filter(name => name.endsWith('.dinproj') && !before.has(name));
    if (created.length === 1) {
      const path = join(dir, created[0]);
      console.log(`Копия DINPROJ: ${path}`);
      return path;
    }
    await delay(200);
  }
  throw new Error('Диалог сохранения не создал отдельный файл DINPROJ');
}

async function waitForCheckpoint(page, titles) {
  const end = Date.now() + 20_000;
  while (Date.now() < end) {
    const bytes = await page.evaluate(async () => {
      const databases = await indexedDB.databases();
      if (!databases.some(db => db.name === 'din-studio-projects')) return null;
      return new Promise((resolve, reject) => {
        const open = indexedDB.open('din-studio-projects');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const transaction = db.transaction('projects', 'readonly');
          const request = transaction.objectStore('projects').get('dinproj');
          transaction.oncomplete = () => {
            db.close();
            resolve(request.result ? Array.from(request.result) : null);
          };
          transaction.onabort = () => { db.close(); reject(transaction.error); };
        };
      });
    });
    if (bytes) {
      const checkpoint = await readProject(Uint8Array.from(bytes));
      if (titles.every(title => checkpoint.project.modules.some(module => module.name === title))) {
        return { checkpoint, bytes: Uint8Array.from(bytes) };
      }
    }
    await delay(250);
  }
  throw new Error('Автосохранение не записало обе правки до завершения процесса');
}

try {
  assert.equal(await fetch(`${endpoint}/json/list`, { signal: AbortSignal.timeout(2000) })
    .then(r => r.ok).catch(() => false), false,
    'CDP-порт 9226 занят');
  const original = await readProject(readFileSync(fixture));
  assert.equal(original.manifest.version, 3, 'Требуется DINPROJ v3');
  const baseBoard = original.project.modules.find(module => module.kind === 'board');
  assert.ok(baseBoard && original.project.modules.length === 2, 'Требуется фикстура ts-built.dinproj');
  const baseDocument = await original.board(baseBoard.documentId);
  const baseName = baseDocument.title;
  const baseCount = baseDocument.devices.length;
  let { page, errors } = await launch();
  const data = await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('data_info'));
  const portableRoot = join(dir, 'DINStudioPortable');
  check('с нерабочими APPDATA и LOCALAPPDATA открыт рабочий профиль Portable',
    data.mode === 'portable' && data.writable && !data.degraded
    && resolve(data.root) === portableRoot
    && existsSync(join(portableRoot, 'webview2', 'EBWebView', 'Local State')));
  await openProject(page, fixture, baseName);
  check('DINPROJ v3 открыт через нативный диалог', await board(page, baseName).isVisible());
  check('активный щит отмечен в дереве', await board(page, baseName).getAttribute('aria-current') === 'true');
  check('структурные действия доступны', await page.locator('.structure-actions button').count() === 2);

  await createBuilding(page, 'Здание A');
  await createBuilding(page, 'Здание B');
  check('оба здания созданы и переименованы', await building(page, 'Здание A').isVisible()
    && await building(page, 'Здание B').isVisible());

  await ownRow(building(page, 'Здание A')).locator('button[title="Создать щит в здании"]').click();
  const newBoard = 'Новый щит';
  await board(page, newBoard).waitFor();
  check('новый щит вложен в здание A', await building(page, 'Здание A')
    .locator(':scope > .tree-children').getByRole('button', { name: newBoard, exact: true }).isVisible());
  await expectEquipment(page, 0);
  await page.getByRole('tab', { name: 'Каталог', exact: true }).click();
  await page.locator('.panel-catalog-slot .catalog-item').first().click();
  await projectTab(page).click();
  await expectEquipment(page, 1);
  check('оборудование добавлено в новый щит', true);

  await selectBoard(page, baseName, baseCount);
  await selectBoard(page, newBoard, 1);
  await page.keyboard.press('Control+z');
  await expectEquipment(page, 0);
  await page.keyboard.press('Control+y');
  await expectEquipment(page, 1);
  await selectBoard(page, baseName, baseCount);
  check('переключение сохраняет оборудование и раздельную историю Undo/Redo', true);

  for (const name of ['Здание B', 'Здание A']) {
    const node = building(page, name);
    await ownRow(node).locator('button[title="Удалить здание (щиты останутся)"]').click();
    await ownRow(node).getByRole('button', { name: 'Да', exact: true }).click();
    await node.waitFor({ state: 'detached' });
  }
  check('удаление зданий сохранило оба щита', await board(page, baseName).isVisible()
    && await board(page, newBoard).isVisible());

  await page.keyboard.press('Control+s');
  await notifySaved(page);
  const savedBytes = readFileSync(fixture);
  const saved = await readProject(savedBytes);
  check('Ctrl+S записал DINPROJ v3 с новой ревизией', saved.manifest.version === 3
    && saved.manifest.projectRevision > original.manifest.projectRevision);

  const renamed = 'Щит для smoke';
  await rename(page, board(page, newBoard).locator('..'), renamed);
  const savedAs = await saveCopy(page, 'Control+Shift+s', 'smoke-copy.dinproj');
  const copiedBytes = readFileSync(savedAs);
  const copied = await readProject(copiedBytes);
  check('Сохранить как создало отдельный контейнер с последней правкой', copied.manifest.version === 3
    && copied.manifest.projectRevision > saved.manifest.projectRevision
    && copied.project.modules.some(module => module.name === renamed)
    && savedBytes.equals(readFileSync(fixture)));
  check('сохранены исходные провода и связи',
    isDeepStrictEqual((await copied.board(baseBoard.documentId)).wires, baseDocument.wires)
    && isDeepStrictEqual(copied.relations, original.relations));
  const snapshots = copied.project.equipment.models;
  check('сохранены исходные снимки оборудования', original.project.equipment.models.every(model =>
    snapshots.some(snapshot => isDeepStrictEqual(snapshot, model))));
  check('при редактировании нет ошибок консоли', errors.length === 0);
  if (errors.length) console.error(errors);

  await stop();
  ({ page, errors } = await launch());
  await openProject(page, savedAs, renamed, true);
  await selectBoard(page, renamed, 1);
  await selectBoard(page, baseName, baseCount);
  check('после перезапуска оба щита открылись с собственным оборудованием', true);
  check('при повторном открытии нет ошибок консоли', errors.length === 0);
  if (errors.length) console.error(errors);

  if (args.includes('--recovery')) {
    const recoveredBase = 'Восстановленный основной щит';
    const recoveredSecond = 'Восстановленный второй щит';
    await rename(page, board(page, baseName).locator('..'), recoveredBase);
    await selectBoard(page, renamed, 1);
    await rename(page, board(page, renamed).locator('..'), recoveredSecond);
    const { checkpoint, bytes } = await waitForCheckpoint(page, [recoveredBase, recoveredSecond]);
    check('автосохранение записало оба щита и данные проекта в DINPROJ v3',
      checkpoint.manifest.version === 3
      && sameEquipment(checkpoint.project.equipment, copied.project.equipment)
      && isDeepStrictEqual(checkpoint.relations, copied.relations)
      && isDeepStrictEqual((await checkpoint.board(baseBoard.documentId)).wires, baseDocument.wires));
    writeFileSync(join(dir, 'checkpoint.dinproj'), bytes);
    await stop();
    ({ page, errors } = await launch());
    await projectTab(page).click();
    await selectBoard(page, recoveredBase, baseCount);
    await selectBoard(page, recoveredSecond, 1);
    check('после аварийного завершения восстановлены несохранённые правки обоих щитов', true);
    const recoveredPath = await saveCopy(page, 'Control+s', 'recovered.dinproj');
    const recovered = await readProject(readFileSync(recoveredPath));
    check('восстановленная копия записана отдельно от исходного проекта',
      copiedBytes.equals(readFileSync(savedAs)) && savedBytes.equals(readFileSync(fixture))
      && [recoveredBase, recoveredSecond].every(title => recovered.project.modules.some(module => module.name === title))
      && sameEquipment(recovered.project.equipment, checkpoint.project.equipment)
      && isDeepStrictEqual(recovered.relations, checkpoint.relations));
    check('при аварийном восстановлении нет ошибок консоли', errors.length === 0);
    if (errors.length) console.error(errors);
  }
} catch (error) {
  console.error(error);
  const page = browser?.contexts().flatMap(context => context.pages()).find(candidate => !candidate.isClosed());
  if (page) {
    console.error((await page.locator('body').innerText({ timeout: 2000 }).catch(() => '')).slice(0, 2500));
    await page.screenshot({ path: join(dir, 'failure.png'), timeout: 2000 }).catch(() => {});
  }
  check('smoke завершился без исключения', false);
} finally {
  await stop();
}
console.log(`\nИтого: ${passed}/${passed + failures.length}`);
process.exitCode = failures.length ? 1 : 0;
