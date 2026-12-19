// ALPHA8-J2-B · изоляция проектного overlay оборудования.
//
// Overlay — представление открытого проекта: снимок модели приоритетнее
// библиотеки, но глобальный каталог не меняется, а экземпляры с одинаковыми ID
// в разных проектах не смешиваются. Закрытие проекта возвращает каталог.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadAppV3 } from './load-app-v3.mjs';

const { editor, library, overlay, equip } = await loadAppV3();
const index = library.getLibraryIndex();
const record = index.records.find(item => item.mounting.width > 0 && item.contentRevision);
assert.ok(record, 'в библиотеке есть модель с ревизией');

const registryFor = (projectId, width) => {
  const built = equip.buildProjectEquipment({
    boards: [{ documentId: 'board-a', devices: [{ id: 'dev-1', model: record.id }] }],
    index,
  });
  const copy = structuredClone(built);
  assert.equal(copy.instances.length, 1);
  copy.models[0].width = width;
  return { projectId, registry: copy };
};

const originalWidth = record.mounting.width;

test('overlay заменяется целиком: одинаковые ID экземпляров не смешиваются', () => {
  const first = registryFor('project-a', originalWidth + 111);
  const second = registryFor('project-b', originalWidth + 222);

  overlay.setProjectEquipmentOverlay(first.registry, first.projectId);
  assert.equal(overlay.projectEquipmentId(), 'project-a');
  assert.equal(overlay.projectSnapshot(record.id).width, originalWidth + 111);
  assert.equal(overlay.projectCatalogView(record.id).width, originalWidth + 111);

  overlay.setProjectEquipmentOverlay(second.registry, second.projectId);
  assert.equal(overlay.projectEquipmentId(), 'project-b');
  assert.equal(overlay.projectSnapshot(record.id).width, originalWidth + 222);
  // Экземпляр с тем же ID принадлежит новому проекту, а не первому.
  assert.equal(second.registry.instances[0].instanceId, 'dev-1');
});

test('глобальный каталог не меняется, закрытие проекта возвращает его модель', () => {
  const opened = registryFor('project-c', originalWidth + 333);
  overlay.setProjectEquipmentOverlay(opened.registry, opened.projectId);

  // Overlay не переписывает запись библиотеки.
  assert.equal(library.getLibraryRecord(record.id).mounting.width, originalWidth);
  assert.equal(index.records.find(item => item.id === record.id).mounting.width, originalWidth);

  editor.setProjectModelResolver(overlay.projectEditorModel);
  assert.equal(editor.getModel(record.id).width, originalWidth + 333);

  overlay.clearProjectEquipmentOverlay();
  assert.equal(overlay.projectSnapshot(record.id), undefined);
  assert.equal(editor.getModel(record.id).width, originalWidth);
});

test('снимок проекта отдаёт графику без обращения к библиотеке', () => {
  const opened = registryFor('project-d', originalWidth);
  overlay.setProjectEquipmentOverlay(opened.registry, opened.projectId);
  const model = overlay.projectEditorModel(record.id);
  assert.ok(model.artwork, 'снимок сохраняет artwork');
  assert.match(model.artwork.image, /^data:image\//);
  // Характеристики берутся из снимка, а не из текущей записи библиотеки.
  assert.equal(model.width, record.mounting.width);
  assert.equal(model.contacts.length, record.contacts.length);
});

test('одинаковые ID в разных щитах разрешаются на закреплённые ревизии', () => {
  const { registry } = registryFor('project-multi-board', originalWidth + 10);
  const another = structuredClone(registry.models[0]);
  another.revision = 'bbbbbbbbbbbbbbbb';
  another.width += 20;
  registry.models.push(another);
  registry.instances.push({ ...registry.instances[0], documentId: 'board-b', modelRevision: another.revision });

  overlay.setProjectEquipmentOverlay(registry, 'project-multi-board');
  overlay.setProjectEquipmentDocument('board-a');
  assert.equal(overlay.projectSnapshot(record.id, 'dev-1').width, originalWidth + 10);
  overlay.withProjectEquipmentDocument('board-b', () => {
    assert.equal(overlay.projectSnapshot(record.id, 'dev-1').width, originalWidth + 30);
  });
  assert.equal(overlay.projectSnapshot(record.id, 'dev-1').width, originalWidth + 10);
  overlay.clearProjectEquipmentOverlay();
});
