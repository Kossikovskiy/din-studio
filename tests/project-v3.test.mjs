// ALPHA8-J2-B · интеграционные тесты целевого формата DINPROJ v3.
//
// Проверяется фактическое содержимое после открытия, а не только отсутствие
// исключений: привязки экземпляров, ревизии моделей, снимки, графика,
// контакты, провода, overrides и состояния разрешения относительно библиотеки.
// Исходники загружаются через type stripping, как в остальных тестах проекта.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';

const root = new URL('../src/', import.meta.url);
const read = name => fs.readFileSync(new URL(name, root), 'utf8');
const equipment = read('equipment-library.json');
const terminals = read('terminal-catalog.json');
const asData = source => 'data:text/javascript;base64,'
  + Buffer.from(stripTypeScriptTypes(source, { mode: 'strip' })).toString('base64');

const canonicalUrl = asData(read('shared/canonical.ts'));
const shaUrl = asData(read('shared/sha256.ts'));
const libraryTypesUrl = asData(read('library/types.ts'));
const projectTypesUrl = asData(read('project/types.ts'));
const pocUrl = asData(fs.readFileSync(
  new URL('../poc/dinproj-format/src/dinproj.ts', import.meta.url), 'utf8'));

const modelUrl = asData(read('model.ts')
  .replace("import equipmentLibrary from './equipment-library.json';", `const equipmentLibrary = ${equipment};`)
  .replace("import terminalCatalogData from './terminal-catalog.json';", `const terminalCatalogData = ${terminals};`));
const libraryUrl = asData(read('library/unified-library.ts')
  .replace("import equipmentLibrary from '../equipment-library.json';", `const equipmentLibrary = ${equipment};`)
  .replace("import * as editor from '../model';", `import * as editor from '${modelUrl}';`)
  .replace("from '../shared/canonical'", `from '${canonicalUrl}'`)
  .replaceAll("from './types'", `from '${libraryTypesUrl}'`));

const equipmentUrl = asData(read('project/equipment.ts')
  .replace("from '../shared/canonical'", `from '${canonicalUrl}'`)
  .replace("from './types'", `from '${projectTypesUrl}'`));
const documentUrl = asData(read('project/document.ts')
  .replace("from './equipment'", `from '${equipmentUrl}'`)
  .replace("from './types'", `from '${projectTypesUrl}'`));
const containerUrl = asData(read('project/container.ts')
  .replace("from '../../poc/dinproj-format/src/dinproj.ts'", `from '${pocUrl}'`)
  .replace("from '../shared/sha256'", `from '${shaUrl}'`)
  .replace("from './document'", `from '${documentUrl}'`)
  .replace("from './types'", `from '${projectTypesUrl}'`));

const sha = await import(shaUrl);
const lib = await import(libraryUrl);
const projectDoc = await import(documentUrl);
const equip = await import(equipmentUrl);
const container = await import(containerUrl);

const index = lib.getLibraryIndex();
const record808 = lib.getLibraryRecord('visio-1-808', index);
const recordTerminal = index.records.find(item => item.id.startsWith('dkc-d-'));

const PROJECT_ID = 'project-j2b';

function panel(overrides = {}) {
  return {
    format: 'panel-workbench', version: 4, title: 'Щит 1',
    devices: [{ id: 'dev-1', model: 'visio-1-808', x: 20, y: 100, label: 'QF1', notes: 'проект' }],
    wires: [], customFigures: [], ...overrides,
  };
}

function board(id, devices, wires = [], title = 'Щит ' + id) {
  return {
    documentId: id, kind: 'board', content: {
      schema: 'dinproj.board', schemaVersion: 1, documentId: id, projectId: PROJECT_ID,
      project: { format: 'panel-workbench', version: 4, title, devices, wires, customFigures: [] },
      extensions: {},
    },
  };
}

function building(id, title = 'Здание ' + id, buildingId = null) {
  return {
    documentId: id, kind: 'building', content: {
      schema: 'dinproj.building', schemaVersion: 1, documentId: id, projectId: PROJECT_ID,
      title, storeys: [],
    },
    name: title, buildingId,
  };
}

function modulesOf(documents) {
  return documents.map(document => ({
    documentId: document.documentId,
    kind: document.kind,
    name: document.kind === 'building' ? document.content.title : document.content.project.title,
    buildingId: document.buildingId ?? null,
  }));
}

