// ALPHA8-J2-B · жизненный цикл оборудования проекта на DINPROJ v3.
//
// Проверяется то, что нельзя проверить форматом контейнера: дедупликация
// моделей и графики, перемещение экземпляров между щитами, сохранность снимка
// при изменении и удалении записи библиотеки, повторное открытие и очистка
// неиспользуемых ресурсов.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadAppV3 } from './load-app-v3.mjs';

const { library, equip, projectDoc, container } = await loadAppV3();
const index = library.getLibraryIndex();

const hashOf = record => equip.graphicsAsset(record.mounting.artwork.image).hash;
const graphical = index.records.filter(record => record.contentRevision && record.mounting.artwork?.image);
const modelA = graphical[0];
const modelB = graphical.find(record => record.id !== modelA.id && hashOf(record) !== hashOf(modelA));
assert.ok(modelA && modelB, 'в библиотеке есть две модели с разной графикой');

const device = (id, model, x = 0) => ({ id, model, x, y: 0, layerId: 'base', label: id, notes: '' });
const board = (documentId, devices) => ({ documentId, devices });

function projectFile(boards, modules, previous = null) {
  return projectDoc.createProjectFile({
    projectId: 'lifecycle-j2b',
    name: 'Жизненный цикл J2-B',
    modules,
    library: { format: index.format, version: index.version, revision: index.revision },
    equipment: equip.buildProjectEquipment({ boards, index, previous }),
  });
}

async function pack(file, documents) {
  return container.packProjectV3({
    project: file,
    documents,
    projectRevision: 1,
    createdAt: '2026-12-17T00:00:00.000Z',
    generator: 'din-studio/alpha-8-lifecycle',
  });
}

test('100 одинаковых автоматов — одна модель, одна графика и 100 привязок', () => {
  const devices = Array.from({ length: 100 }, (_, i) => device('dev-' + i, modelA.id, i * 10));
  const registry = equip.buildProjectEquipment({ boards: [board('board-a', devices)], index });
  assert.equal(registry.instances.length, 100);
  assert.equal(registry.models.length, 1);
  assert.equal(registry.graphics.length, 1);
  assert.equal(registry.models[0].artwork.graphicsHash, hashOf(modelA));
  assert.equal(registry.instances[0].modelRevision, modelA.contentRevision);
});

test('перемещение и копирование: привязки меняют щит, снимки не дублируются', () => {
  const first = equip.buildProjectEquipment({
    boards: [board('board-a', [device('dev-1', modelA.id), device('dev-2', modelB.id)])],
    index,
  });
  // Перенос на другой щит и копия того же экземпляра: обе привязки сохраняют
  // ревизию снимка, повторно графика и модели не появляются.
  const moved = equip.buildProjectEquipment({
    boards: [
      board('board-a', [device('dev-2', modelB.id)]),
      board('board-b', [device('dev-1', modelA.id), device('dev-3', modelA.id)]),
    ],
    index,
    previous: first,
  });
  assert.deepEqual(moved.instances.map(binding => binding.documentId + '/' + binding.instanceId),
    ['board-a/dev-2', 'board-b/dev-1', 'board-b/dev-3']);
  assert.equal(moved.models.length, 2);
  assert.equal(moved.graphics.length, 2);
  const revisions = new Map(first.models.map(model => [model.modelId, model.revision]));
  for (const binding of moved.instances) {
    assert.equal(binding.modelRevision, revisions.get(binding.modelId), 'переезд не меняет снимок');
  }
});

test('изменение библиотеки не подменяет снимок; состояние — changed', () => {
  const registry = equip.buildProjectEquipment({ boards: [board('board-a', [device('dev-1', modelA.id)])], index });
  const snapshotWidth = registry.models[0].width;
  const records = index.records.map(record => structuredClone(record));
  const changed = records.find(record => record.id === modelA.id);
  changed.mounting.width = snapshotWidth + 10;
  changed.contacts = [];
  changed.contentRevision = '1111111111111111';
  const next = { ...index, records };
  const resolution = equip.resolveProjectEquipment(registry, next)[0];
  assert.equal(resolution.state, 'changed');
  assert.equal(resolution.pinned, true);
  assert.ok(resolution.warnings.some(warning => warning.includes('сохранённой ревизии')));
  // Повторная сборка при сохранении остаётся на сохранённом снимке.
  const rebuilt = equip.buildProjectEquipment({
    boards: [board('board-a', [device('dev-1', modelA.id)])], index: next, previous: registry,
  });
  assert.equal(rebuilt.instances[0].modelRevision, modelA.contentRevision);
  assert.equal(rebuilt.models[0].width, snapshotWidth);
  assert.equal(rebuilt.models[0].contacts.length, registry.models[0].contacts.length);
  assert.equal(rebuilt.graphics[0].hash, hashOf(modelA));
});

