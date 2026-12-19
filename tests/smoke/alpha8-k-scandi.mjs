// Windows acceptance with the owner's original SCANDI-S9 archive.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { copyFile, mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import JSZip from 'jszip';

const [exeArg, inputArg, htmlArg, artifactsArg] = process.argv.slice(2);
assert.ok(artifactsArg, 'Expected EXE, original SCANDI-S9.dinproj, standalone HTML and artifacts directory');
const input = resolve(inputArg);
const html = pathToFileURL(resolve(htmlArg)).href;
const artifacts = resolve(artifactsArg);
await mkdir(artifacts, { recursive: true });
const dir = await mkdtemp(join(artifacts, 'scandi-'));
const copy = join(dir, 'SCANDI-original.dinproj');
const fromHtml = join(dir, 'SCANDI-from-html.dinproj');
const preferredPortable = join(dir, 'SCANDI-from-portable.dinproj');
const exe = join(dir, 'din-studio-desktop-poc.exe');
await copyFile(input, copy);
await copyFile(resolve(exeArg), exe);
await writeFile(join(dir, 'portable.flag'), '');
console.log(dir);

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const originalHash = sha256(await readFile(input));

async function inventory(file) {
  const archive = await JSZip.loadAsync(await readFile(file), { checkCRC32: true });
  const json = async name => JSON.parse(await archive.file(name).async('string'));
  const manifest = await json('manifest.json');
  const project = await json('project.json');
  const lookup = await Promise.all(manifest.documents.map(async document =>
    [document.id, await json(document.path)]));
  return {
    revision: manifest.projectRevision,
    manifest, project,
    relations: await json('relations.json'),
    documents: Object.fromEntries(lookup),
  };
}

const baseline = await inventory(input);
const board = baseline.manifest.documents.find(document => document.kind === 'board');
const originalTitle = baseline.documents[board.id].project.title;
const renamed = originalTitle + ' — ALPHA8-K';
const blankCodes = baseline.project.equipment.models.filter(model => model.code === '');
assert.ok(blankCodes.length > 0, 'The original fixture must contain empty codes');

function checkPreserved(actual) {
  assert.deepEqual(actual.relations, baseline.relations);
  assert.deepEqual(actual.project.equipment, baseline.project.equipment);
  for (const [id, initial] of Object.entries(baseline.documents)) {
    const saved = actual.documents[id];
    assert.ok(saved, id);
    if (initial.project) {
      assert.equal(saved.project.devices.length, initial.project.devices.length);
      assert.deepEqual(saved.project.wires, initial.project.wires);
    }
  }
}

const edge = process.env.CHROME_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const port = 9227;
const endpoint = 'http://127.0.0.1:' + port;
let child, nativeBrowser, controlBrowser;
const failures = [];
function watch(page) {
  page.setDefaultTimeout(20_000);
  page.on('pageerror', error => failures.push(String(error)));
}
function boardButton(page, title) {
  return page.locator('.tree-node[data-kind="board"] > .tree-row').getByRole('button', { name: title, exact: true });
}
async function nativeDialog(page, keys, file) {
  await page.keyboard.press(keys);
  const result = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass',
    '-File', join(import.meta.dirname, 'dialog.ps1'), '-Path', file, '-ProcessId', String(child.pid)],
  { encoding: 'utf8', timeout: 40_000 });
  assert.equal(result.status, 0, result.error?.message ?? result.stderr);
  assert.match(result.stdout, /SUBMITTED/);
}
async function nativeOpen(page, file, title) {
  await nativeDialog(page, 'Control+o', file);
  await page.getByRole('tab', { name: 'Проект', exact: true }).click();
  await boardButton(page, title).waitFor();
}