function projectFile(documents, boards, extra = {}) {
  const registry = equip.buildProjectEquipment({ boards, index, previous: extra.previous ?? null });
  return projectDoc.createProjectFile({
    projectId: PROJECT_ID,
    name: 'Проект J2-B',
    modules: modulesOf(documents),
    library: { format: index.format, version: index.version, revision: index.revision },
    equipment: registry,
    ...extra.options,
  });
}

function boardsOf(documents) {
  return documents.filter(document => document.kind === 'board')
    .map(document => ({
      documentId: document.documentId,
      devices: document.content.project.devices ?? [],
    }));
}

async function roundTrip(documents, options = {}) {
  const file = options.project ?? projectFile(documents, boardsOf(documents), options);
  const packed = await container.packProjectV3({
    project: file,
    documents,
    createdAt: '2026-12-17T00:00:00.000Z',
    ...(options.ifcBytes ? { ifcBytes: options.ifcBytes, ifcName: 'model.ifc' } : {}),
  });
  const opened = await container.unpackProjectV3(packed.bytes);
  return { file, packed, opened };
}

/** Перечитать архив с изменённым relations.json и обновлённым его дайджестом. */
async function repackRelations(packed, mutate) {
  const poc = await import(pocUrl);
  const archive = poc.DinprojArchive.open(packed.bytes);
  const files = new Map();
  for (const name of archive.names) files.set(name, await archive.read(name, 200 * 1024 * 1024));
  const relations = JSON.parse(new TextDecoder().decode(files.get('relations.json')));
  mutate(relations);
  const relationsBytes = new TextEncoder().encode(JSON.stringify(relations, null, 2));
  files.set('relations.json', relationsBytes);
  const manifest = JSON.parse(new TextDecoder().decode(files.get('manifest.json')));
  manifest.relations.size = relationsBytes.length;
  manifest.relations.sha256 = sha.sha256Hex(relationsBytes);
  files.set('manifest.json', new TextEncoder().encode(JSON.stringify(manifest, null, 2)));
  return poc.packArchiveFiles([...files].map(([name, data]) => ({ name, data })),
    { createdAt: '2026-12-17T00:00:00.000Z' });
}

/** Перечитать архив с изменённым manifest: проверяются его поля, не записи. */
async function repackManifest(packed, mutate) {
  const poc = await import(pocUrl);
  const archive = poc.DinprojArchive.open(packed.bytes);
  const files = [];
  for (const name of archive.names) {
    const data = await archive.read(name, 200 * 1024 * 1024);
    if (name !== 'manifest.json') { files.push({ name, data }); continue; }
    const manifest = JSON.parse(new TextDecoder().decode(data));
    mutate(manifest);
    files.unshift({ name, data: new TextEncoder().encode(JSON.stringify(manifest, null, 2)) });
  }
  return poc.packArchiveFiles(files, { createdAt: '2026-12-17T00:00:00.000Z' });
}

const equipmentSnapshot = revision => ({
  modelId: 'visio-1-808', revision, libraryVersion: 3, status: 'active', name: 'Модель',
  code: 'CODE', category: 'Автоматы', manufacturer: 'Производитель', series: 'Серия',
  type: 'Тип', width: 17.5, height: 90, prefix: 'QF', graphic: false, din: true, contacts: [],
});
const equipmentBinding = revision => ({
  instanceId: 'dev-1', documentId: 'board-1', modelId: 'visio-1-808',
  modelRevision: revision, libraryVersion: 3,
});
const equipmentRegistry = (models, instances) => ({
  schema: 'din-studio-project-equipment', schemaVersion: 3,
  models, graphics: [], instances,
});

function indexWith(mutate) {
  // Записи библиотеки заморожены глубоко; копия должна быть независимой,
  // иначе тест пытается править общий объект.
  const records = index.records.map(record => structuredClone(record));
  mutate(records);
  return { ...index, records, revision: index.revision };
}

test('создание пустого проекта: v3 без фиктивных моделей', async () => {
  const documents = [board('board-1', [])];
  const { packed, opened } = await roundTrip(documents);
  assert.equal(packed.manifest.version, 3);
  assert.equal(packed.manifest.manifestVersion, 2);
  assert.equal(packed.manifest.project.schemaVersion, 3);
  assert.equal(opened.project.schemaVersion, 3);
  assert.equal(opened.project.equipment.instances.length, 0);
  assert.equal(opened.project.equipment.models.length, 0);
  assert.equal(opened.project.equipment.graphics.length, 0);
  assert.equal(opened.documents.length, 1);
});

