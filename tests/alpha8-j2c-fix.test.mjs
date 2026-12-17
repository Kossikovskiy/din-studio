// ALPHA8-J2-C-FIX · регрессии двух недостатков комплексной приёмки.
//
// FIX-001: автономная HTML-сборка сохраняет полноценный DINPROJ v3 (ZIP),
//         а не JSON; маршрут сохранения в браузере — `browser-dinproj`.
// FIX-002: Portable передаёт `project.json.equipment` в TS, редактор применяет
//         overlay; две ревизии одной модели разрешаются по экземпляру, а не
//         по первой модели каталога.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { isZipBytes, saveRoute } from '../src/dinproj-v2.ts';
import { loadAppV3 } from './load-app-v3.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(resolve(root, rel), 'utf8').replace(/\r\n?/g, '\n');

const { editor, library, equip, overlay, app, container } = await loadAppV3();
const index = library.getLibraryIndex();
const record = index.records.find(item => item.mounting.width > 0 && item.contentRevision);
assert.ok(record, 'в библиотеке есть модель с ревизией');

test('FIX-001: браузерный маршрут сохраняет DINPROJ v3, JSON остаётся диагностикой', () => {
  assert.equal(saveRoute({ native: false, hasV2Session: false, format: null, saveAs: false }), 'browser-dinproj');
  assert.equal(saveRoute({ native: false, hasV2Session: true, format: 'v2', saveAs: true }), 'browser-dinproj');
  const main = read('src/main.tsx');
  assert.match(main, /function saveBrowserDinproj\(\)\{/);
  assert.match(main, /packUnifiedDinproj\(snapshot,\{/);
  assert.match(main, /downloadBinary\(name,bytes,'application\/zip'\)/);
  assert.match(main, /if\(route==='browser-dinproj'\)\{if\(saveAs\)downloadJson\(\);else saveBrowserDinproj\(\);return;\}/);
});

test('FIX-001: TS-сериализатор собирает ZIP с манифестом, реестром и документом', async () => {
  const panel = editor.parseProject(JSON.stringify({
    ...editor.blankProject('Регрессия FIX-001', 'free'),
    devices: [{ id: 'dev-fix-1', model: record.id, x: 40, y: 60, layerId: 'base', label: 'FIX', notes: '' }],
    wires: [],
  }));
  const packed = await app.packUnifiedDinproj(panel, {}, { parseProject: editor.parseProject });
  assert.equal(isZipBytes(packed.bytes), true, 'браузер сохраняет ZIP, а не JSON');
  assert.equal(packed.manifest.version, 3);
  assert.equal(packed.manifest.project.schemaVersion, 3);
  assert.equal(packed.manifest.projectRevision, 1);
  // Реестр фактически записан в контейнер и содержит привязку экземпляра.
  assert.equal(packed.equipment.instances[0].instanceId, 'dev-fix-1');
  assert.equal(packed.equipment.instances[0].modelId, record.id);
  assert.equal(packed.equipment.instances[0].modelRevision, record.contentRevision);
  assert.ok(packed.equipment.models.some(model => model.modelId === record.id));

  const opened = await container.unpackProjectV3(packed.bytes);
  const board = opened.documents.find(document => document.kind === 'board');
  assert.ok(board, 'в контейнере есть документ щита');
  assert.equal(board.content.project.devices[0].id, 'dev-fix-1');
  assert.equal(opened.project.equipment.instances[0].modelRevision, record.contentRevision);
  assert.equal(opened.manifest.projectRevision, 1);
});

test('FIX-002: Portable передаёт project.json.equipment в OpenedV2', () => {
  const rust = read('poc/desktop/src-tauri/src/core_session.rs');
  assert.match(rust, /pub equipment: Value,/);
  assert.match(rust, /project\.get\("equipment"\)\.cloned\(\)/);
  const ts = read('src/dinproj-v2.ts');
  assert.match(ts, /readonly equipment\?: ProjectEquipmentRegistry \| null;/);
  const main = read('src/main.tsx');
  assert.match(main, /if\(opened\.equipment\)adoptUnifiedProject\(opened\.equipment,opened\.projectId,opened\.state\.projectRevision\)/);
  assert.match(main, /const equipment=projectEquipmentForSave\(snapshot\)/);
  assert.match(main, /report=await nativeFiles!\.coreSave\(payload,equipment,commandId,saveAs,snapshot\.title\)/);
});

test('FIX-002: две ревизии одной модели разрешаются по экземпляру', () => {
  const built = equip.buildProjectEquipment({
    boards: [{ documentId: 'board-a', devices: [
      { id: 'dev-old', model: record.id },
      { id: 'dev-new', model: record.id },
    ] }],
    index,
  });
  const oldRevision = record.contentRevision;
  const newRevision = '2222222222222222';
  const registry = structuredClone(built);
  registry.instances[1].modelRevision = newRevision;
  const oldSnapshot = registry.models[0];
  registry.models.push({ ...structuredClone(oldSnapshot), revision: newRevision, width: oldSnapshot.width + 25 });

  overlay.setProjectEquipmentOverlay(registry, 'fix-two-revisions');
  assert.equal(overlay.projectEditorModel(record.id, 'dev-old').width, oldSnapshot.width);
  assert.equal(overlay.projectEditorModel(record.id, 'dev-new').width, oldSnapshot.width + 25);
  // Один и тот же modelId не сливает ревизии: адресация идёт моделью + ревизией.
  assert.equal(overlay.projectSnapshot(record.id, 'dev-old').revision, oldRevision);
  assert.equal(overlay.projectSnapshot(record.id, 'dev-new').revision, newRevision);
  overlay.clearProjectEquipmentOverlay();
});

test('FIX-001: несколько документов и ревизии переживают сохранение и открытие', async () => {
  const oldRevision = record.contentRevision;
  const newRevision = '3333333333333333';
  const boards = [
    { documentId: 'board-a', devices: [{ id: 'dev-a', model: record.id }] },
    { documentId: 'board-b', devices: [{ id: 'dev-b', model: record.id }] },
  ];
  const registry = equip.buildProjectEquipment({ boards, index });
  const base = registry.models.find(model => model.revision === oldRevision);
  assert.ok(base, 'снимок базовой ревизии построен');
  const edited = structuredClone(registry);
  edited.instances[1].modelRevision = newRevision;
  edited.models.push({ ...structuredClone(base), revision: newRevision, width: base.width + 30 });
  app.adoptUnifiedProject(edited, 'proj-multi', 4);

  const panelA = { ...editor.blankProject('Щит A', 'free'),
    devices: [{ id: 'dev-a', model: record.id, x: 0, y: 0, layerId: 'base', label: '', notes: '' }] };
  const panelB = { ...editor.blankProject('Щит B', 'free'),
    devices: [{ id: 'dev-b', model: record.id, x: 0, y: 0, layerId: 'base', label: '', notes: '' }] };
  const content = (documentId, panel) => ({
    schema: 'dinproj.board', schemaVersion: 1, documentId,
    projectId: 'proj-multi', project: panel, extensions: {},
  });
  const packed = await app.packUnifiedDinproj(panelA, {
    documents: [
      { documentId: 'board-a', kind: 'board', name: 'Щит A', buildingId: null, content: content('board-a', panelA) },
      { documentId: 'board-b', kind: 'board', name: 'Щит B', buildingId: null, content: content('board-b', panelB) },
    ],
  }, { parseProject: editor.parseProject });
  assert.equal(packed.manifest.projectRevision, 5);
  assert.deepEqual(packed.manifest.documents.map(document => document.id).sort(), ['board-a', 'board-b']);
  assert.deepEqual(packed.equipment.instances.map(binding => binding.documentId).sort(), ['board-a', 'board-b']);
  assert.equal(packed.equipment.instances.find(binding => binding.instanceId === 'dev-a').modelRevision, oldRevision);
  assert.equal(packed.equipment.instances.find(binding => binding.instanceId === 'dev-b').modelRevision, newRevision);

  const opened = await app.unpackUnifiedDinproj(packed.bytes, { parseProject: editor.parseProject });
  assert.deepEqual(opened.documents.map(document => document.documentId).sort(), ['board-a', 'board-b']);
  assert.deepEqual(opened.modules.map(module => module.documentId).sort(), ['board-a', 'board-b']);
  assert.equal(opened.equipment.instances.find(binding => binding.instanceId === 'dev-b').modelRevision, newRevision);
  app.resetUnifiedProject();
});

test('FIX-002: изменение и удаление модели в каталоге не подменяют данные проекта', () => {
  const boards = [{ documentId: 'board-catalog', devices: [{ id: 'dev-catalog', model: record.id }] }];
  const stored = equip.buildProjectEquipment({ boards, index });
  const snapshot = stored.models[0];
  assert.ok(snapshot, 'снимок модели сохранён в реестре проекта');

  // Каталог изменил contentRevision: привязка остаётся на сохранённой ревизии.
  const changed = equip.buildProjectEquipment({
    boards, previous: stored,
    index: { ...index, records: index.records.map(item => item.id === record.id
      ? { ...item, contentRevision: '9999999999999999' } : item) },
  });
  assert.equal(changed.instances[0].modelRevision, snapshot.revision);
  assert.equal(changed.models[0].width, snapshot.width);

  // Модель удалена из каталога: проект всё ещё рисуется своим снимком.
  const deleted = equip.buildProjectEquipment({
    boards, previous: stored,
    index: { ...index, records: index.records.filter(item => item.id !== record.id) },
  });
  overlay.setProjectEquipmentOverlay(deleted, 'fix-catalog-deleted');
  const model = overlay.projectEditorModel(record.id, 'dev-catalog');
  assert.ok(model, 'модель разрешается без каталога');
  assert.equal(model.width, snapshot.width);
  assert.equal(model.height, snapshot.height);
  assert.equal(model.contacts.length, snapshot.contacts.length);
  overlay.clearProjectEquipmentOverlay();
});

test('FIX-002: редактор разрешает deviceModel по ID экземпляра', () => {
  const model = read('src/model.ts');
  assert.match(model, /projectModelResolver: \(\(id: string, instanceId\?: string\) => Model \| null\)/);
  assert.match(model, /return \(projectModelResolver \? projectModelResolver\(id, instanceId\) : null\)/);
  assert.match(model, /const m=getModel\(d\.model,d\.id\)/);
});
