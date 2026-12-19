// Проверка единого контейнера DINPROJ v3: панельный проект + electrical +
// IFC-байты упаковываются в один архив и восстанавливаются без потерь.
// Прежние JSON v1–v4 и DINPROJ v1/v2 решением владельца не открываются
// (ADR-0010), поэтому здесь проверяется только контракт v3.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadAppV3 } from './load-app-v3.mjs';

const { app, editor } = await loadAppV3();
const parseProject = (text) => editor.parseProject(text);
const blank = (title) => parseProject(JSON.stringify(editor.blankProject(title, 'free')));
const ifcBytes = () => new Uint8Array([0x49, 0x53, 0x4f, 0x2d, 0x31, 0x30, 0x33, 0x30, 0x33, 0x2d, 0x32, 0x31, 0x3b]);
const electrical = () => ({ format: 'din-studio-electrical', version: 1, points: [{ id: 'SOCK-0001' }], cables: [] });

test('unified DINPROJ v3 round-trips panel + electrical + IFC bytes', async () => {
  const panel = blank('Интеграция');
  const points = electrical();
  const model = ifcBytes();

  const { bytes, manifest } = await app.packUnifiedDinproj(
    panel, { electrical: points, ifcBytes: model, ifcName: 'План дома.ifc' }, { parseProject });

  assert.equal(manifest.format, 'din-studio-dinproj');
  assert.equal(manifest.version, 3, 'контейнер целевой версии');
  assert.equal(manifest.manifestVersion, 2, 'манифест v2 объявляет project.json');

  const opened = await app.unpackUnifiedDinproj(bytes, { parseProject });
  assert.equal(opened.project.title, 'Интеграция');
  assert.deepEqual(opened.electrical, points);
  assert.deepEqual(Array.from(opened.ifcBytes), Array.from(model));
  assert.equal(opened.ifcName, 'План дома.ifc');
  assert.equal(opened.manifest.projectId, manifest.projectId);
});

test('unified DINPROJ without payload opens as panel-only', async () => {
  const panel = blank('Только щит');
  const { bytes } = await app.packUnifiedDinproj(panel, {}, { parseProject });
  const { project, electrical: restored, ifcBytes: restoredIfc, ifcName, equipment } =
    await app.unpackUnifiedDinproj(bytes, { parseProject });
  assert.equal(project.title, 'Только щит');
  assert.equal(restored, null);
  assert.equal(restoredIfc, null);
  assert.equal(ifcName, app.DEFAULT_IFC_NAME);
  assert.deepEqual(equipment.instances, []);
  assert.deepEqual(equipment.models, []);
  assert.deepEqual(equipment.graphics, []);
});

test('IFC name is normalized and a container without a name gets a safe default', async () => {
  const panel = blank('Имя IFC');
  const model = new Uint8Array([0x49, 0x53, 0x4f]);

  const named = await app.packUnifiedDinproj(panel, { ifcBytes: model, ifcName: 'C:\\models\\дом.ifc' }, { parseProject });
  assert.equal((await app.unpackUnifiedDinproj(named.bytes, { parseProject })).ifcName, 'дом.ifc');

  // Контейнер без имени вложения: открывается с безопасным значением по умолчанию.
  const unnamed = await app.packUnifiedDinproj(panel, { ifcBytes: model, ifcName: '   ' }, { parseProject });
  assert.equal((await app.unpackUnifiedDinproj(unnamed.bytes, { parseProject })).ifcName, app.DEFAULT_IFC_NAME);

  // Имя — только метаданные: разделители и управляющие символы не попадают в путь.
  assert.equal(app.normalizeIfcName('../secret.ifc'), 'secret.ifc');
  assert.equal(app.normalizeIfcName('C:\\models\\дом.ifc'), 'дом.ifc');
  assert.equal(app.normalizeIfcName('   '), app.DEFAULT_IFC_NAME);
  assert.equal(app.normalizeIfcName(null), app.DEFAULT_IFC_NAME);
});

test('v3 layout: project.json, relations.json, board document and IFC attachment', async () => {
  const panel = blank('Раскладка');
  const model = new Uint8Array([0x49, 0x53, 0x4f]);
  const { bytes, manifest } = await app.packUnifiedDinproj(
    panel, { electrical: electrical(), ifcBytes: model, ifcName: 'model.ifc' }, { parseProject });

  assert.equal(manifest.project.path, 'project.json');
  assert.equal(manifest.relations.path, 'relations.json');
  assert.equal(manifest.documents.length, 1);
  assert.equal(manifest.documents[0].kind, 'board');
  assert.equal(manifest.documents[0].path, 'documents/boards/board-main/document.json');
  assert.equal(manifest.attachments.length, 1);
  assert.equal(manifest.attachments[0].kind, 'ifc');
  assert.equal(manifest.attachments[0].originalName, 'model.ifc');

  // Electrical хранится в project.json и не дублируется отдельной записью архива.
  assert.ok(!manifest.attachments.some(entry => entry.path === 'electrical/electrical.json'));
  const opened = await app.unpackUnifiedDinproj(bytes, { parseProject });
  assert.deepEqual(opened.electrical, electrical());
  assert.equal(opened.manifest.project.sha256.length, 64);
});

test('projectRevision растёт при повторном сохранении и переживает открытие', async () => {
  app.resetUnifiedProject();
  const first = await app.packUnifiedDinproj(blank('Ревизия проекта'), {}, { parseProject });
  assert.equal(first.manifest.projectRevision, 1);

  const opened = await app.unpackUnifiedDinproj(first.bytes, { parseProject });
  assert.equal(opened.manifest.projectRevision, 1);
  // Сборка аварийной копии или отменённое сохранение не продвигают живую ревизию.
  const uncommitted = await app.packUnifiedDinproj(opened.project, {}, { parseProject });
  assert.equal(uncommitted.manifest.projectRevision, 1);
  app.adoptUnifiedProject(opened.equipment, opened.manifest.projectId, opened.manifest.projectRevision, opened);
  const second = await app.packUnifiedDinproj(opened.project, {}, { parseProject });
  assert.equal(second.manifest.projectRevision, 2, 'повторное сохранение повышает ревизию');
  assert.equal(second.manifest.projectId, first.manifest.projectId, 'ID проекта не меняется');

  // Открытие следующей копии продолжает ревизию, а не начинает с 1.
  const reopened = await app.unpackUnifiedDinproj(second.bytes, { parseProject });
  assert.equal(reopened.manifest.projectRevision, 2);
  app.adoptUnifiedProject(reopened.equipment, reopened.manifest.projectId, reopened.manifest.projectRevision, reopened);
  const third = await app.packUnifiedDinproj(reopened.project, {}, { parseProject });
  assert.equal(third.manifest.projectRevision, 3);

  // Отдельный проект не наследует чужую ревизию.
  app.resetUnifiedProject();
  const fresh = await app.packUnifiedDinproj(blank('Новый проект'), {}, { parseProject });
  assert.equal(fresh.manifest.projectRevision, 1);
  app.resetUnifiedProject();
});
