// Регрессия дефекта Portable: «Открыть проект» показывал только JSON-фильтр
// и не открывал DINPROJ v1/v2, а в меню, палитре и подсказках оставались
// дублирующие файловые команды. Проверяется единый маршрут открытия и
// сохранения без запуска нативного диалога.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { buildDefinitions } from '../src/shell/commands/definitions.ts';
import { isZipBytes, saveRoute } from '../src/dinproj-v2.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(resolve(root, rel), 'utf8').replace(/\r\n?/g, '\n');

test('формат открытия определяется по сигнатуре, а не по расширению', () => {
  assert.equal(isZipBytes(new Uint8Array([0x50, 0x4b, 0x03, 0x04])), true);
  assert.equal(isZipBytes(new Uint8Array([0x50, 0x4b, 0x05, 0x06])), true);
  assert.equal(isZipBytes(new TextEncoder().encode('{"devices":[],"wires":[]}')), false);
  assert.equal(isZipBytes(new Uint8Array([0x50, 0x4b])), false);

  const rust = read('poc/desktop/src-tauri/src/main.rs');
  assert.match(rust, /\.add_filter\("Проекты DIN Studio \(JSON, DINPROJ\)",&\["json","dinproj"\]\)/);
  assert.match(rust, /fn classify_open_bytes\(bytes:Vec<u8>\)->Res<OpenKind>/);
  assert.match(rust, /is_v2_container\(&bytes\)/);
  assert.match(rust, /OpenKind::Json\(text\)=>OpenedProject::Json/);
  assert.match(rust, /OpenKind::Dinproj\(bytes\)=>OpenedProject::Dinproj/);
  assert.match(rust, /OpenKind::V2=>OpenedProject::V2/);
  assert.match(rust, /#\[serde\(tag="format", rename_all="lowercase"\)\]/);
});

test('единая команда project_open заменила дублирующий открыватель DINPROJ', () => {
  const main = read('poc/desktop/src-tauri/src/main.rs');
  const build = read('poc/desktop/src-tauri/build.rs');
  const capability = read('poc/desktop/src-tauri/capabilities/main.json');
  const ts = read('src/nativeFiles.ts');
  for (const source of [main, build, capability, ts]) {
    assert.equal(source.includes('project_open_dinproj'), false);
    assert.equal(source.includes('open_dinproj'), false);
  }
  assert.match(ts, /open:\(recent\?:number\)=>invoke<OpenedProject\|null>\('project_open'/);
  assert.equal(ts.includes("openDinproj"), false);
});

test('сохранение сохраняет формат, а "Сохранить как" создаёт копию v2', () => {
  assert.equal(saveRoute({ native: false, hasV2Session: false, format: null, saveAs: false }), 'browser-dinproj');
  assert.equal(saveRoute({ native: false, hasV2Session: true, format: 'v2', saveAs: true }), 'browser-dinproj');
  assert.equal(saveRoute({ native: true, hasV2Session: false, format: null, saveAs: false }), 'copy-v2');
  assert.equal(saveRoute({ native: true, hasV2Session: false, format: null, saveAs: true }), 'copy-v2');
  assert.equal(saveRoute({ native: true, hasV2Session: false, format: 'json', saveAs: false }), 'json-in-place');
  assert.equal(saveRoute({ native: true, hasV2Session: false, format: 'dinproj', saveAs: false }), 'dinproj-in-place');
  assert.equal(saveRoute({ native: true, hasV2Session: false, format: 'json', saveAs: true }), 'copy-v2');
  assert.equal(saveRoute({ native: true, hasV2Session: false, format: 'dinproj', saveAs: true }), 'copy-v2');
  assert.equal(saveRoute({ native: true, hasV2Session: true, format: 'v2', saveAs: false }), 'v2-in-place');
  assert.equal(saveRoute({ native: true, hasV2Session: true, format: 'v2', saveAs: true }), 'v2-copy');

  const main = read('src/main.tsx');
  assert.match(main, /result=await nativeFiles!\.save\(JSON\.stringify\(snapshot,null,2\),filename\(snapshot\.title\),false\)/);
  assert.match(main, /result=await nativeFiles!\.saveDinproj\(bytesToBase64\(bytes\),filename\(snapshot\.title\),false\)/);
  assert.match(main, /report=await nativeFiles!\.coreSave\(payload,equipment,commandId,saveAs,snapshot\.title\)/);
  assert.match(main, /if\(route==='json-in-place'\)\{saveLegacy\('json'\);return;\}/);
  assert.match(main, /if\(route==='dinproj-in-place'\)\{saveLegacy\('dinproj'\);return;\}/);
});

test('core_save получает обязательный suggested, иначе v2 не сохраняется', () => {
  const ts = read('src/nativeFiles.ts');
  const rust = read('poc/desktop/src-tauri/src/main.rs');
  assert.match(ts, /coreSave:\(documents:readonly SaveDocumentPayload\[\],equipment:unknown\|null,commandId:string,saveAs:boolean,suggested:string\)/);
  assert.match(ts, /invoke<SaveV2Report\|null>\('core_save',\{documents,equipment,commandId,saveAs,suggested\}\)/);
  assert.match(rust, /save_as:bool,\s*suggested:String,/);
});

test('единое открытие маршрутизирует v2 через core_open, а JSON/v1 — через accept', () => {
  const main = read('src/main.tsx');
  assert.match(main, /const result=await nativeFiles!\.open\(recent\)/);
  assert.match(main, /if\(result\.format==='v2'\)/);
  assert.match(main, /const opened=await nativeFiles!\.coreOpen\(\)/);
  assert.match(main, /if\(result\.format==='json'\)/);
  assert.match(main, /unpackUnifiedDinproj\(bytes,\{parseProject\}\)/);
  assert.match(main, /await nativeFiles!\.accept\(\)/);
  // В оболочке Ctrl+O/Ctrl+S обрабатывает реестр команд, а не локальный
  // обработчик редактора — иначе действие выполнялось бы дважды.
  assert.match(main, /if\(!embedded&&\(event\.ctrlKey\|\|event\.metaKey\)\)/);
  assert.match(main, /if\(event\.code==='KeyO'\)\{event\.preventDefault\(\);chooseOpen\(\);return;\}/);
  assert.match(main, /if\(event\.code==='KeyS'\)\{event\.preventDefault\(\);saveCurrent\(event\.shiftKey\);return;\}/);
});

test('в реестре и меню нет дублирующих файловых команд', () => {
  const calls = [];
  const hit = (name) => () => { calls.push(name); return true; };
  const capabilities = {
    hasDocument: true, canUndo: true, canRedo: true, hasSelection: true,
    multipleSelection: true, hasClipboard: true, canGroup: true,
    canUngroup: true, canAddEquipment: true,
  };
  const definitions = buildDefinitions({
    actions: {
      file: { newProject: hit('new'), open: hit('open'), save: hit('save'), saveCopy: hit('saveCopy') },
      history: { undo: hit('undo'), redo: hit('redo') },
      editor: { run: hit('run') },
      equipment: { add: hit('add') },
      selection: { focus: hit('focus') },
      view: { zoomIn: hit('zi'), zoomOut: hit('zo'), reset: hit('zr'), fit: hit('fit') },
      panels: { toggleLeft: hit('l'), toggleRight: hit('r'), toggleFullscreen: hit('f'), toggleProblems: hit('p'), reset: hit('reset') },
      palette: { open: hit('palette') },
    },
    capabilities, equipment: [], objects: [],
  });
  const ids = definitions.map((command) => command.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const removed of ['file.openDinproj', 'file.saveDinproj', 'file.saveV2']) {
    assert.equal(ids.includes(removed), false);
  }
  const open = definitions.find((command) => command.id === 'file.open');
  assert.match(open.description, /JSON, DINPROJ v1 или DINPROJ v2/);
  assert.equal(open.shortcut, 'Ctrl+O');
  const save = definitions.find((command) => command.id === 'file.save');
  assert.equal(save.shortcut, 'Ctrl+S');
  const saveCopy = definitions.find((command) => command.id === 'file.saveCopy');
  assert.equal(saveCopy.title, 'Сохранить как');
  assert.equal(saveCopy.shortcut, 'Ctrl+Shift+S');
  assert.match(saveCopy.description, /DINPROJ v2/);

  const topbar = read('src/shell/components/TopBar.tsx');
  for (const removed of ['onOpenDinproj', 'onSaveDinproj', 'onSaveV2', 'Открыть DINPROJ', 'Сохранить DINPROJ']) {
    assert.equal(topbar.includes(removed), false);
  }
  const app = read('src/shell/App.tsx');
  for (const removed of ['openDinproj', 'saveDinproj', 'saveV2', 'file.openDinproj', 'file.saveDinproj', 'file.saveV2']) {
    assert.equal(app.includes(removed), false);
  }
  const main = read('src/main.tsx');
  for (const removed of ['chooseOpenDinproj', 'openDinprojFile', 'saveFile(', 'file-rare', 'Открыть DINPROJ', 'Сохранить DINPROJ', 'Сохранить копию в DINPROJ v2']) {
    assert.equal(main.includes(removed), false, `main.tsx всё ещё содержит ${removed}`);
  }
});