test('добавление оборудования: привязка, ревизия и снимок совпадают', async () => {
  const documents = [board('board-1', [{ id: 'dev-1', model: 'visio-1-808', x: 20, y: 100, label: 'QF1' }])];
  const { opened } = await roundTrip(documents);
  const binding = opened.project.equipment.instances[0];
  assert.equal(binding.instanceId, 'dev-1');
  assert.equal(binding.documentId, 'board-1');
  assert.equal(binding.modelId, 'visio-1-808');
  assert.equal(binding.modelRevision, record808.contentRevision);
  const snapshot = opened.project.equipment.models[0];
  assert.equal(snapshot.revision, record808.contentRevision);
  assert.equal(snapshot.width, record808.mounting.width);
  assert.equal(snapshot.contacts.length, record808.contacts.length);
  assert.equal(opened.documents[0].content.project.devices[0].label, 'QF1');
});

test('сохранение и повторное открытие не меняют ревизию неизменённого проекта', async () => {
  const documents = [board('board-1', [{ id: 'dev-1', model: 'visio-1-808' }])];
  const first = await roundTrip(documents);
  const second = await container.packProjectV3({
    project: first.opened.project, documents: first.opened.documents,
    createdAt: '2026-12-17T00:00:00.000Z',
  });
  const reopened = await container.unpackProjectV3(second.bytes);
  assert.deepEqual(reopened.project.equipment, first.opened.project.equipment);
  assert.deepEqual(reopened.documents, first.opened.documents);
});

test('повторное сохранение детерминировано: те же байты при том же времени', async () => {
  const documents = [board('board-1', [{ id: 'dev-1', model: 'visio-1-808' }])];
  const file = projectFile(documents, boardsOf(documents));
  const a = await container.packProjectV3({ project: file, documents, createdAt: '2026-12-17T00:00:00.000Z' });
  const b = await container.packProjectV3({ project: file, documents, createdAt: '2026-12-17T00:00:00.000Z' });
  assert.deepEqual(new Uint8Array(a.bytes), new Uint8Array(b.bytes));
});

test('100 одинаковых автоматов: одна модель и одна графика', async () => {
  const devices = Array.from({ length: 100 }, (_, number) => ({
    id: 'dev-' + number, model: 'visio-1-808', x: number, y: 0,
  }));
  const documents = [board('board-1', devices)];
  const { opened } = await roundTrip(documents);
  assert.equal(opened.project.equipment.instances.length, 100);
  assert.equal(opened.project.equipment.models.length, 1);
  assert.equal(opened.project.equipment.graphics.length, 1);
  const image = record808.mounting.artwork.image;
  assert.equal(opened.project.equipment.graphics[0].data, image);
  assert.equal(equip.artworkImage(opened.project.equipment.models[0].artwork,
    opened.project.equipment.graphics), image);
});

test('несколько щитов и зданий: принадлежность выводится из modules', async () => {
  const boardOne = board('board-1', [{ id: 'dev-1', model: 'visio-1-808' }]);
  const documents = [
    building('building-1', 'Здание A'),
    { ...boardOne, buildingId: 'building-1' },
    board('board-2', [{ id: 'dev-2', model: 'visio-1-808' }]),
  ];
  const { opened } = await roundTrip(documents);
  assert.equal(opened.project.modules.length, 3);
  assert.equal(opened.project.modules.find(m => m.documentId === 'board-1').buildingId, 'building-1');
  const relations = opened.relations.relations;
  assert.equal(relations.length, 1);
  assert.equal(relations[0].id, 'building-board:building-1:board-1');
  assert.equal(opened.project.equipment.instances.length, 2);
});

test('разные щиты хранят собственные параметры размещения', async () => {
  const documents = [
    board('board-a', [{ id: 'dev-1', model: 'visio-1-808', x: 20, y: 100, label: 'QF1' }]),
    board('board-b', [{ id: 'dev-1', model: 'visio-1-808', x: 60, y: 220, label: 'QF2' }]),
  ];
  const { opened } = await roundTrip(documents);
  assert.equal(opened.project.equipment.instances.length, 2);
  const first = opened.documents[0].content.project.devices[0];
  const second = opened.documents[1].content.project.devices[0];
  assert.equal(first.label, 'QF1');
  assert.equal(second.label, 'QF2');
  assert.equal(first.x, 20);
  assert.equal(second.x, 60);
});