test('удаление модели из библиотеки: состояние missing, снимок сохраняется', () => {
  const registry = equip.buildProjectEquipment({ boards: [board('board-a', [device('dev-1', modelB.id)])], index });
  const next = { ...index, records: index.records.filter(record => record.id !== modelB.id) };
  const resolution = equip.resolveProjectEquipment(registry, next)[0];
  assert.equal(resolution.state, 'missing');
  assert.equal(resolution.pinned, true);
  assert.ok(resolution.warnings.some(warning => warning.includes('используется снимок проекта')));
  assert.equal(registry.models[0].code, modelB.code);
});

test('сохранение, переключение щитов и повторное открытие не теряют оборудование', async () => {
  const registry = equip.buildProjectEquipment({
    boards: [board('board-a', [device('dev-1', modelA.id)]), board('board-b', [device('dev-2', modelB.id)])],
    index,
  });
  const modules = projectDoc.projectModules([
    { documentId: 'building-1', kind: 'building', name: 'Здание', buildingId: null },
    { documentId: 'board-a', kind: 'board', name: 'Щит A', buildingId: 'building-1' },
    { documentId: 'board-b', kind: 'board', name: 'Щит B', buildingId: 'building-1' },
  ]);
  const file = projectFile([
    board('board-a', [device('dev-1', modelA.id)]),
    board('board-b', [device('dev-2', modelB.id)]),
  ], modules);
  const documents = ['board-a', 'board-b'].map((documentId, position) => ({
    documentId, kind: 'board', content: {
      schema: 'dinproj.board', schemaVersion: 1, documentId, projectId: file.projectId,
      project: {
        format: 'panel-workbench', version: 4, title: 'Щит ' + documentId,
        devices: [device('dev-' + (position + 1), position === 0 ? modelA.id : modelB.id)],
        wires: [], customFigures: [],
      },
      extensions: {},
    },
  })).concat([{
    documentId: 'building-1', kind: 'building', content: {
      schema: 'dinproj.building', schemaVersion: 1, documentId: 'building-1',
      projectId: file.projectId, title: 'Здание', storeys: [], extensions: {},
    },
  }]);
  const { bytes } = await pack(file, documents);
  const opened = await container.unpackProjectV3(bytes);
  assert.deepEqual(opened.project.equipment.instances.map(binding => binding.documentId),
    ['board-a', 'board-b']);
  assert.equal(opened.project.equipment.models.length, 2);
  assert.equal(opened.project.equipment.graphics.length, 2);
  assert.deepEqual(opened.relations.relations.map(relation => relation.id), [
    'building-board:building-1:board-a', 'building-board:building-1:board-b',
  ]);
  // Состояние после открытия: обе модели актуальны и опираются на снимок.
  const resolution = equip.resolveProjectEquipment(opened.project.equipment, index);
  assert.deepEqual(resolution.map(item => item.state), ['current', 'current']);
  assert.deepEqual(resolution.map(item => item.pinned), [true, true]);
});

test('очистка неиспользуемых ресурсов не повреждает общие модели', () => {
  const both = equip.buildProjectEquipment({
    boards: [board('board-a', [device('dev-1', modelA.id), device('dev-2', modelB.id)])],
    index,
  });
  assert.equal(both.graphics.length, 2);
  // Удалён экземпляр второй модели: её графика не должна переехать в новый реестр.
  const trimmed = equip.buildProjectEquipment({
    boards: [board('board-a', [device('dev-1', modelA.id)])], index, previous: both,
  });
  assert.equal(trimmed.models.length, 1);
  assert.deepEqual(trimmed.graphics.map(asset => asset.hash), [hashOf(modelA)]);
  assert.equal(trimmed.graphics[0].data, both.graphics.find(asset => asset.hash === hashOf(modelA)).data);
});

