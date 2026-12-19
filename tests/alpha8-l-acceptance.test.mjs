// ALPHA8-L · приёмочная матрица Alpha 8 (R10, R12).
//
// Чистые проверки без React/DOM: пустой проект без фиктивного здания,
// отказ записи, устаревшая команда/снимок, перенос настроек и перетаскивание
// границы. Нативная запись/откат и Portable проверяются отдельно:
// `cargo test` (core_session::tests::failed_write_*) и smoke Portable.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  commandId, createContractGuard, documentId, documentRevision, generation,
  projectId, projectRevision, snapshotIsCurrent,
} from '../src/adapter/guards.ts';
import { isSaveCurrent } from '../src/session.ts';
import { buildProjectTree } from '../src/shell/project-tree.ts';
import {
  DEFAULT_SHELL_LAYOUT, DOCK_LIMITS, PROFILE_SCHEMA_VERSION, PROFILE_STORAGE_KEY,
  normalizeLayout, parseProfile, resizeByDrag, serializeProfile,
} from '../src/shell/profile.ts';
import { loadAppV3 } from './load-app-v3.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(resolve(root, rel), 'utf8').replace(/\r\n?/g, '\n');

const { editor, app } = await loadAppV3();

test('L-01: пустой проект не получает фиктивное здание', async () => {
  const tree = buildProjectTree({
    projectTitle: 'Пустой проект',
    documents: [],
    activeDocumentId: null,
  });
  assert.equal(tree.length, 1);
  assert.equal(tree[0].kind, 'project');
  assert.equal(tree[0].children, undefined, 'в пустом дереве нет узлов зданий');
  const hasBuilding = (nodes) => nodes.some((node) =>
    node.kind === 'building' || hasBuilding(node.children ?? []));
  assert.equal(hasBuilding(tree), false);

  const panel = editor.parseProject(JSON.stringify(editor.blankProject('Пустой проект', 'free')));
  const packed = await app.packUnifiedDinproj(panel, {}, { parseProject: editor.parseProject });
  assert.equal(packed.manifest.version, 3);
  assert.equal(packed.manifest.documents.some((document) => document.kind === 'building'), false);
  const opened = await app.unpackUnifiedDinproj(packed.bytes, { parseProject: editor.parseProject });
  assert.equal(opened.documents.length, 1);
  assert.deepEqual(opened.documents.map((document) => document.kind), ['board']);
  assert.deepEqual(opened.modules.map((module) => [module.kind, module.buildingId]), [['board', null]]);
  assert.equal(opened.equipment.instances.length, 0);
  assert.equal(opened.equipment.models.length, 0);
});

