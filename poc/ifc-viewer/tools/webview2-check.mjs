#!/usr/bin/env node
// ФАКТИЧЕСКАЯ проверка автономной сборки в WebView2 (движок Edge/Chromium).
//
// Как это работает:
//  1) берётся изолированный Tauri 2-хост (вне репозитория), который загружает
//     тот же dist/index.html;
//  2) хост запускается с WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port;
//  3) Playwright подключается по CDP и выполняет те же проверки, что и E2E.
//
// Хост НЕ входит в репозиторий: он собирается во временном каталоге
// (см. README, раздел WebView2). Если хоста/порта нет — скрипт честно сообщает
// об этом и завершается без результатов.
//
// Запуск: node tools/webview2-check.mjs [--host <путь к exe>] [--port 9333]

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const args = process.argv.slice(2);
const argOf = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : def;
};
const port = Number(argOf('--port', 9333));
const hostExe = argOf('--host', path.join(os.tmpdir(), 'ifc-webview2-host', 'src-tauri', 'target', 'debug', 'ifc-webview2-host.exe'));

if (!fs.existsSync(hostExe)) {
  console.log('WebView2-хост не найден:', hostExe);
  console.log('Соберите изолированный хост (см. README) или укажите --host <exe>.');
  process.exit(2);
}

const { chromium } = await import('playwright-core');

const child = spawn(hostExe, [], {
  env: {
    ...process.env,
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
  },
  stdio: 'ignore',
  detached: false,
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForCdp(timeoutMs = 30000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (res.ok) return await res.json();
    } catch { /* ещё не поднялся */ }
    await sleep(300);
  }
  return null;
}

let browser;
try {
  const version = await waitForCdp();
  if (!version) throw new Error('CDP WebView2 не поднялся на порту ' + port);

  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  const contexts = browser.contexts();
  const context = contexts[0];
  let page = context.pages()[0];
  if (!page) page = await context.waitForEvent('page');

  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));

  // Ждём готовности приложения (модель загружена).
  await page.waitForFunction(() => document.body?.dataset?.ready === '1', { timeout: 60000 });

  const ua = await page.evaluate(() => navigator.userAgent);
  const state = await page.evaluate(() => window.__poc.getState());
  const webgl = await page.evaluate(() => {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2');
    return gl ? { ok: true, renderer: gl.getParameter(gl.RENDERER), vendor: gl.getParameter(gl.VENDOR) } : { ok: false };
  });

  // Функциональная проверка: размещение точки и трасса.
  const scenario = await page.evaluate(() => {
    window.__poc.clearElectrical();
    const walls = window.__poc.getElements('wall');
    const south = walls.find((w) => Math.abs(w.dims.x - 8000) < 5 && Math.abs(w.dims.y - 200) < 5 && w.center.y < 300);
    const a = window.__poc.placePoint({ type: 'panel', elementId: south.id, x: 500, y: 200, heightMm: 1600 });
    const b = window.__poc.placePoint({ type: 'socket', elementId: south.id, x: 2500, y: 200, heightMm: 300 });
    const cables = window.__poc.buildCables({ cableHeightMm: 2300, slackPercent: 10 });
    return {
      panelOk: a.ok, socketOk: b.ok,
      wallAccuracy: a.ok ? a.point.wall.accuracy : null,
      distToCorner: a.ok ? Math.round(a.point.wall.nearestCornerDistanceMm) : null,
      cables: cables.length,
      cableLengthMm: cables[0]?.lengthMm ?? 0,
    };
  });

  const memory = await page.evaluate(() => window.__poc.getMemory());
  const screenshotPath = path.join(root, 'results', 'screenshots', '07-webview2.png');
  fs.mkdirSync(path.dirname(screenshotPath), { recursive: true });
  await page.evaluate(() => { window.__poc.setProjection('persp'); window.__poc.app.viewer.fitView(); });
  await sleep(400);
  await page.screenshot({ path: screenshotPath });

  const result = {
    verifiedAt: new Date().toISOString(),
    engine: 'WebView2 (Edge/Chromium)',
    runtime: version.Browser || version['User-Agent'] || null,
    userAgent: ua,
    webgl2: webgl,
    schema: state.schema,
    units: state.units,
    elementCount: state.elementCount,
    elementCounts: state.elementCounts,
    storeyCount: state.storeyCount,
    triangles: state.triangleCount,
    scenario,
    memory,
    pageErrors,
    screenshot: 'results/screenshots/07-webview2.png',
    note: 'Проверка движка WebView2 и автономной сборки; не покрывает интеграцию Tauri (CSP, диалоги, права).',
  };
  const outFile = path.join(root, 'results', 'webview2.json');
  fs.writeFileSync(outFile, JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result, null, 2));
} finally {
  if (browser) await browser.close().catch(() => {});
  try { child.kill(); } catch { /* уже завершён */ }
}
