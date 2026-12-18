import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtemp, readFile, writeFile, rm, mkdir, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, parse, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import JSZip from 'jszip';

const [archive, fixture, screenshot = 'docs/reports/evidence/ALPHA8-UX-I/webview2.png'] = process.argv.slice(2);
assert(archive && fixture, 'node tools/alpha8-ux-i-portable.mjs <Portable.zip> <v3.dinproj> [screenshot.png]');
const dir = await mkdtemp(join(tmpdir(), 'alpha8-ux-i-portable-'));
const executable = 'din-studio-desktop-poc.exe';
const projectFile = join(dir, 'visual-check.dinproj');
const port = process.env.SMOKE_CDP_PORT ?? '19347';
const endpoint = `http://127.0.0.1:${port}`;
let child;
let browser;
try {
  const zip = await JSZip.loadAsync(await readFile(archive));
  for (const name of [executable, 'portable.flag', 'PORTABLE.txt']) {
    await writeFile(join(dir, name), await zip.file(name).async('nodebuffer'));
  }
  await writeFile(projectFile, await readFile(fixture));
  child = spawn(join(dir, executable), [], {
    cwd: dir,
    env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}` },
    stdio: 'ignore',
  });
  let runtime;
  for (let attempt = 0; attempt < 60 && !runtime; attempt++) {
    try { runtime = await (await fetch(`${endpoint}/json/version`)).json(); }
    catch { await delay(500); }
  }
  assert(runtime, 'WebView2 CDP endpoint unavailable');
  browser = await chromium.connectOverCDP(endpoint);
  const context = browser.contexts()[0];
  assert(context, 'Tauri WebView2 context unavailable');
  const page = context.pages().find(tab => !tab.url().startsWith('devtools:')) ?? await context.waitForEvent('page');
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('dialog', dialog => dialog.accept());
  await page.locator('.shell-topbar').waitFor({ timeout: 30000 });
  assert(await page.evaluate(() => typeof window.__TAURI__?.core?.invoke === 'function'));
  assert((await stat(join(dir, 'DINStudioPortable'))).isDirectory());
  console.log(`PASS WebView2 portable · ${runtime.Browser} · ${page.url()}`);

  async function openFixture() {
    await page.keyboard.press('Control+O');
    let result = '';
    for (let attempt = 0; attempt < 8; attempt++) {
      try {
        result = execFileSync('powershell.exe', [
          '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', resolve('tests/smoke/dialog.ps1'),
          '-Path', projectFile, '-ProcessId', String(child.pid),
        ], { encoding: 'utf8', windowsHide: true });
        if (result.includes('SUBMITTED')) break;
      } catch {
        await delay(400);
      }
    }
    assert.match(result, /SUBMITTED/, 'native open dialog did not submit');
    await page.waitForFunction(() => Array.from(document.querySelectorAll('.toast'))
      .some(toast => /Открыт проект|toast-error/.test(`${toast.textContent} ${toast.className}`)));
    assert.equal(await page.locator('.toast-error').count(), 0, await page.locator('.toast-error').allTextContents());
  }

  await openFixture();
  await page.locator('[data-wire]').first().waitFor();
  const count = await page.locator('[data-device]').count();
  const wires = await page.locator('[data-wire]').count();
  assert(count > 0 && wires > 0, 'use a populated DINPROJ fixture with wires');
  await page.getByRole('button', { name: 'Вписать щит', exact: true }).click();
  await page.locator('.toast').waitFor({ state: 'hidden' });
  await mkdir(resolve(screenshot, '..'), { recursive: true });
  await page.screenshot({ path: screenshot, animations: 'disabled' });
  console.log(`PASS native DINPROJ open · ${count} equipment · ${wires} wires`);

  // Test actual layout and SVG geometry across painted frames, not just transition duration.
  assert(await page.evaluate(() => innerWidth >= 1280), 'use a desktop viewport for dock motion');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  for (const side of ['left', 'right']) {
    for (const closing of [true, false]) {
      const frames = await page.evaluate(async (side) => {
        const dock = document.querySelector(`.shell-${side}`);
        const canvas = document.querySelector('.board');
        const world = document.querySelector('[data-world]');
        const toolbar = document.querySelector('.shell-toolbar');
        const enclosure = Number(document.querySelector('[data-board-size]').textContent.split('×')[0].trim().replace(/\s/g, '').replace(',', '.'));
        const sample = () => {
          const panel = dock.getBoundingClientRect();
          const field = canvas.getBoundingClientRect();
          const tools = toolbar.getBoundingClientRect();
          const matrix = world.transform.baseVal.consolidate().matrix;
          const style = getComputedStyle(dock);
          return {
            width: panel.width,
            opacity: Number(style.opacity),
            visible: style.visibility === 'visible',
            seam: side === 'left' ? panel.right - field.left : panel.left - field.right,
            toolbarError: Math.max(Math.abs(tools.left - field.left), Math.abs(tools.right - field.right)),
            centerError: matrix.e + enclosure * matrix.a / 2 - field.width / 2,
          };
        };
        const rows = [sample()];
        // The earlier Board observer has committed its transform by the time
        // this observer runs in the same rendering step.
        const observer = new ResizeObserver(() => rows.push(sample()));
        observer.observe(canvas);
        document.getElementById(`shell-toggle-${side}`).click();
        await new Promise(resolve => setTimeout(resolve, 450));
        observer.disconnect();
        rows.push(sample());
        return rows;
      }, side);
      const action = `${side} ${closing ? 'close' : 'open'}`;
      const min = Math.min(frames[0].width, frames.at(-1).width);
      const max = Math.max(frames[0].width, frames.at(-1).width);
      const intermediate = frames.filter(frame => frame.width > min + 3 && frame.width < max - 3);
      assert(max - min > 100 && (closing ? frames[0].width > frames.at(-1).width : frames[0].width < frames.at(-1).width), `${action}: dock did not move`);
      assert(intermediate.length >= 2, `${action}: fewer than 2 intermediate frames`);
      const centerError = Math.max(...intermediate.map(frame => Math.abs(frame.centerError)));
      const seamError = Math.max(...intermediate.map(frame => Math.abs(frame.seam)));
      const toolbarError = Math.max(...intermediate.map(frame => frame.toolbarError));
      assert(intermediate.every(frame => frame.visible && frame.opacity === 1), `${action}: dock faded before its footprint was released`);
      assert(centerError <= 1 && seamError <= 1 && toolbarError <= 1,
        `${action}: canvas=${centerError}, seam=${seamError}, toolbar=${toolbarError}`);
      console.log(`PASS WebView2 ${action}: ${intermediate.length} intermediate frames, canvas ${centerError.toFixed(2)}px, seam ${seamError.toFixed(2)}px, toolbar ${toolbarError.toFixed(2)}px`);
    }
  }

  await page.getByRole('button', { name: 'Библиотека', exact: true }).click();
  await page.getByRole('tab', { name: 'Каталог', exact: true }).waitFor();
  await page.getByRole('tab', { name: 'Проект', exact: true }).click();
  await page.keyboard.press('Control+k');
  const query = page.getByRole('combobox', { name: 'Поиск команд и объектов' });
  await query.fill('QF4');
  await page.locator('.cmd-preview svg').waitFor();
  assert(await page.locator('.cmd-row mark').first().isVisible());
  await query.press('ArrowDown');
  const shot = parse(screenshot);
  await page.screenshot({ path: join(shot.dir, `${shot.name}-search.png`), animations: 'disabled' });
  await query.press('Escape');
  await query.waitFor({ state: 'hidden' });
  await page.keyboard.press('Control+k');
  assert.equal(await query.inputValue(), 'QF4');
  await query.press('Enter');
  await query.waitFor({ state: 'hidden' });
  if (!await page.locator('.shell-right').isVisible()) await page.locator('#shell-toggle-right').click();
  const field = page.locator('.shell-right').getByRole('textbox', { name: 'Обозначение', exact: true });
  await field.waitFor();
  await page.screenshot({ path: join(shot.dir, `${shot.name}-inspector.png`), animations: 'disabled' });
  await field.fill('QF40-UXI');
  await field.press('Tab');
  const right = page.locator('.shell-right');
  await page.locator('#shell-toggle-right').click();
  await right.waitFor({ state: 'hidden' });
  await page.locator('#shell-toggle-right').click();
  await right.waitFor();
  assert.equal(await field.inputValue(), 'QF40-UXI');
  console.log('PASS navigation, search highlight/preview/retained context, inspector and dock transitions');

  await page.getByRole('button', { name: 'Спецификация', exact: true }).click();
  const specification = page.getByRole('dialog', { name: 'Спецификация' });
  await specification.getByRole('table').first().waitFor();
  assert.equal(await specification.getByRole('table').count(), 3);
  await page.keyboard.press('Escape');
  await specification.waitFor({ state: 'hidden' });
  console.log('PASS specification tables and return to canvas');

  const original = await readFile(projectFile);
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await page.waitForFunction(() => Boolean(document.querySelector('.toast, .toast-error')));
  const status = await page.locator('.toast').first().innerText();
  assert.match(status, /сохран[её]н/i);
  const saved = await JSZip.loadAsync(await readFile(projectFile));
  const manifest = JSON.parse(await saved.file('manifest.json').async('text'));
  assert.equal(manifest.version, 3);
  assert.notDeepEqual(await readFile(projectFile), original);
  assert.deepEqual(errors, []);
  console.log(`PASS native save · manifest v${manifest.version} · ${status} · before ${original.length} bytes`);
  await page.reload();
  await page.locator('.shell-topbar').waitFor();
  await openFixture();
  await page.locator('[data-wire]').first().waitFor();
  assert.equal(await page.locator('[data-device]').count(), count);
  assert.equal(await page.locator('[data-wire]').count(), wires);
  await page.keyboard.press('Control+k');
  await query.fill('QF40-UXI');
  await page.locator('.cmd-preview').getByText('QF40-UXI', { exact: true }).waitFor();
  await query.press('Escape');
  console.log('PASS native reopen · devices and wires preserved');
} finally {
  await browser?.close().catch(() => undefined);
  child?.kill();
  await rm(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 500 });
}