test('две ревизии одной модели: каждый экземпляр остаётся на своей ревизии', async () => {
  const oldRevision = modelA.contentRevision;
  const first = equip.buildProjectEquipment({
    boards: [board('board-a', [device('dev-1', modelA.id)])], index,
  });
  const oldSnapshot = first.models[0];
  // Библиотека обновила модель: другие размеры, контакты и графика.
  const records = index.records.map(record => structuredClone(record));
  const changed = records.find(record => record.id === modelA.id);
  changed.mounting.width = oldSnapshot.width + 25;
  changed.contacts = changed.contacts.slice(0, Math.max(0, changed.contacts.length - 1));
  changed.mounting.artwork = { ...changed.mounting.artwork, image: modelB.mounting.artwork.image };
  changed.contentRevision = '2222222222222222';
  const next = { ...index, records };

  // Новый экземпляр получает новую ревизию, сохранённый остаётся на старой.
  const devices = [device('dev-1', modelA.id), device('dev-2', modelA.id)];
  const second = equip.buildProjectEquipment({
    boards: [board('board-a', devices)], index: next, previous: first,
  });
  const byInstance = new Map(second.instances.map(binding => [binding.instanceId, binding]));
  assert.equal(byInstance.get('dev-1').modelRevision, oldRevision);
  assert.equal(byInstance.get('dev-2').modelRevision, '2222222222222222');
  assert.equal(second.models.length, 2);
  assert.equal(second.graphics.length, 2);
  const old = second.models.find(model => model.revision === oldRevision);
  const fresh = second.models.find(model => model.revision === '2222222222222222');
  assert.equal(old.width, oldSnapshot.width);
  assert.equal(fresh.width, oldSnapshot.width + 25);
  assert.equal(old.artwork.graphicsHash, hashOf(modelA));
  assert.equal(fresh.artwork.graphicsHash, hashOf(modelB));
  // Ни одна из ревизий не подменена: разрешение видит старую как changed.
  const resolution = new Map(equip.resolveProjectEquipment(second, next)
    .map(item => [item.instanceId, item]));
  assert.equal(resolution.get('dev-1').state, 'changed');
  assert.equal(resolution.get('dev-2').state, 'current');

  // Сохранение и повторное открытие сохраняют обе ревизии.
  const modules = projectDoc.projectModules([
    { documentId: 'board-a', kind: 'board', name: 'Щит A', buildingId: null },
  ]);
  const file = projectDoc.createProjectFile({
    projectId: 'lifecycle-j2b',
    name: 'Две ревизии',
    modules,
    library: { format: next.format, version: next.version, revision: next.revision },
    equipment: second,
  });
  const documents = [{
    documentId: 'board-a', kind: 'board', content: {
      schema: 'dinproj.board', schemaVersion: 1, documentId: 'board-a', projectId: file.projectId,
      project: {
        format: 'panel-workbench', version: 4, title: 'Щит A', devices, wires: [], customFigures: [],
      },
      extensions: {},
    },
  }];
  const { bytes } = await pack(file, documents);
  const opened = await container.unpackProjectV3(bytes);
  const reopened = new Map(opened.project.equipment.instances
    .map(binding => [binding.instanceId, binding]));
  assert.equal(reopened.get('dev-1').modelRevision, oldRevision);
  assert.equal(reopened.get('dev-2').modelRevision, '2222222222222222');
  assert.equal(opened.project.equipment.models.length, 2);
  assert.equal(opened.project.equipment.graphics.length, 2);
  const reopenedOld = opened.project.equipment.models.find(model => model.revision === oldRevision);
  const reopenedFresh = opened.project.equipment.models
    .find(model => model.revision === '2222222222222222');
  assert.equal(reopenedOld.width, oldSnapshot.width);
  assert.equal(reopenedFresh.width, oldSnapshot.width + 25);
  assert.equal(reopenedOld.contacts.length, oldSnapshot.contacts.length);
  assert.equal(reopenedFresh.contacts.length, changed.contacts.length);
  assert.notEqual(reopenedOld.artwork.graphicsHash, reopenedFresh.artwork.graphicsHash);
});