test('провода и контакты не теряются при открытии', async () => {
  const wires = [{ id: 'w-1', from: { device: 'dev-1', contact: 'top:0' },
    to: { device: 'dev-2', contact: 'top:1' } }];
  const devices = [{ id: 'dev-1', model: 'visio-1-808' }, { id: 'dev-2', model: 'visio-1-808' }];
  const { opened } = await roundTrip([board('board-1', devices, wires)]);
  assert.deepEqual(opened.documents[0].content.project.wires, wires);
  assert.equal(opened.project.equipment.models[0].contacts.length, record808.contacts.length);
});

test('изменение записи библиотеки: экземпляр остаётся на сохранённой ревизии', async () => {
  const documents = [board('board-1', [{ id: 'dev-1', model: 'visio-1-808' }])];
  const { opened } = await roundTrip(documents);
  const changed = indexWith(records => {
    const record = records.find(item => item.id === 'visio-1-808');
    record.contentRevision = 'ffffffffffffffff';
  });
  const states = equip.resolveProjectEquipment(opened.project.equipment, changed);
  assert.equal(states[0].state, 'changed');
  assert.equal(states[0].pinned, true);
  assert.match(states[0].warnings[0], /изменилась/);
  // Характеристики берутся из снимка проекта, а не из изменившейся записи.
  assert.equal(opened.project.equipment.models[0].width, record808.mounting.width);
});

test('отсутствующая модель: снимок проекта используется без подмены', async () => {
  const documents = [board('board-1', [{ id: 'dev-1', model: 'visio-1-808' }])];
  const { opened } = await roundTrip(documents);
  const without = indexWith(records => records.splice(records.findIndex(item => item.id === 'visio-1-808'), 1));
  const states = equip.resolveProjectEquipment(opened.project.equipment, without);
  assert.equal(states[0].state, 'missing');
  assert.equal(states[0].pinned, true);
  assert.equal(opened.project.equipment.models[0].name, record808.name);
});

test('архивная запись и замена разрешаются явно, без автоматической замены', async () => {
  const documents = [board('board-1', [{ id: 'visio-1-808', model: 'visio-1-808' }])];
  const { opened } = await roundTrip(documents);
  const archived = indexWith(records => {
    const record = records.find(item => item.id === 'visio-1-808');
    record.status = 'legacy';
  });
  assert.equal(equip.resolveProjectEquipment(opened.project.equipment, archived)[0].state, 'archived');
  const replaced = indexWith(records => {
    records.splice(records.findIndex(item => item.id === 'visio-1-808'), 1);
    records[0].legacyIds = [...records[0].legacyIds, 'visio-1-808'];
  });
  const state = equip.resolveProjectEquipment(opened.project.equipment, replaced)[0];
  assert.equal(state.state, 'replaced');
  assert.ok(state.replacementModelId);
  assert.match(state.warnings[0], /автоматическая замена запрещена/);
});

test('пользовательская фигура проекта распознаётся как custom', async () => {
  const documents = [board('board-1', [{ id: 'dev-1', model: 'visio-1-808' }])];
  const { opened } = await roundTrip(documents);
  const custom = indexWith(records => {
    records.find(item => item.id === 'visio-1-808').status = 'custom';
  });
  assert.equal(equip.resolveProjectEquipment(opened.project.equipment, custom)[0].state, 'custom');
});

test('неоднозначный артикул: две записи с одним кодом не выбираются молча', async () => {
  const documents = [board('board-1', [{ id: 'dev-1', model: 'visio-1-808' }])];
  const { opened } = await roundTrip(documents);
  const ambiguous = indexWith(records => {
    const original = records.find(item => item.id === 'visio-1-808');
    records.splice(records.findIndex(item => item.id === 'visio-1-808'), 1);
    records.push({ ...original, id: 'copy-a', legacyIds: [] });
    records.push({ ...original, id: 'copy-b', legacyIds: [] });
  });
  const state = equip.resolveProjectEquipment(opened.project.equipment, ambiguous)[0];
  assert.equal(state.state, 'ambiguous');
  assert.match(state.warnings[0], /несколькими записями/);
});

