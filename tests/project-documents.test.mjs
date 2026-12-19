// Регрессии дефектов desktop smoke пакета I (ALPHA8-I / I-03).
//
// Пять дефектов, найденных ручным smoke-тестом, жили только в сценарии вне
// репозитория. Здесь закреплены их источник-уровневые признаки; поведение
// целиком проверяет `tests/smoke/alpha8-i-smoke.mjs` на собранном Portable.
// Поиск по исходникам, а не по DOM: React-редактор не запускается в node-тестах.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(resolve(root, rel), 'utf8').replace(/\r\n?/g, '\n');
const main = read('src/main.tsx');
const leftDock = read('src/shell/components/LeftDock.tsx');

test('1. несохранённое переименование не теряется при обновлении реестра', () => {
  assert.match(main, /function mergeDocuments\(/);
  assert.match(
    main,
    /const pending=stored\?\.dirty===true\|\|\(activeDocumentRef\.current===item\.documentId&&dirty\.current\)/,
  );
  assert.match(main, /stored&&pending&&stored\.name\?\{\.\.\.item,name:stored\.name\}:item/);
});

test('2. новый щит создаётся с параметрами панели', () => {
  assert.match(main, /function newBoardProject\(title:string\)\{\s*return \{\.\.\.blankProject\(title,'panel'\),panel:\{\.\.\.defaultPanel\}\};/);
});

test('3. карта документов восстанавливается после installProject', () => {
  const install = main.indexOf('installProject(next,opened.state.path,false,{');
  const restore = main.indexOf('documentsRef.current=map;');
  assert.ok(install > 0, 'installProject в applyV2 найден');
  assert.ok(restore > install, 'карта документов восстанавливается после installProject');
});

test('4. история Undo/Redo принадлежит документу', () => {
  assert.match(main, /function selectDocument\(documentId:string\)/);
  assert.match(main, /История принадлежит документу/);
  assert.match(main, /setPast\(stored\.past\);setFuture\(stored\.future\);setView\(stored\.view\);dirty\.current=stored\.dirty/);
});

test('5. здания раскрыты в дереве по умолчанию', () => {
  assert.match(
    leftDock,
    /expanded\[key\] \?\? \(\s*node\.kind === 'project' \|\| isBuilding/,
  );
});

test('I-02: единственный щит нельзя удалить в UI и в операции ядра', () => {
  assert.match(main, /Нельзя удалить последний щит/);
  assert.match(main, /remainingBoards/);
  assert.match(main, /const state=await nativeFiles!\.coreDeleteDocument\(documentId,`delete-\$\{uid\(\)\}`\)/);
  assert.match(leftDock, /const lastBoard = isBoard && boardTotal <= 1;/);
  assert.match(leftDock, /disabled=\{lastBoard\}/);
  assert.match(leftDock, /Нельзя удалить последний щит/);
});

test('I-04: commandId создаётся с энтропией, реестр Core видит ID до записи', () => {
  assert.doesNotMatch(main, /`(building|board|delete)-\$\{Date\.now\(\)\.toString\(36\)\}`/);
  assert.match(main, /`building-\$\{uid\(\)\}`/);
  assert.match(main, /`board-\$\{uid\(\)\}`/);
  assert.match(main, /`delete-\$\{uid\(\)\}`/);
});

test('I-05: ошибка переключения возвращает UI к прежнему документу', () => {
  assert.match(main, /function selectDocument\(documentId:string\)/);
  assert.match(main, /const previousId=activeDocumentRef\.current;/);
  assert.match(main, /activeDocumentRef\.current=previousId;setActiveDocumentId\(previousId\)/);
  assert.match(main, /Core не переключился/);
});