test('L-02: отказ записи сохраняет работу и не сбрасывает dirty', () => {
  const main = read('src/main.tsx');
  // Ошибка core_save помечает сессию грязной и не доходит до сброса dirty.
  assert.match(main,
    /catch\(reason\)\{\s*setV2Session\(current=>current\?\{\.\.\.current,dirty:true\}:current\);\s*throw new Error\(coreErrorMessage\(reason\)\);/);
  // Успешная запись сбрасывает dirty только после проверки актуальности
  // снимка; при устаревшем снимке остаётся dirty (stillDirty).
  assert.match(main, /const stillDirty=report\.dirty\|\|!current;\s*dirty\.current=stillDirty;/);
  // Нативные тесты отказа записи (rollback, повтор и «Сохранить как») обязательны.
  const rust = read('poc/desktop/src-tauri/src/core_session.rs');
  for (const name of ['failed_write_rolls_back_and_allows_retry', 'failed_write_keeps_save_as_available']) {
    assert.match(rust, new RegExp(`fn ${name}\\(\\)`), `нет теста ${name}`);
  }
});

test('L-03: устаревшая команда и устаревший снимок не сбрасывают dirty', () => {
  const savedProject = { title: 'N' };
  const currentProject = { title: 'N+1' };
  let dirty = true;
  // Сохранение N не может пометить чистым N+1 — ни при правке, ни при
  // замене проекта с совпавшим номером ревизии.
  if (isSaveCurrent(savedProject, 5, currentProject, 6)) dirty = false;
  assert.equal(dirty, true);
  if (isSaveCurrent(savedProject, 5, savedProject, 6)) dirty = false;
  assert.equal(dirty, true);
  if (isSaveCurrent(savedProject, 5, savedProject, 5)) dirty = false;
  assert.equal(dirty, false, 'текущий снимок допустимо пометить чистым');

  const state = {
    projectId: projectId('project-l'),
    documentId: documentId('board-l'),
    kind: 'panel',
    generation: generation(2),
    projectRevision: projectRevision(4),
    documentRevision: documentRevision(7),
  };
  const stale = { ...state, documentRevision: documentRevision(6) };
  assert.equal(snapshotIsCurrent(stale, state), false);
  assert.equal(snapshotIsCurrent(state, state), true);

  // Устаревшая команда отклоняется по revision без вызова apply: dirty
  // текущего редактора остаётся прежним.
  const guard = createContractGuard({ projectId: projectId('project-l'), generation: generation(2) });
  assert.equal(guard.activate({
    documentId: documentId('board-l'),
    projectRevision: projectRevision(4),
    documentRevision: documentRevision(7),
    history: {
      canUndo: () => false, canRedo: () => false,
      undo: () => null, redo: () => null,
    },
  }).status, 'applied');
  let applyCalls = 0;
  let editorDirty = true;
  const staleCommand = guard.execute({
    commandId: commandId('cmd-l-stale'),
    name: 'device.add',
    args: { modelId: 'ekf-model-1' },
    document: {
      projectId: state.projectId, documentId: state.documentId,
      kind: 'panel', generation: state.generation,
    },
    expectedRevision: documentRevision(6),
  }, () => {
    applyCalls += 1;
    editorDirty = false;
    return { status: 'applied', value: null, documentRevision: documentRevision(8), historyRecorded: false };
  });
  assert.equal(staleCommand.status, 'conflict');
  assert.equal(staleCommand.error.code, 'stale-revision');
  assert.equal(staleCommand.currentRevision, 7);
  assert.equal(applyCalls, 0);
  assert.equal(editorDirty, true, 'отклонённая команда не меняет dirty редактора');
});

test('L-04: перенос профиля настроек между компьютерами', () => {
  assert.equal(PROFILE_STORAGE_KEY, 'din-shell.profile.v1');
  assert.equal(PROFILE_SCHEMA_VERSION, 1);
  const transferred = normalizeLayout({
    ...DEFAULT_SHELL_LAYOUT,
    leftDockWidth: 300,
    rightDockWidth: 340,
    compactNav: true,
    activeWorkspaceId: 'catalog',
  });
  const raw = serializeProfile(transferred);
  const parsed = JSON.parse(raw);
  assert.deepEqual(Object.keys(parsed).sort(), ['layout', 'profileSchemaVersion']);
  assert.equal(parsed.profileSchemaVersion, PROFILE_SCHEMA_VERSION);
  assert.equal(/[\\/]|AppData|Users/i.test(raw), false, 'профиль не содержит машинных путей');

  // На другом компьютере строка профиля читается тем же ключом и схемой.
  const restored = parseProfile(raw);
  assert.deepEqual(restored, transferred);
  assert.equal(restored.leftDockWidth, 300);
  assert.equal(restored.compactNav, true);
  assert.equal(restored.activeWorkspaceId, 'catalog');

  // Некорректные значения с чужой машины ограничиваются, а не ломают профиль.
  const clamped = parseProfile(JSON.stringify({
    profileSchemaVersion: PROFILE_SCHEMA_VERSION,
    layout: { ...DEFAULT_SHELL_LAYOUT, leftDockWidth: 9999, rightDockWidth: -1 },
  }));
  assert.equal(clamped.leftDockWidth, DOCK_LIMITS.left.max);
  assert.equal(clamped.rightDockWidth, DOCK_LIMITS.right.min);
  assert.equal(parseProfile(JSON.stringify({ profileSchemaVersion: 0, layout: DEFAULT_SHELL_LAYOUT })), null);
});

test('L-05: перетаскивание границы (R10)', () => {
  const { min, max } = DOCK_LIMITS.left;
  assert.equal(resizeByDrag({ startValue: 264, startPos: 100, pos: 132, min, max }), 296);
  assert.equal(resizeByDrag({ startValue: 264, startPos: 100, pos: 68, min, max }), 232);
  assert.equal(resizeByDrag({ startValue: 264, startPos: 100, pos: 132, reverse: true, min, max }), 232);
  assert.equal(resizeByDrag({ startValue: 264, startPos: 100, pos: 68, reverse: true, min, max }), 296);
  assert.equal(resizeByDrag({ startValue: 264, startPos: 100, pos: -9999, min, max }), min);
  assert.equal(resizeByDrag({ startValue: 264, startPos: 100, pos: 9999, min, max }), max);
  assert.equal(resizeByDrag({ startValue: 208, startPos: 0, pos: 7.6, min, max }), 216);
  assert.equal(resizeByDrag({ startValue: max, startPos: 0, pos: 10, min, max }), max);

  const handle = read('src/shell/components/ResizeHandle.tsx');
  assert.match(handle, /setPointerCapture\(event\.pointerId\)/);
  assert.match(handle, /onResize\(resizeByDrag\(\{/);
});