test('проект работает без установленного каталога', async () => {
  const documents = [board('board-1', [{ id: 'dev-1', model: 'visio-1-808' }])];
  const { opened } = await roundTrip(documents);
  const empty = { ...index, records: [] };
  const states = equip.resolveProjectEquipment(opened.project.equipment, empty);
  assert.equal(states[0].state, 'missing');
  assert.equal(states[0].pinned, true);
  // Отрисовка возможна по снимку: графика и контакты в проекте есть.
  const snapshot = opened.project.equipment.models[0];
  assert.ok(snapshot.artwork);
  assert.ok(equip.artworkImage(snapshot.artwork, opened.project.equipment.graphics).startsWith('data:image/svg+xml'));
});

test('A/B/A: два проекта используют одну библиотеку независимо', async () => {
  const a = await roundTrip([board('board-1', [{ id: 'dev-a', model: 'visio-1-808' }])]);
  const b = await roundTrip([board('board-1', [{ id: 'dev-b', model: 'visio-1-808' }])]);
  const a2 = await roundTrip([board('board-1', [{ id: 'dev-a2', model: 'visio-1-808' }])]);
  assert.equal(a.opened.project.equipment.instances[0].instanceId, 'dev-a');
  assert.equal(b.opened.project.equipment.instances[0].instanceId, 'dev-b');
  assert.equal(a2.opened.project.equipment.instances[0].instanceId, 'dev-a2');
  assert.equal(a.opened.project.equipment.models[0].revision, b.opened.project.equipment.models[0].revision);
});

test('копирование и удаление: висячие привязки не допускаются', async () => {
  const documents = [board('board-1', [{ id: 'dev-1', model: 'visio-1-808' }])];
  const file = projectFile(documents, boardsOf(documents));
  const brokenDocument = { ...documents[0] };
  brokenDocument.content = { ...documents[0].content, project: { ...documents[0].content.project, devices: [] } };
  await assert.rejects(
    () => container.packProjectV3({ project: { ...file,
      equipment: { ...file.equipment, instances: [{ ...file.equipment.instances[0], instanceId: 'ghost' }] } },
      documents: [brokenDocument] }),
    error => error.code === 'DANGLING_INSTANCE_REF' || error.code === 'MISSING_INSTANCE_BINDING',
  );
});

test('дубли ID устройства отклоняются', async () => {
  const documents = [board('board-1', [
    { id: 'dev-1', model: 'visio-1-808' }, { id: 'dev-1', model: 'visio-1-808' },
  ])];
  // Реестр не собирается из документа с повтором ID.
  assert.throws(
    () => projectFile(documents, boardsOf(documents)),
    error => error.code === 'DUPLICATE_INSTANCE_ID',
  );
  // Даже собранный вручную проект отвергается на проверке содержимого.
  const empty = projectFile([board('board-1', [])], []);
  await assert.rejects(
    () => container.packProjectV3({ project: empty, documents }),
    error => error.code === 'DUPLICATE_INSTANCE_ID' || error.code === 'DUPLICATE_DEVICE_ID',
  );
});

test('Undo/Redo: откат содержимого и реестра снова открывается', async () => {
  const before = [board('board-1', [{ id: 'dev-1', model: 'visio-1-808' }])];
  const after = [board('board-1', [
    { id: 'dev-1', model: 'visio-1-808' },
    { id: 'dev-2', model: 'visio-1-808' },
  ])];
  const undone = await roundTrip(after);
  const redoFile = projectFile(before, boardsOf(before));
  const redone = await container.packProjectV3({
    project: redoFile, documents: before, createdAt: '2026-12-17T00:00:00.000Z',
  });
  assert.equal(undone.opened.project.equipment.instances.length, 2);
  const reopened = await container.unpackProjectV3(redone.bytes);
  assert.equal(reopened.project.equipment.instances.length, 1);
  assert.equal(reopened.project.equipment.instances[0].instanceId, 'dev-1');
});

test('повреждённые данные и не-ZIP отклоняются с понятным кодом', async () => {
  const documents = [board('board-1', [{ id: 'dev-1', model: 'visio-1-808' }])];
  const { packed } = await roundTrip(documents);
  await assert.rejects(
    () => container.unpackProjectV3(new TextEncoder().encode('{"format":"panel-workbench"}')),
    error => error.code === 'ARCHIVE_INVALID',
  );
  const corrupted = new Uint8Array(packed.bytes);
  corrupted[corrupted.length - 30] ^= 0xff;
  await assert.rejects(() => container.unpackProjectV3(corrupted), error => Boolean(error.code));
});

