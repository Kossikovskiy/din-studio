// Alpha 8 · пакет H2: мост к Rust Project Core и синтетическая фикстура v2.
// Проверяется только чистая логика TS и формат образца: Rust-часть и запись
// файла проверяются в cargo test, а не в Node.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { test } from 'node:test';

import { readEntry, readZip, verifyDinprojV2 } from '../tools/dinproj-v2-verify.mjs';
import { coreErrorMessage, electricalOf, isOpenedV2, saveCommandId } from '../src/dinproj-v2.ts';

const modelSource = fs
  .readFileSync(new URL('../src/model.ts', import.meta.url), 'utf8')
  .replace(
    "import equipmentLibrary from './equipment-library.json';",
    'const equipmentLibrary = ' + fs.readFileSync(new URL('../src/equipment-library.json', import.meta.url), 'utf8') + ';',
  )
  .replace(
    "import terminalCatalogData from './terminal-catalog.json';",
    'const terminalCatalogData = ' + fs.readFileSync(new URL('../src/terminal-catalog.json', import.meta.url), 'utf8') + ';',
  );
const model = await import(
  'data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(modelSource, { mode: 'strip' })).toString('base64')
);

function fixtureBytes() {
  return fs.readFileSync(new URL('../docs/fixtures/dinproj-v2/editor-sample.dinproj', import.meta.url));
}

test('H2-01 синтетическая фикстура v2 проходит проверку контейнера', () => {
  const result = verifyDinprojV2(fixtureBytes());
  assert.equal(result.ok, true);
  assert.equal(result.projectRevision, 1);
  const board = result.documents.find((record) => record.kind === 'board');
  assert.ok(board, 'в фикстуре есть документ Щитовой');
  assert.equal(board.path, 'boards/board-1/document.json');
});

test('H2-02 проект из фикстуры открывается действующим parseProject', () => {
  const bytes = fixtureBytes();
  const zip = readZip(bytes);
  const bytesDocument = readEntry(zip, 'boards/board-1/document.json', 8_000_000);
  const document = JSON.parse(Buffer.from(bytesDocument).toString('utf8'));
  assert.equal(document.schema, 'dinproj.board');
  assert.equal(document.documentId, 'board-1');
  assert.equal(typeof document.extensions, 'object');
  const project = model.parseProject(JSON.stringify(document.project));
  assert.equal(project.title, 'Тестовый щит DINPROJ v2');
  assert.deepEqual(project.devices, []);
  assert.deepEqual(project.wires, []);
  assert.ok(project.layers.some((layer) => layer.id === 'base'));
});

test('H2-03 электрика извлекается из неизвестных данных документа', () => {
  assert.equal(electricalOf({ schema: 'dinproj.board', project: {} }), null);
  const electrical = { format: 'din-studio-electrical', version: 1, points: [], cables: [] };
  assert.deepEqual(electricalOf({ schema: 'dinproj.board', project: {}, extensions: { electrical } }), electrical);
});

test('H2-04 команда сохранения идемпотентна для неизменённого проекта', () => {
  const content = JSON.stringify({ title: 'Щит', devices: [] });
  const first = saveCommandId(3, 7, content);
  assert.equal(first, saveCommandId(3, 7, content));
  assert.notEqual(first, saveCommandId(3, 7, content + ' '));
  assert.notEqual(first, saveCommandId(3, 8, content));
  assert.notEqual(first, saveCommandId(4, 7, content));
  assert.match(first, /^save-3-7-[0-9a-z]+$/);
});

test('H2-05 ошибка транспорта читается как код и сообщение', () => {
  assert.equal(coreErrorMessage({ code: 'CONFLICT', message: 'Файл занят' }), 'CONFLICT: Файл занят');
  assert.equal(coreErrorMessage({ message: 'Только сообщение' }), 'Только сообщение');
  assert.equal(coreErrorMessage(new Error('Сбой')), 'Сбой');
  assert.equal(coreErrorMessage('строка'), 'строка');
});

test('H2-06 отказ открытия не считается открытой сессией', () => {
  assert.equal(isOpenedV2(null), false);
  assert.equal(isOpenedV2({ kind: 'notV2', code: 'NOT_V2', message: 'не v2' }), false);
  assert.equal(isOpenedV2({
    kind: 'opened',
    document: { schema: 'dinproj.board', project: {} },
    ifc: null,
    ifcName: null,
    documentId: 'board-1',
    projectId: 'proj-1',
    state: {
      format: 'dinproj-v2', path: 'a.dinproj', name: 'a.dinproj',
      projectId: 'proj-1', projectRevision: 1, documentId: 'board-1',
      documentRevision: 1, generation: 1, dirty: false, warnings: [],
    },
  }), true);
});
