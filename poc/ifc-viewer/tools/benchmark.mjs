// Замер производительности в системном Chrome: время загрузки/разбора и FPS рендера.
import { chromium } from 'playwright-core';
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath, pathToFileURL } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url)); const root = path.resolve(here, '..');
const dist = path.resolve(root, 'dist/index.html');
const outDir = path.resolve(root, 'results'); fs.mkdirSync(outDir, { recursive: true });
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(pathToFileURL(dist).href, { waitUntil: 'load' });
await page.waitForSelector('body[data-ready="1"]', { timeout: 40000 });

async function measureFps(ms) {
  return page.evaluate(async (ms) => {
    const v = window.__poc.app.viewer;
    const start = v._frames || 0; const t0 = performance.now();
    await new Promise((r) => setTimeout(r, ms));
    const frames = (v._frames || 0) - start; const dt = (performance.now() - t0) / 1000;
    return { fps: +(frames / dt).toFixed(1), frames, seconds: +dt.toFixed(2) };
  }, ms);
}

const base = await page.evaluate(() => window.__poc.getState());
const idle = await measureFps(1500);

// Сценарий: непрерывное вращение камеры (нагрузка на рендер)
const rotate = await page.evaluate(async () => {
  const v = window.__poc.app.viewer; const start = v._frames || 0; const t0 = performance.now();
  v.controls.autoRotate = false;
  const target = v.controls.target.clone();
  const radius = v.camera.position.distanceTo(target);
  await new Promise((resolve) => {
    const dur = 1500; const t = performance.now();
    function step() {
      const a = ((performance.now() - t) / dur) * Math.PI * 2;
      v.camera.position.set(target.x + Math.cos(a) * radius, target.y + radius * 0.4, target.z + Math.sin(a) * radius);
      v.controls.update();
      if (performance.now() - t < dur) requestAnimationFrame(step); else resolve();
    }
    requestAnimationFrame(step);
  });
  const frames = (v._frames || 0) - start; const dt = (performance.now() - t0) / 1000;
  return { fps: +(frames / dt).toFixed(1), frames };
});

const result = {
  model: base.modelName, schema: base.schema, elementCount: base.elementCount, triangles: base.triangleCount,
  timings: base.timings, idleFps: idle.fps, rotateFps: rotate.fps,
  headlessGPU: true, viewport: '1440x900',
  when: new Date().toISOString(),
};
fs.writeFileSync(path.join(outDir, 'perf.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
await browser.close();