test('неизвестная версия манифеста отклоняется', () => {
  assert.throws(
    () => container.parseManifestV3({
      schema: 'dinproj.manifest', format: 'din-studio-dinproj', version: 4,
      manifestVersion: 2,
    }),
    error => error.code === 'VERSION_UNSUPPORTED',
  );
  assert.throws(
    () => container.parseManifestV3({
      schema: 'dinproj.manifest', format: 'din-studio-dinproj', version: 3,
      manifestVersion: 1,
    }),
    error => error.code === 'VERSION_UNSUPPORTED',
  );
});

test('неизвестная запись архива не игнорируется молча', async () => {
  const documents = [board('board-1', [{ id: 'dev-1', model: 'visio-1-808' }])];
  const file = projectFile(documents, boardsOf(documents));
  const { bytes } = await container.packProjectV3({
    project: file, documents, createdAt: '2026-12-17T00:00:00.000Z',
  });
  // Собираем архив с лишней записью через тот же ZIP-уровень.
  const poc = await import(pocUrl);
  const archive = poc.DinprojArchive.open(bytes);
  const files = [];
  for (const name of archive.names) {
    const data = await archive.read(name, 200 * 1024 * 1024);
    files.push({ name, data });
  }
  files.push({ name: 'assets/extra.bin', data: new Uint8Array([1, 2, 3]) });
  const withExtra = await poc.packArchiveFiles(files, { createdAt: '2026-12-17T00:00:00.000Z' });
  await assert.rejects(
    () => container.unpackProjectV3(withExtra),
    error => error.code === 'UNEXPECTED_ENTRY',
  );
});

test('IFE-вложение сохраняется и отмечается в manifest', async () => {
  const documents = [board('board-1', [])];
  const ifcBytes = new TextEncoder().encode('ISO-10303-21;');
  const { opened } = await roundTrip(documents, { ifcBytes });
  assert.equal(opened.ifcName, 'model.ifc');
  assert.deepEqual(new Uint8Array(opened.ifcBytes), ifcBytes);
  assert.equal(opened.manifest.attachments.length, 1);
  assert.equal(opened.manifest.attachments[0].kind, 'ifc');
});

test('реестр моделей не зависит от обновления библиотеки (pinned snapshot)', async () => {
  const documents = [board('board-1', [{ id: 'dev-1', model: 'visio-1-808' }])];
  const { opened } = await roundTrip(documents);
  const next = indexWith(records => {
    const record = records.find(item => item.id === 'visio-1-808');
    record.mounting.width = record.mounting.width + 10;
    record.contentRevision = '1111111111111111';
  });
  const resolution = equip.resolveProjectEquipment(opened.project.equipment, next)[0];
  assert.equal(resolution.state, 'changed');
  assert.equal(opened.project.equipment.models[0].width, record808.mounting.width);
  // Повторная сборка реестра из открытого проекта не переезжает на новую ревизию.
  const rebuilt = equip.buildProjectEquipment({
    boards: boardsOf(opened.documents), index: next, previous: opened.project.equipment,
  });
  assert.equal(rebuilt.instances[0].modelRevision, record808.contentRevision);
  assert.equal(rebuilt.models[0].width, record808.mounting.width);
});

test('артикул терминальной записи сохраняется в снимке', async () => {
  const documents = [board('board-1', [{ id: 'dev-1', model: recordTerminal.id }])];
  const { opened } = await roundTrip(documents);
  assert.equal(opened.project.equipment.models[0].code, recordTerminal.code);
  assert.equal(opened.project.equipment.instances[0].modelRevision, recordTerminal.contentRevision);
});

test('project.json не содержит копии размещения', async () => {
  const devices = [{ id: 'dev-1', model: 'visio-1-808', x: 20, y: 100, label: 'QF1' }];
  const { opened } = await roundTrip([board('board-1', devices)]);
  const serialized = JSON.stringify(opened.project);
  assert.equal(serialized.includes('"devices"'), false, 'размещение не дублируется в реестре');
  assert.equal(serialized.includes('"QF1"'), false, 'подпись не дублируется в реестре');
  assert.equal(opened.documents[0].content.project.devices[0].x, 20);
});

