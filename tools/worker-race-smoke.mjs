// worker-race-smoke.mjs
// Строгая проверка гонки асинхронной маршрутизации в автономной HTML-сборке DIN Studio.
//
// CLI:
//   node tools/worker-race-smoke.mjs --html=<abs: dist/index.html> --fixture=<abs: project.json>
//   node tools/worker-race-smoke.mjs <abs: dist/index.html> <abs: project.json>
//
// Пропуск не считается успехом: если отправку/доставку Worker или смену проекта
// подтвердить нельзя, тест падает. Фиксированных sleep и недокументированных
// window API (кроме создаваемого этим скриптом зонда) нет.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const argv = process.argv.slice(2);
const flagValue = (name) => argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const htmlArg = flagValue('html') ?? argv[0];
const fixtureArg = flagValue('fixture') ?? argv[1];

if (!htmlArg || !fixtureArg) {
  console.error('Usage: node tools/worker-race-smoke.mjs --html=<abs dist/index.html> --fixture=<abs project.json>');
  process.exit(1);
}

const htmlPath = path.resolve(htmlArg);
const fixturePath = path.resolve(fixtureArg);
assert.ok(fs.existsSync(htmlPath), `HTML-сборка не найдена: ${htmlPath}`);
assert.ok(fs.existsSync(fixturePath), `JSON-фикстура не найдена: ${fixturePath}`);

const fixtureText = fs.readFileSync(fixturePath, 'utf8').replace(/^\uFEFF/, '');
const fixture = JSON.parse(fixtureText);
assert.ok(fixture && Array.isArray(fixture.devices) && Array.isArray(fixture.wires), 'Фикстура должна содержать devices и wires');

// Берём реальную жилу и подключённый к ней аппарат: только так перемещение
// гарантированно меняет маршрут, который рисует SVG.
function chooseTarget(project) {
  const ids = new Set(project.devices.map((d) => d.id));
  for (const wire of project.wires) {
    if (!wire || !wire.id) continue;
    const deviceId = [wire.from?.device, wire.to?.device].find((id) => ids.has(id));
    if (deviceId) return { wireId: String(wire.id), deviceId: String(deviceId) };
  }
  throw new Error('В фикстуре нет жилы, подключённой к аппарату: нечего проверять на устаревший маршрут');
}
const target = chooseTarget(fixture);

