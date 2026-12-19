import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const [fixture, output = 'docs/reports/evidence/ALPHA8-UX-I-POLISH/workflow.webm'] = process.argv.slice(2);
assert(fixture, 'node tools/alpha8-ux-i-record.mjs <DINPROJ> [workflow.webm]');
const executablePath = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find(path => path && existsSync(path));
const browser = await chromium.launch({ executablePath });
try {
  const viewport = { width: 1366, height: 768 };
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  await page.goto(pathToFileURL(resolve('dist-shell/shell.html')).href);
  await page.getByLabel('Файл проекта', { exact: true }).setInputFiles(resolve(fixture));
  await page.locator('[data-wire]').first().waitFor();
  await page.locator('.toast').waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: 'Вписать щит', exact: true }).click();
  const cdp = await context.newCDPSession(page);
  const frames = [];
  const start = performance.now();
  cdp.on('Page.screencastFrame', ({ data, sessionId }) => {
    const time = performance.now() - start;
    if (!frames.length || time - frames.at(-1).time >= 30) frames.push({ time, data });
    void cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 88, maxWidth: viewport.width, maxHeight: viewport.height });

  const pause = (ms = 420) => page.waitForTimeout(ms);
  const left = page.locator('.shell-left');
  const right = page.locator('.shell-right');
  const leftToggle = page.locator('#shell-toggle-left');
  const rightToggle = page.locator('#shell-toggle-right');
  assert(await left.isVisible() && await right.isVisible(), 'Both panels must start open');
  await pause(450);
  await page.getByRole('button', { name: 'Библиотека', exact: true }).click();
  await left.locator('.catalog-item').first().waitFor();
  await pause();
  await page.getByRole('tab', { name: 'Проект', exact: true }).click();
  await pause();
  await page.keyboard.press('Control+k');
  const search = page.getByRole('combobox', { name: 'Поиск команд и объектов' });
  await search.pressSequentially('QF4', { delay: 130 });
  await page.locator('.cmd-preview svg').waitFor();
  await pause(750);
  await search.press('ArrowDown');
  await pause(550);
  await search.press('Enter');
  await search.waitFor({ state: 'hidden' });
  await pause();
  const inspector = page.locator('.inspector-tabs');
  await inspector.getByRole('button', { name: 'Связи', exact: true }).click();
  await pause(700);
  await inspector.getByRole('button', { name: 'Свойства', exact: true }).click();
  await rightToggle.click();
  await right.waitFor({ state: 'hidden' });
  await pause();
  await leftToggle.click();
  await left.waitFor({ state: 'hidden' });
  await pause();
  await rightToggle.click();
  await right.waitFor();
  await pause();
  await leftToggle.click();
  await left.waitFor();
  await pause(650);
  const duration = performance.now() - start;
  await cdp.send('Page.stopScreencast');
  assert(frames.length >= 20, `Only ${frames.length} video frames captured`);

  const recordingDir = mkdtempSync(resolve(tmpdir(), 'tochno-recording-'));
  try {
    const timeline = frames.flatMap(({ time, data }, index) => {
      const name = `frame-${index}.jpg`;
      const interval = (frames[index + 1]?.time ?? duration) - time;
      writeFileSync(resolve(recordingDir, name), Buffer.from(data, 'base64'));
      return [`file '${name}'`, `duration ${Math.max(40, Math.min(interval, 1200)) / 1000}`];
    });
    timeline.push(`file 'frame-${frames.length - 1}.jpg'`);
    writeFileSync(resolve(recordingDir, 'timeline.txt'), timeline.join('\n') + '\n');
    const encoded = spawnSync(process.env.FFMPEG_PATH || 'ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-f', 'concat', '-safe', '1', '-i', 'timeline.txt',
      '-vf', 'fps=25,format=yuv420p', '-c:v', 'libvpx-vp9', '-crf', '24', '-b:v', '0',
      resolve(output),
    ], { cwd: recordingDir, windowsHide: true, encoding: 'utf8' });
    if (encoded.error) throw encoded.error;
    assert.equal(encoded.status, 0, encoded.stderr);
    const video = readFileSync(output);
    assert(video.length > 50000);
    assert.equal(video.subarray(0, 4).toString('hex'), '1a45dfa3');
    console.log(`PASS ${output}: ${frames.length} actual browser frames, ${(duration / 1000).toFixed(1)} s captured, ${video.length} encoded bytes`);
  } finally {
    rmSync(recordingDir, { recursive: true, force: true });
  }
} finally {
  await browser.close();
}