test('манифест объявляет все записи и их SHA-256', async () => {
  const documents = [board('board-1', [{ id: 'dev-1', model: 'visio-1-808' }])];
  const { packed, opened } = await roundTrip(documents);
  const archive = await import(pocUrl);
  const view = archive.DinprojArchive.open(packed.bytes);
  assert.deepEqual([...view.names].sort(), ['manifest.json', 'project.json',
    'relations.json', 'documents/boards/board-1/document.json'].sort());
  assert.equal(opened.manifest.documents[0].path, 'documents/boards/board-1/document.json');
  assert.match(opened.manifest.project.sha256, /^[0-9a-f]{64}$/);
  assert.match(opened.manifest.documents[0].sha256, /^[0-9a-f]{64}$/);
});

test('снимок модели фиксирует границы, контакты и монтаж', async () => {
  const model = index.records.find(item => item.contacts.length > 0);
  const documents = [board('board-1', [{ id: 'dev-1', model: model.id }])];
  const { opened } = await roundTrip(documents);
  const snapshot = opened.project.equipment.models[0];
  assert.equal(snapshot.width, model.mounting.width);
  assert.equal(snapshot.height, model.mounting.height);
  assert.equal(snapshot.din, model.mounting.din);
  assert.equal(snapshot.contacts.length, model.contacts.length);
  assert.equal(snapshot.contacts[0].side, model.contacts[0].side);
});

test('relations.json: повтор связи отклоняется', async () => {
  const documents = [
    building('building-1', 'Здание A'),
    { ...board('board-1', []), buildingId: 'building-1' },
    { ...board('board-2', []), buildingId: 'building-1' },
  ];
  const { packed } = await roundTrip(documents);
  const broken = await repackRelations(packed, relations => {
    // Ожидаются две разные связи; вместо второй повторена первая.
    relations.relations = [relations.relations[0], relations.relations[0]];
  });
  await assert.rejects(() => container.unpackProjectV3(broken),
    error => error.code === 'RELATIONS_INVALID');
});

test('relations.json: подмена from/to отклоняется', async () => {
  const documents = [
    building('building-1', 'Здание A'),
    { ...board('board-1', []), buildingId: 'building-1' },
  ];
  const { packed } = await roundTrip(documents);
  const broken = await repackRelations(packed, relations => {
    const [relation] = relations.relations;
    [relation.from, relation.to] = [relation.to, relation.from];
  });
  await assert.rejects(() => container.unpackProjectV3(broken),
    error => error.code === 'RELATIONS_INVALID');
});

test('relations.json: пропущенная связь отклоняется', async () => {
  const documents = [
    building('building-1', 'Здание A'),
    { ...board('board-1', []), buildingId: 'building-1' },
  ];
  const { packed } = await roundTrip(documents);
  const broken = await repackRelations(packed, relations => { relations.relations = []; });
  await assert.rejects(() => container.unpackProjectV3(broken),
    error => error.code === 'RELATIONS_INVALID');
});

test('необязательные возможности manifest сохраняются, а не теряются', async () => {
  const documents = [board('board-1', [])];
  const { packed } = await roundTrip(documents);
  const flagged = await repackManifest(packed, manifest => {
    manifest.features.optional = ['core/future-flag'];
  });
  const opened = await container.unpackProjectV3(flagged);
  assert.deepEqual(opened.manifest.features.optional, ['core/future-flag']);
  assert.deepEqual(opened.manifest.features.required, packed.manifest.features.required);
});

test('несовпадение размера записи диагностируется как SIZE_MISMATCH', async () => {
  const documents = [board('board-1', [])];
  const { packed } = await roundTrip(documents);
  const broken = await repackManifest(packed, manifest => {
    manifest.project.size = manifest.project.size + 1;
  });
  await assert.rejects(() => container.unpackProjectV3(broken),
    error => error.code === 'SIZE_MISMATCH');
});

test('несколько IFC-вложений отклоняются: выбор неоднозначен', async () => {
  const documents = [board('board-1', [])];
  const ifc = new TextEncoder().encode('ISO-10303-21;');
  const { packed } = await roundTrip(documents, { ifcBytes: ifc });
  const broken = await repackManifest(packed, manifest => {
    manifest.attachments.push({
      ...manifest.attachments[0],
      path: 'buildings/board-1/model.ifc',
      documentId: 'board-1',
    });
  });
  await assert.rejects(() => container.unpackProjectV3(broken),
    error => error.code === 'ATTACHMENT_INVALID');
});