const executablePath = process.env.CHROME_PATH || [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((candidate) => fs.existsSync(candidate));
assert.ok(executablePath, 'Не найден Chrome/Edge. Укажите путь в CHROME_PATH.');

const browser = await chromium.launch({ executablePath, headless: true });
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
page.setDefaultTimeout(30000);
const problems = [];
page.on('pageerror', (error) => problems.push('pageerror: ' + error.message));
page.on('dialog', dialog => dialog.accept());

const summary = { html: htmlPath, fixture: fixturePath, target, status: 'fail', checks: {} };

const snapshot = () => page.evaluate(() => {
  const s = window.__workerRaceSmoke;
  if (!s) return null;
  return {
    sends: s.sends.map((x) => ({ requestId: x.requestId, signature: x.signature, at: x.at })),
    deliveries: s.deliveries.map((d) => ({ requestId: d.requestId, type: d.type, replay: d.replay, at: d.at })),
    held: s.held.map((h) => h.requestId),
    released: [...s.released],
  };
});

// Группируем отправки JSON проекта по requestId: по ним затем строго
// сопоставляем отправку и доставку и доказываем, что проект действительно менялся.
const groupById = (sends) => {
  const map = new Map();
  for (const s of sends || []) {
    if (!s.requestId) continue;
    if (!map.has(s.requestId)) map.set(s.requestId, []);
    map.get(s.requestId).push(s);
  }
  return map;
};

const assertSendDelivered = (snap, requestId, label) => {
  assert.ok(requestId, `${label}: пустой requestId`);
  const sends = groupById(snap.sends).get(requestId) || [];
  assert.ok(sends.length > 0, `${label}: отправка JSON проекта в Worker (requestId=${requestId}) не подтверждена`);
  assert.ok(snap.deliveries.some((d) => d.requestId === requestId && d.type === 'results' && !d.replay),
    `${label}: доставка результатов Worker (requestId=${requestId}) не подтверждена`);
  return sends[0].signature;
};

// Ждём отправку, у которой не только новый requestId, но и другой JSON проекта.
const waitChangedSend = async (knownIds, excludedSignature) => {
  const matches = ({ ids, excluded }) => (window.__workerRaceSmoke?.sends || []).some((s) =>
    s.requestId && !ids.includes(s.requestId) && s.signature !== excluded);
  await page.waitForFunction(matches, { ids: knownIds, excluded: excludedSignature }, { timeout: 30000 });
  const snap = await snapshot();
  return snap.sends.find((s) => s.requestId && !knownIds.includes(s.requestId) && s.signature !== excludedSignature);
};
const waitDelivery = (requestId) => page.waitForFunction((id) => (window.__workerRaceSmoke?.deliveries || [])
  .some((d) => d.requestId === id && d.type === 'results' && !d.replay), requestId, { timeout: 30000 });
const waitReplay = (requestId) => page.waitForFunction((id) => (window.__workerRaceSmoke?.deliveries || [])
  .some((d) => d.requestId === id && d.type === 'results' && d.replay), requestId, { timeout: 30000 });

// Сообщение Worker и перерисовка SVG — разные события: ждём именно DOM,
// а не фиксированную задержку.
const waitPath = (wireId, expected, mode) => page.waitForFunction(({ id, value, op }) => {
  const element = [...document.querySelectorAll('[data-wire]')].find((e) => e.getAttribute('data-wire') === id);
  const d = element?.getAttribute('d') || '';
  return op === 'eq' ? d === value : d !== value;
}, { id: wireId, value: expected, op: mode }, { timeout: 30000 });

try {
  // Должно выполняться ДО goto: иначе приложение создаст Worker раньше перехвата.
  await page.addInitScript(() => {
    const OriginalWorker = window.Worker;
    const state = {
      supported: typeof OriginalWorker === 'function',
      holdsEnabled: false,
      replay: false,
      sends: [],       // {requestId, signature, at} — отправки JSON проекта
      deliveries: [],  // {requestId, type, replay, at} — входящие сообщения
      held: [],        // задержанные MessageEvent типа results
      released: [],    // requestId, выпущенные повторной доставкой
    };
    window.__workerRaceSmoke = state;

    // Компактная подпись проекта для доказательства смены состояния между
    // отправками с разными requestId (без сравнения аллоцированных объектов).
    const signature = (project) => {
      if (!project || typeof project !== 'object') return '';
      return JSON.stringify({
        title: project.title,
        devices: (Array.isArray(project.devices) ? project.devices : []).map((d) => [d.id, d.x, d.y]),
        wires: (Array.isArray(project.wires) ? project.wires : []).map((w) => [
          w.id, w.from?.device, w.to?.device, w.waypoints, w.sourceRoute?.length,
        ]),
      });
    };

    // Повторная доставка не должна задерживаться снова: флаг replay снимает
    // перехват и помечает событие как выпущенное, а не как новое.
    state.releaseHeld = () => {
      const items = state.held.splice(0);
      state.replay = true;
      try {
        for (const item of items) {
          item.worker.dispatchEvent(new MessageEvent('message', { data: item.event.data }));
          state.released.push(item.requestId);
        }
      } finally {
        state.replay = false;
      }
      return items.map((item) => item.requestId);
    };

    if (!state.supported) return;
    window.Worker = class extends OriginalWorker {
      constructor(...args) {
        super(...args);
        const worker = this;
        const nativePostMessage = worker.postMessage.bind(worker);
        worker.postMessage = (data, ...rest) => {
          state.sends.push({ requestId: data?.requestId, signature: signature(data?.project), at: performance.now() });
          return nativePostMessage(data, ...rest);
        };
        // Наш слушатель регистрируется в конструкторе раньше слушателя
        // приложения, поэтому stopImmediatePropagation реально задерживает
        // доставку именно до приложения, а не только для зонда.
        worker.addEventListener('message', (event) => {
          const data = event.data;
          if (!data || typeof data !== 'object') return;
          state.deliveries.push({ requestId: data.requestId, type: data.type, replay: state.replay, at: performance.now() });
          if (state.holdsEnabled && !state.replay && data.type === 'results') {
            event.stopImmediatePropagation();
            state.held.push({ requestId: data.requestId, worker, event });
          }
        });
      }
    };
  });

  await page.goto(pathToFileURL(htmlPath).href, { waitUntil: 'domcontentloaded' });

  const probe = await page.evaluate(() => {
    const s = window.__workerRaceSmoke;
    return s ? { supported: s.supported } : null;
  });
  assert.ok(probe && probe.supported, 'window.Worker недоступен до загрузки приложения: проверка гонки невозможна');

  const fileInput = page.getByLabel('Файл проекта', { exact: true });
  await fileInput.waitFor({ state: 'attached' });
  await fileInput.setInputFiles({
    name: path.basename(fixturePath),
    mimeType: 'application/json',
    buffer: Buffer.from(fixtureText),
  });
  await page.locator('#project-title').waitFor({ state: 'visible' });
  await page.locator('[data-device]').first().waitFor({ state: 'attached' });

  const readPath = (wireId) => page.$$eval('[data-wire]', (elements, id) => {
    const element = elements.find((e) => e.getAttribute('data-wire') === id);
    return element ? element.getAttribute('d') : null;
  }, wireId);

  // Ждём маршрут: должна существовать пара отправка JSON проекта -> results.
  await page.waitForFunction(() => {
    const s = window.__workerRaceSmoke;
    return !!s && s.sends.some((x) => x.requestId)
      && s.deliveries.some((d) => d.type === 'results' && s.sends.some((x) => x.requestId === d.requestId));
  }, null, { timeout: 30000 });

  const afterLoad = await snapshot();
  assert.ok(afterLoad.sends.some((x) => x.requestId), 'После открытия фикстуры не подтверждена отправка JSON проекта в Worker');
  assert.ok(afterLoad.deliveries.some((d) => d.type === 'results'), 'После открытия фикстуры не подтверждена доставка результатов Worker');
  const loadSignatures = new Set(afterLoad.sends.map((s) => s.signature));
  assert.ok([...groupById(afterLoad.sends).keys()].some((id) =>
    afterLoad.deliveries.some((d) => d.type === 'results' && d.requestId === id)),
  'Нет подтверждённой пары отправка/доставка результатов Worker для загруженного проекта');

  const oldPath = await readPath(target.wireId);
  assert.ok(oldPath && oldPath.length > 1, `В SVG отсутствует точный путь жилы ${target.wireId}`);

  // Не держим ответы, ещё не доставленные от загрузки: иначе можно принять
  // устаревший ответ загрузки за ответ на перемещение.
  await page.waitForFunction(() => {
    const s = window.__workerRaceSmoke;
    return !!s && s.sends.every((x) => s.deliveries.some((d) => d.requestId === x.requestId));
  }, null, { timeout: 30000 });

  await page.evaluate(() => { window.__workerRaceSmoke.holdsEnabled = true; });

  const drag = await page.$$eval('[data-device]', (elements, deviceId) => {
    const element = elements.find((e) => e.getAttribute('data-device') === deviceId);
    if (!element) return null;
    const box = element.getBBox();
    const matrix = element.getScreenCTM();
    const point = (dx, dy) => {
      const p = new DOMPoint(box.x + box.width / 2 + dx, box.y + box.height / 2 + dy).matrixTransform(matrix);
      return { x: p.x, y: p.y };
    };
    return { from: point(0, 0), to: point(140, 100) };
  }, target.deviceId);
  assert.ok(drag, `Аппарат ${target.deviceId} отсутствует в SVG`);

  // Реальное перемещение мышью; Alt глушит смарт-направляющие, как в main/Board.
  await page.keyboard.down('Alt');
  await page.mouse.move(drag.from.x, drag.from.y);
  await page.mouse.down();
  await page.mouse.move(drag.to.x, drag.to.y, { steps: 12 });
  await page.mouse.up();
  await page.keyboard.up('Alt');

  await page.waitForFunction(() => (window.__workerRaceSmoke?.held.length ?? 0) > 0, null, { timeout: 30000 });
  const during = await snapshot();
  const staleId = during.held[0];
  assert.ok(staleId, 'Ответ results не был задержан после перемещения аппарата');
  const staleSend = groupById(during.sends).get(staleId)?.[0];
  assert.ok(staleSend, `Задержанный ответ ${staleId} не имеет соответствующей отправки JSON проекта`);
  assert.ok(![...groupById(afterLoad.sends).keys()].includes(staleId), 'Задержан ответ загрузки, а не ответ на перемещение');
  assert.ok(!loadSignatures.has(staleSend.signature),
    'JSON проекта при перемещении не изменился: строгий сценарий смены проекта не выполнен');

  await waitPath(target.wireId, oldPath, 'ne');
  const heldPath = await readPath(target.wireId);
  await page.locator('[data-route-preview] line').first().waitFor({ state: 'visible' });
  assert.match(await page.locator('.print-layout').textContent(), /Маршруты рассчитываются/, 'Печать ожидания должна сообщать о расчёте');
  assert.equal(await page.locator('.print-layout svg').count(), 0, 'Печать ожидания показывает неполную схему');
  assert.ok(heldPath !== oldPath,
    `Во время ожидания ответа Worker SVG по-прежнему использует старый точный путь жилы ${target.wireId}`);

  // Дальше новые ответы должны доходить нормально; задержанный остаётся в зонде.
  await page.evaluate(() => { window.__workerRaceSmoke.holdsEnabled = false; });

  const undo = page.locator('button[aria-label="Отменить"]').first();
  await undo.waitFor({ state: 'visible' });
  assert.ok(await undo.isEnabled(), 'Кнопка «Отменить» недоступна после перемещения');
  await undo.click();
  const releasedIds = await page.evaluate(() => window.__workerRaceSmoke.releaseHeld());
  assert.ok(releasedIds.includes(staleId), 'Задержанный устаревший ответ не был выпущен');
  await waitReplay(staleId);
  const undoSend = await waitChangedSend([...new Set(during.sends.map((s) => s.requestId))], staleSend.signature);
  const undoId = undoSend.requestId;
  await waitDelivery(undoId);
  const undoSnap = await snapshot();
  const undoSignature = assertSendDelivered(undoSnap, undoId, 'Undo');
  assert.notEqual(undoSignature, staleSend.signature, 'Undo не изменил JSON проекта относительно задержанного ответа');
  await waitPath(target.wireId, oldPath, 'eq');
  const undoPath = await readPath(target.wireId);
  assert.equal(undoPath, oldPath, 'После Undo SVG не вернул исходный точный путь');

  const afterStale = await snapshot();
  assert.ok(afterStale.deliveries.some((d) => d.requestId === staleId && d.replay),
    'Устаревший ответ не был доставлен приложению после release');
  await waitPath(target.wireId, undoPath, 'eq');
  const pathAfterStale = await readPath(target.wireId);
  assert.equal(pathAfterStale, undoPath, 'Устаревший ответ Worker перезаписал актуальный маршрут в SVG');

  const redo = page.locator('button[aria-label="Повторить"]').first();
  await redo.waitFor({ state: 'visible' });
  assert.ok(await redo.isEnabled(), 'Кнопка «Повторить» недоступна после Undo');
  await redo.click();
  const redoSend = await waitChangedSend([...new Set(afterStale.sends.map((s) => s.requestId))], undoSignature);
  const redoId = redoSend.requestId;
  await waitDelivery(redoId);
  const redoSnap = await snapshot();
  const redoSignature = assertSendDelivered(redoSnap, redoId, 'Redo');
  assert.notEqual(redoSignature, undoSignature, 'Redo не изменил JSON проекта относительно Undo');
  await waitPath(target.wireId, undoPath, 'ne');
  const redoPath = await readPath(target.wireId);
  assert.notEqual(redoPath, undoPath, 'После Redo SVG не обновил маршрут');

  summary.requestIds = { load: [...groupById(afterLoad.sends).keys()][0], stale: staleId, undo: undoId, redo: redoId };
  summary.sends = redoSnap.sends;
  summary.deliveries = redoSnap.deliveries;
  summary.checks = {
    workerSendAndDelivery: true,
    projectChanged: true,
    staleResponseHeld: true,
    noOldExactPathWhileWaiting: heldPath !== oldPath,
    undoRestoredExactPath: undoPath === oldPath,
    staleResponseDeliveredAndIgnored: pathAfterStale === undoPath,
    redoApplied: redoPath !== undoPath,
  };
  await page.evaluate(() => { window.__workerRaceSmoke.holdsEnabled = true; });
  const currentTitle = page.locator('#project-title');
  await currentTitle.fill('Проект с задержанным ответом');
  await currentTitle.press('Tab');
  await page.waitForFunction(() => (window.__workerRaceSmoke?.held.length ?? 0) > 0);
  const beforeSwitch = await snapshot();
  const delayedId = beforeSwitch.held[0];
  const delayedSignature = groupById(beforeSwitch.sends).get(delayedId)?.[0]?.signature;
  assert.ok(delayedSignature, 'Нет запроса, задержанного перед сменой проекта');

  const replacement = structuredClone(fixture);
  replacement.title = 'Другой проект для проверки Worker';
  replacement.wires = replacement.wires.map(wire => ({ ...wire, id: 'replacement-' + wire.id }));
  await fileInput.setInputFiles({
    name: 'replacement.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(replacement)),
  });
  await page.waitForFunction(title => document.querySelector('#project-title')?.value === title, replacement.title);
  assert.equal(await readPath(target.wireId), null, 'Трасса предыдущего проекта видна сразу после открытия другого');
  await page.evaluate(() => {
    window.__workerRaceSmoke.holdsEnabled = false;
    window.__workerRaceSmoke.releaseHeld();
  });
  const nextSend = await waitChangedSend(beforeSwitch.sends.map(item => item.requestId), delayedSignature);
  await waitDelivery(nextSend.requestId);
  const replacementWireId = 'replacement-' + target.wireId;
  await waitPath(replacementWireId, '', 'ne');
  assert.equal(await readPath(target.wireId), null, 'Запоздалый ответ вернул трассу предыдущего проекта');
  summary.checks.projectSwitchIgnoredStale = true;
  if (problems.length) throw new Error('Ошибки страницы: ' + problems.join(' | '));
  summary.status = 'pass';
} catch (error) {
  summary.error = String(error?.message ?? error);
  process.exitCode = 1;
  console.error(summary.error);
} finally {
  console.log(JSON.stringify(summary));
  await browser.close();
}