async function controlOpen(file, title) {
  const page = await controlBrowser.newPage({ acceptDownloads: true });
  watch(page);
  await page.goto(html);
  const picker = page.locator('input[type="file"][accept*=".dinproj"]').first();
  await picker.setInputFiles(file);
  // Автономная HTML-оболочка Alpha 8 показывает имя проекта в .project-name.
  await page.locator('.project-name').filter({ hasText: title }).waitFor();
  return page;
}

try {
  assert.equal(await fetch(endpoint + '/json/list').then(r => r.ok).catch(() => false), false);
  child = spawn(exe, [], {
    cwd: dir,
    env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=' + port },
    stdio: 'ignore',
  });
  await once(child, 'spawn');
  for (let attempt = 0; attempt < 60 && !nativeBrowser; attempt++) {
    assert.equal(child.exitCode, null);
    const pages = await fetch(endpoint + '/json/list', { signal: AbortSignal.timeout(2000) })
      .then(response => response.json()).catch(() => []);
    if (pages.some(page => page.type === 'page')) nativeBrowser = await chromium.connectOverCDP(endpoint);
    else await delay(500);
  }
  assert.ok(nativeBrowser, 'WebView2 unavailable');
  const native = nativeBrowser.contexts()[0].pages()[0];
  watch(native);
  await native.locator('.shell-app').waitFor();
  await nativeOpen(native, copy, originalTitle);
  const row = boardButton(native, originalTitle).locator('..');
  await row.locator('button[title="Переименовать"]').click();
  const name = native.getByRole('textbox', { name: 'Новое имя' });
  await name.fill(renamed);
  await name.press('Enter');
  await boardButton(native, renamed).waitFor();
  const beforeSaveAs = await readdir(dir);
  await nativeDialog(native, 'Control+Shift+s', preferredPortable);
  await native.getByText(/^DINPROJ сохранён: /).first().waitFor();
  const newFiles = (await readdir(dir)).filter(file => file.endsWith('.dinproj') && !beforeSaveAs.includes(file));
  assert.equal(newFiles.length, 1, 'Expected one new Portable copy');
  const fromPortable = join(dir, newFiles[0]);
  const nativeSaved = await inventory(fromPortable);
  checkPreserved(nativeSaved);
  assert.equal(nativeSaved.revision, baseline.revision + 1);
  assert.equal(nativeSaved.documents[board.id].project.title, renamed);
  await nativeOpen(native, fromPortable, renamed);
  assert.equal(sha256(await readFile(copy)), originalHash);
  console.log('PASS исходный SCANDI открыт, отредактирован, сохранён копией и открыт заново в WebView2');

  controlBrowser = await chromium.launch({ executablePath: edge });
  const control = await controlOpen(fromPortable, renamed);
  assert.equal((await control.locator('.project-name').first().innerText()).trim(), renamed);
  const download = control.waitForEvent('download');
  await control.keyboard.press('Control+s');
  await (await download).saveAs(fromHtml);
  const browserSaved = await inventory(fromHtml);
  checkPreserved(browserSaved);
  assert.equal(browserSaved.revision, nativeSaved.revision + 1);
  await nativeOpen(native, fromHtml, renamed);
  await native.keyboard.press('Control+s');
  await native.getByText(/^DINPROJ сохранён: .*SCANDI-from-html\.dinproj/).first().waitFor();
  const roundTrip = await inventory(fromHtml);
  checkPreserved(roundTrip);
  assert.equal(roundTrip.revision, browserSaved.revision + 1);
  assert.deepEqual(roundTrip.project.equipment.models.filter(model => model.code === ''), blankCodes);
  assert.equal(sha256(await readFile(input)), originalHash);
  assert.deepEqual(failures, []);
  console.log('PASS Portable → HTML → Portable, пустые артикулы, ревизии, связи и провода');
} finally {
  await controlBrowser?.close();
  if (child && child.exitCode === null && child.signalCode === null) {
    const exited = once(child, 'exit');
    child.kill();
    await exited;
  }
  await nativeBrowser?.close().catch(() => {});
}