test('пустая ревизия снимка модели отклоняется', () => {
  assert.throws(
    () => equip.validateProjectEquipment(
      equipmentRegistry([equipmentSnapshot('')], []), [{ documentId: 'board-1' }]),
    error => error.code === 'PROJECT_SCHEMA_INVALID',
  );
});

test('пустая ревизия привязки допустима только без снимка модели', () => {
  // Импорт без каталога: снимков нет, пустая ревизия — явный маркер.
  const legacy = equip.validateProjectEquipment(
    equipmentRegistry([], [equipmentBinding('')]), [{ documentId: 'board-1' }]);
  assert.equal(legacy.instances[0].modelRevision, '');
  // Снимок этой модели уже есть: пустая ревизия не должна ссылаться «вообще».
  assert.throws(
    () => equip.validateProjectEquipment(
      equipmentRegistry([equipmentSnapshot('r1')], [equipmentBinding('')]),
      [{ documentId: 'board-1' }]),
    error => error.code === 'DANGLING_MODEL_REF',
  );
});

test('границы архива действуют при чтении и записи небольшого проекта', async () => {
  const documents = [board('board-1', [])];
  const { packed, file } = await roundTrip(documents);
  const packedInput = { project: file, documents };
  for (const limits of [
    { maxManifestBytes: 100 }, { maxProjectBytes: 100 },
    { maxEntries: 3 }, { maxTotalBytes: packed.manifest.project.size },
  ]) {
    await assert.rejects(() => container.packProjectV3({ ...packedInput, limits }),
      error => error.code === 'ARCHIVE_INVALID');
    await assert.rejects(() => container.unpackProjectV3(packed.bytes, { limits }),
      error => error.code === 'ARCHIVE_INVALID');
  }
  const total = [packed.manifest.project, packed.manifest.relations, ...packed.manifest.documents]
    .reduce((sum, record) => sum + record.size, 0)
    + new TextEncoder().encode(JSON.stringify(packed.manifest, null, 2)).length;
  await assert.rejects(() => container.unpackProjectV3(packed.bytes, { limits: { maxTotalBytes: total - 1 } }),
    error => error.code === 'ARCHIVE_INVALID');
  await container.unpackProjectV3(packed.bytes, { limits: { maxTotalBytes: total } });
});

test('ссылка вложения на уже объявленный путь отклоняется', async () => {
  const { packed } = await roundTrip([board('board-1', [])]);
  const conflict = await repackManifest(packed, manifest => {
    manifest.attachments.push({ ...manifest.project, kind: 'other' });
  });
  await assert.rejects(() => container.unpackProjectV3(conflict), error => error.code === 'PATH_CONFLICT');
});

test('сохранение отклоняет неверную версию или projectId документа', async () => {
  const document = board('board-1', []);
  const project = projectFile([document], boardsOf([document]));
  for (const update of [{ schemaVersion: 2 }, { projectId: 'another-project' }]) {
    const documents = [{ ...document, content: { ...document.content, ...update } }];
    await assert.rejects(() => container.packProjectV3({ project, documents }),
      error => error.code === 'DOCUMENT_SCHEMA_INVALID');
  }
});

test('пересборка сохраняет необязательные возможности и объявленные вложения', async () => {
  const documents = [board('board-1', [])];
  const project = projectFile(documents, boardsOf(documents));
  const payload = new TextEncoder().encode('данные проекта');
  const first = await container.packProjectV3({
    project, documents, optionalFeatures: ['vendor/example-v1'],
    preservedAttachments: [{ path: 'assets/example.txt', kind: 'other',
      documentId: 'board-1', originalName: 'example.txt', size: payload.length,
      sha256: sha.sha256Hex(payload), bytes: payload }],
  });
  const opened = await container.unpackProjectV3(first.bytes);
  const second = await container.packProjectV3({
    project: opened.project, documents: opened.documents,
    optionalFeatures: opened.manifest.features.optional, preservedAttachments: opened.attachments,
    projectRevision: opened.manifest.projectRevision + 1,
  });
  const reopened = await container.unpackProjectV3(second.bytes);
  assert.deepEqual(reopened.attachments, opened.attachments);
  assert.deepEqual(reopened.manifest.features.optional, ['vendor/example-v1']);
  assert.equal(reopened.manifest.projectRevision, 2);
});
