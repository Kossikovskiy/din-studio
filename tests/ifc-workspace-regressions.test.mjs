import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

// Регрессии REV-IFC-0001: контейнер инструментов, изоляция CSS и жизненный
// цикл асинхронной загрузки IFC. Исходники app.mjs содержат Vite-специфичный
// импорт wasm, поэтому здесь проверяется контракт исходников, а поведение —
// браузерными проверками в tools/smoke-browser.mjs.

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// Нормализуем переводы строк: на Windows с core.autocrlf=true исходники
// попадают в рабочее дерево с CRLF, а контракты ниже ищут точные `\n`.
const read = (rel) => readFileSync(resolve(root, rel), 'utf8').replace(/\r\n?/g, '\n');
const workspace = read('src/IfcWorkspace.tsx');
const app = read('src/ifc/app.mjs');
const css = read('src/ifc/styles.css');

test('REV-IFC-0001-01: статическая разметка содержит контейнер #tools для всех 8 инструментов', () => {
  const markup = workspace.slice(workspace.indexOf('const IFC_HTML'), workspace.indexOf("const IfcWorkspace"));
  assert.match(markup, /<div id="tools"[^>]*role="toolbar"[^>]*><\/div>/);

  const build = app.slice(app.indexOf('_buildTools() {'), app.indexOf('setTool(tool) {'));
  const tools = [...build.matchAll(/\['([a-z]+)', '[^']+', '([A-Z1-5])'\]/g)].map((m) => ({ key: m[1], hint: m[2] }));
  assert.deepEqual(tools.map((t) => t.key), [
    'select', 'socket', 'switch', 'light', 'junction', 'panel', 'cable', 'measure',
  ]);
  assert.deepEqual(tools.map((t) => t.hint), ['V', '1', '2', '3', '4', '5', 'C', 'M']);
  assert.match(build, /const wrap = \$\('tools'\)/);
  assert.match(build, /wrap\.appendChild\(b\)/);

  // Горячие клавиши остаются включёнными в обработчике клавиатуры.
  const keys = app.slice(app.indexOf('this._onKeyDown = (e) =>'), app.indexOf('window.addEventListener(\'keydown\''));
  for (const [key, tool] of [
    ['v', 'select'], ['1', 'socket'], ['2', 'switch'], ['3', 'light'],
    ['4', 'junction'], ['5', 'panel'], ['c', 'cable'], ['m', 'measure'],
  ]) {
    assert.match(keys, new RegExp(`(?:'${key}'|${key}): '${tool}'`));
  }
  assert.match(workspace, /<tr><th>1…5, C, M, V<\/th>/);
});

test('REV-IFC-0001-02: все селекторы IFC-стилей изолированы внутри #ifc-app', () => {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  let pending = '';
  let selectorCount = 0;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('@')) { pending = ''; continue; }
    const brace = line.indexOf('{');
    if (!pending && brace === -1) continue;
    pending += (pending ? ' ' : '') + (brace === -1 ? line : line.slice(0, brace));
    if (brace === -1) continue;
    for (const selector of pending.split(',').map((s) => s.trim()).filter(Boolean)) {
      selectorCount += 1;
      assert.match(selector, /^#ifc-app(?:[\s.#[:]|$)/, `глобальный селектор: ${selector}`);
    }
    pending = '';
  }
  assert.ok(selectorCount > 80, `ожидались изолированные селекторы, найдено ${selectorCount}`);
  assert.match(css, /#ifc-app \.tool-panel\.hidden, #ifc-app \.hidden \{ display: none !important; \}/);
});

test('REV-IFC-0001-03: результат загрузки не применяется после размонтирования', () => {
  const effect = workspace.slice(workspace.indexOf('useEffect(() =>'), workspace.indexOf('return <div id="ifc-app"'));
  const awaitIndex = effect.indexOf('await app.loadModelBytes(bytes, name)');
  const guardIndex = effect.indexOf('if (cancelled || appRef.current !== app || !isCurrentGeneration(generation)) return;');
  const electricalIndex = effect.indexOf('app.loadElectrical(electrical)');
  assert.ok(awaitIndex >= 0 && guardIndex > awaitIndex && electricalIndex > guardIndex);
  const cleanup = effect.slice(effect.indexOf('return () => {'));
  assert.ok(cleanup.indexOf('appRef.current = null') < cleanup.indexOf('app.dispose()'));

  const load = app.slice(app.indexOf('async loadModelBytes('), app.indexOf('async loadDefaultModel()'));
  const parsedIndex = load.indexOf('model = await loadIfcModel(');
  const cancelledIndex = load.indexOf('if (this._disposed) {\n      disposeModel(model);');
  const appliedIndex = load.indexOf('this.model = model;');
  assert.ok(parsedIndex >= 0 && cancelledIndex > parsedIndex && appliedIndex > cancelledIndex);
  assert.match(load, /if \(this\._disposed\) return false;/);
  assert.match(app.slice(app.indexOf('setStatus(msg, isError')), /if \(this\._disposed\) return;/);
});

test('REV-IFC-0001-04: dispose() освобождает RAF, таймеры панелей и debounce resize', () => {
  const dispose = app.slice(app.indexOf('dispose() {', app.indexOf('showDinproj()')), app.indexOf('setStatus(msg, isError'));
  assert.match(dispose, /if \(this\._disposed\) return;/);
  assert.match(dispose, /cancelAnimationFrame\(this\._hoverRaf\)/);
  assert.match(dispose, /this\._hoverRaf = 0/);
  assert.match(dispose, /this\._hoverEvent = null/);
  assert.match(dispose, /for \(const id of this\._timers \|\| \[\]\)/);
  assert.match(dispose, /this\._timers\?\.clear\(\)/);
  assert.match(dispose, /this\._resizeDebounce = 0/);
  assert.match(dispose, /clearInterval\(this\._statusTimer\)/);
  assert.match(app, /this\._hoverRaf = requestAnimationFrame\(\(\) => \{[\s\S]*?if \(e && !this\._disposed\)/);
  assert.match(app, /this\._resizeDebounce = schedule\(this, applyAutoLayout, 120\)/);
  assert.match(app, /schedule\(this, \(\) => this\.viewer\.resize\(\), 180\)/);
});
