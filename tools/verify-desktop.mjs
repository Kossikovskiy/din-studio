// Проверка собранного десктопного приложения DIN Studio Alpha 5 в WebView2.
// Запускает EXE с remote-debugging-port и подключается по CDP, чтобы убедиться,
// что приложение реально загрузилось в WebView2 (CSP Tauri, WASM web-ifc, IPC).
//
// ТРЕБОВАНИЕ: EXE должен быть собран с временным флагом отладки в окне:
//   tauri.conf.json -> app.windows[0].additionalBrowserArgs = "--remote-debugging-port=9223"
// (в production-конфигурации флага нет; проверку делают на отладочной сборке).
// Запуск: node tools/verify-desktop.mjs <путь-к-exe>

import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';

const exe = process.argv[2];
if (!exe) {
  console.error('Укажите путь к EXE');
  process.exit(2);
}

const PORT = 9223;
const child = spawn(exe, [], {
  env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}` },
  stdio: 'ignore',
  detached: false,
});

const results = [];
function check(name, ok, extra = '') {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);
}

let browser;
try {
  // Ждём, пока WebView2 откроет отладочный порт.
  let cdp = null;
  for (let i = 0; i < 30; i += 1) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const targets = await r.json();
      const page = targets.find((t) => t.type === 'page');
      if (page) { cdp = page.webSocketDebuggerUrl; break; }
    } catch { /* ещё не готов */ }
    await new Promise((r) => setTimeout(r, 1000));
  }
  check('WebView2 отдал отладочную страницу', !!cdp);

  if (cdp) {
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
    const contexts = browser.contexts();
    const pages = contexts.flatMap((c) => c.pages());
    const page = pages.find((p) => !p.url().startsWith('devtools')) || pages[0];

    const consoleErrors = [];
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
    page.on('pageerror', (e) => consoleErrors.push(String(e)));

    await page.waitForTimeout(2000);
    check('приложение загрузилось в WebView2', await page.locator('.start-screen, .topbar').count() >= 1, page.url());

    const hasTauri = await page.evaluate(() => !!window.__TAURI__?.core?.invoke);
    check('IPC Tauri доступен (nativeFiles)', hasTauri);

    // Создаём проект и открываем IFC-пространство
    const start = await page.locator('.start-card', { hasText: 'Создать проект' }).count();
    if (start) await page.locator('.start-card', { hasText: 'Создать проект' }).click();
    await page.waitForTimeout(800);

    await page.locator('.navigation button', { hasText: 'IFC 3D' }).click();
    await page.waitForTimeout(800);
    check('IFC-пространство смонтировано', await page.locator('#ifc-app').count() === 1);

    const loaded = await page.evaluate(async () => {
      if (!window.__poc) return 'no api';
      await window.__poc.app.loadDefaultModel();
      await window.__poc.ready();
      const st = window.__poc.getState();
      return { ready: st.ready, elementCount: st.elementCount, schema: st.schema, lastError: st.lastError };
    });
    check('IFC-модель загружена в WebView2', loaded?.ready === true && loaded?.elementCount > 0, JSON.stringify(loaded));

    check('нет ошибок консоли в WebView2', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));
  }
} catch (e) {
  check('проверка завершилась без исключения', false, String(e));
} finally {
  if (browser) { try { await browser.close(); } catch { /* ignore */ } }
  try { child.kill(); } catch { /* ignore */ }
}

const failed = results.filter((r) => !r.ok);
console.log(`\nИтого: ${results.length - failed.length}/${results.length} пройдено`);
process.exit(failed.length ? 1 : 0);
