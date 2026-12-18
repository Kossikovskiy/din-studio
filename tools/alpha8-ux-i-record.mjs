import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const [fixture, output = 'docs/reports/evidence/ALPHA8-UX-I/workflow.webm'] = process.argv.slice(2);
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

  const pause = (ms = 650) => page.waitForTimeout(ms);
  await pause(800);
  await page.getByRole('button', { name: 'Библиотека', exact: true }).click();
  await pause();
  await page.getByRole('tab', { name: 'Проект', exact: true }).click();
  await pause();
  await page.keyboard.press('Control+k');
  const search = page.getByRole('combobox', { name: 'Поиск команд и объектов' });
  await search.pressSequentially('QF4', { delay: 160 });
  await pause(1150);
  await search.press('ArrowDown');
  await pause(750);
  await search.press('Enter');
  await search.waitFor({ state: 'hidden' });
  await pause();
  const inspector = page.locator('.inspector-tabs');
  await inspector.getByRole('button', { name: 'Связи', exact: true }).click();
  await pause(900);
  await inspector.getByRole('button', { name: 'Свойства', exact: true }).click();
  await page.locator('#shell-toggle-right').click();
  await pause();
  await page.locator('#shell-toggle-left').click();
  await pause();
  await page.locator('#shell-toggle-right').click();
  await pause(950);
  await page.locator('#shell-toggle-left').click();
  await pause(1100);
  const duration = performance.now() - start;
  await cdp.send('Page.stopScreencast');
  assert(frames.length >= 20, `Only ${frames.length} video frames captured`);

  // Encode the actual Chromium frames and retain pauses and transition timing.
  const encoder = await context.newPage();
  const bytes = await encoder.evaluate(async ({ frames, viewport, duration }) => {
    const canvas = document.createElement('canvas');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    document.body.append(canvas);
    const ctx = canvas.getContext('2d');
    const images = await Promise.all(frames.map(async ({ data }) => {
      const image = new Image();
      image.src = 'data:image/jpeg;base64,' + data;
      await image.decode();
      return image;
    }));
    const stream = canvas.captureStream(30);
    const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8', videoBitsPerSecond: 4500000 });
    const chunks = [];
    recorder.ondataavailable = (event) => chunks.push(event.data);
    ctx.drawImage(images[0], 0, 0, canvas.width, canvas.height);
    const stopped = new Promise(resolve => { recorder.onstop = resolve; });
    recorder.start();
    const start = performance.now();
    let index = 0;
    await new Promise(resolve => {
      const paint = (now) => {
        const elapsed = now - start;
        while (index + 1 < frames.length && frames[index + 1].time <= elapsed) index++;
        ctx.drawImage(images[index], 0, 0, canvas.width, canvas.height);
        if (elapsed < duration) requestAnimationFrame(paint);
        else resolve();
      };
      requestAnimationFrame(paint);
    });
    recorder.stop();
    await stopped;
    stream.getTracks().forEach(track => track.stop());
    const blob = new Blob(chunks, { type: 'video/webm' });
    return await new Promise(resolve => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.split(',')[1]);
      reader.readAsDataURL(blob);
    });
  }, { frames, viewport, duration });
  const video = Buffer.from(bytes, 'base64');
  assert(video.length > 20000);
  writeFileSync(output, video);
  const header = readFileSync(output).subarray(0, 4).toString('hex');
  assert.equal(header, '1a45dfa3');
  console.log(`PASS ${output}: ${frames.length} actual browser frames, ${(duration / 1000).toFixed(1)} s, ${video.length} bytes`);
} finally {
  await browser.close();
}
