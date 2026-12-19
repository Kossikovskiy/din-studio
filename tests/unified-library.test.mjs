// ALPHA8-J · отдельные тесты единой библиотеки оборудования.
// Модули загружаются из исходников с type stripping, как в остальных тестах.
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

const typesUrl = asData(read('library/types.ts'));
const canonicalUrl = asData(read('shared/canonical.ts'));
const modelSource = read('model.ts')
  .replace("import equipmentLibrary from './equipment-library.json';", `const equipmentLibrary = ${equipment};`)
  .replace("import terminalCatalogData from './terminal-catalog.json';", `const terminalCatalogData = ${terminals};`);
const modelUrl = asData(modelSource);
const librarySource = read('library/unified-library.ts')
  .replace("import equipmentLibrary from '../equipment-library.json';", `const equipmentLibrary = ${equipment};`)
  .replace("import * as editor from '../model';", `import * as editor from '${modelUrl}';`)
  .replace("from '../shared/canonical'", `from '${canonicalUrl}'`)
  .replaceAll("from './types'", `from '${typesUrl}'`);
const libraryUrl = asData(librarySource);

const editor = await import(modelUrl);
const lib = await import(libraryUrl);
const raw = JSON.parse(equipment);

test('единый индекс: записи всех источников без дублирования данных', () => {
  const index = lib.getLibraryIndex();
  assert.equal(index.format, 'din-studio-equipment-library');
  assert.equal(index.version, 3);
  // J2-B: ревизия содержимого детерминирована, а не статическая строка.
  assert.match(index.revision, /^[0-9a-f]{16}$/);
  lib.invalidateLibraryIndex();
  assert.equal(lib.getLibraryIndex().revision, index.revision,
    'перестроение индекса не должно менять ревизию неизменённого каталога');
  assert.equal(index.records.length, 441, '44 базовые + 29 архивные + 368 terminal-записей');
  const statuses = index.records.reduce((acc, r) => (acc[r.status] = (acc[r.status] || 0) + 1, acc), {});
  assert.deepEqual(statuses, { generated: 368, current: 44, legacy: 29 });
  assert.equal(new Set(index.records.map(r => r.id)).size, index.records.length);
  assert.equal(editor.catalog.length, 412);
  assert.equal(index.manufacturers.length, new Set(index.manufacturers.map(e => e.id)).size);
  assert.equal(index.categories.length, new Set(index.categories.map(e => e.id)).size);
  assert.ok(index.manufacturers.length > 5 && index.categories.length > 3);
});

test('миграция сохраняет модели, ID, габариты, контакты и SVG', () => {
  const index = lib.getLibraryIndex();
  for (const item of raw.models) {
    const record = lib.getLibraryRecord(item.id, index);
    assert.ok(record, 'модель потеряна: ' + item.id);
    assert.equal(record.name, item.name);
    assert.equal(record.code, item.code);
    assert.equal(record.mounting.width, item.width);
    assert.equal(record.mounting.height, item.height);
    assert.equal(record.mounting.artwork?.image, item.artwork.image, 'SVG изменён: ' + item.id);
    assert.equal(record.contacts.length, item.contacts.length);
    for (let i = 0; i < item.contacts.length; i++) {
      assert.equal(record.contacts[i].name, item.contacts[i].name);
      assert.equal(record.contacts[i].side, item.contacts[i].side);
      assert.equal(record.contacts[i].x, item.contacts[i].x);
      assert.equal(record.contacts[i].y, item.contacts[i].y);
      assert.equal(typeof record.contacts[i].id, 'string');
    }
    const oldId = 'glaydino-' + item.id.replace(/^visio-/, '');
    assert.equal(lib.getLibraryRecord(oldId, index)?.id, record.id, 'старый ID не совместим: ' + oldId);
  }
  for (const item of raw.legacyModels) {
    const record = lib.getLibraryRecord(item.id, index);
    assert.ok(record, 'архивная модель не открывается: ' + item.id);
    assert.equal(record.status, 'legacy');
    assert.equal(record.mounting.width, item.width);
    assert.equal(record.mounting.height, item.height);
  }
});

test('несколько представлений: отсутствующие не блокируют изделие', () => {
  const index = lib.getLibraryIndex();
  const record = index.records.find(r => r.contacts.length > 0 && r.mounting.artwork);
  assert.ok(record);
  assert.deepEqual(record.representations.map(r => r.kind),
    ['panel-mount', 'ugo', 'building-plan', 'model-3d', 'single-line', 'multi-line', 'contact', 'bom']);
  assert.equal(lib.getRepresentation(record.id, 'panel-mount', index)?.available, true);
  assert.equal(lib.getRepresentation(record.id, 'panel-mount', index)?.artwork.image, record.mounting.artwork.image);
  assert.equal(lib.getRepresentation(record.id, 'contact', index)?.contacts.length, record.contacts.length);
  assert.equal(lib.getRepresentation(record.id, 'bom', index)?.available, true);
  for (const kind of ['ugo', 'building-plan', 'model-3d', 'single-line', 'multi-line']) {
    const rep = lib.getRepresentation(record.id, kind, index);
    assert.equal(rep.available, false);
    assert.ok(rep.reason);
  }
  assert.equal(lib.getRepresentation('нет-такого-изделия', 'model-3d', index), undefined);
  assert.ok(lib.getLibraryRecord(record.id, index), 'изделие должно оставаться пригодным без 3D и схем');
  const instance = lib.createInstance({ id: 'd-1', model: record.id, x: 10, y: 20, label: 'QF1', notes: '' }, undefined, index);
  assert.equal(lib.resolveInstance(instance, { index }).kind, 'resolved');
});

test('экземпляры ссылаются на общую модель и хранят параметры проекта', () => {
  const index = lib.getLibraryIndex();
  const model = index.records.find(r => r.code && !r.graphic);
  assert.ok(model);
  const device = (id, x, label) => ({ id, model: model.id, x, y: 100, label, notes: '', layerId: 'base' });
  const boardA = lib.createInstance(device('a-1', 20, 'QF1'), undefined, index);
  const boardB = lib.createInstance(device('b-1', 80, 'QF2'), undefined, index);
  assert.equal(boardA.modelId, boardB.modelId);
  assert.equal(boardA.modelId, model.id);
  assert.notDeepEqual(boardA.overrides, boardB.overrides);
  assert.equal(lib.getLibraryRecord(boardA.modelId, index), lib.getLibraryRecord(boardB.modelId, index));

  const transferred = lib.readInstance(JSON.parse(JSON.stringify(lib.serializeInstance(boardB))));
  assert.deepEqual(transferred, boardB);
  const thirdModule = lib.resolveInstance(transferred, { index });
  assert.equal(thirdModule.kind, 'resolved');
  assert.equal(thirdModule.overrides.label, 'QF2');
  assert.equal(thirdModule.record, lib.getLibraryRecord(model.id, index));
});

test('отсутствующая и изменившаяся запись библиотеки обрабатываются явно', () => {
  const index = lib.getLibraryIndex();
  const missing = lib.createInstance(
    { id: 'old-1', model: 'visio-удалённая-модель', x: 5, y: 7, label: 'X1', notes: 'старый проект' },
    undefined, index);
  assert.equal(missing.snapshot.name, 'X1');
  const placeholder = lib.resolveInstance(missing, { index, policy: 'placeholder' });
  assert.equal(placeholder.kind, 'missing');
  assert.equal(placeholder.record.id, missing.modelId);
  assert.equal(placeholder.record.mounting.width, 0);
  assert.ok(placeholder.warnings.length);
  const snapshotOnly = lib.resolveInstance(missing, { index, policy: 'snapshot' });
  assert.equal(snapshotOnly.kind, 'missing');
  assert.equal(snapshotOnly.record, undefined);
  assert.equal(snapshotOnly.snapshot.code, '');
  const rejected = lib.resolveInstance(missing, { index, policy: 'reject' });
  assert.equal(rejected.kind, 'missing');
  assert.equal(rejected.record, undefined);
  assert.match(rejected.warnings[0], /отсутствует/);

  const model = index.records[0];
  const stale = { ...lib.createInstance(
    { id: 'stale', model: model.id, x: 1, y: 2, label: 'S1', notes: '' }, undefined, index),
    modelRevision: 'stale-content-revision' };
  const changed = lib.resolveInstance(stale, { index });
  assert.equal(changed.kind, 'changed');
  assert.equal(changed.record.id, model.id);
  assert.equal(changed.overrides.label, 'S1');
  assert.match(changed.warnings[0], /изменилась/);
});

test('AUD-0003: применяются только подтверждённые исправления с источником', () => {
  const original = lib.getLibraryIndex();
  const target = original.records.find(r => r.status === 'current');
  assert.ok(target);
  const confirmed = {
    id: 'AUD-0003-TEST-1', reason: 'Контрольная проверка механизма исправлений',
    source: 'внутренний тест', modelId: target.id, verified: true,
    changes: [{ path: 'technical.attributes.Замечание аудита', value: 'проверено' }],
  };
  const unverified = { ...confirmed, id: 'AUD-0003-TEST-2', verified: false };
  const result = lib.applyConfirmedPatches(original, [unverified, confirmed, confirmed,
    { ...confirmed, id: 'AUD-0003-TEST-3', modelId: 'нет-такого' }]);
  assert.deepEqual(result.applied, ['AUD-0003-TEST-1']);
  assert.equal(result.pending.length, 3);
  const patched = lib.getLibraryRecord(target.id, result.index);
  assert.equal(patched.technical.attributes['Замечание аудита'], 'проверено');
  assert.equal(patched.revision, target.revision + 1);
  assert.deepEqual(result.index.appliedPatches, ['AUD-0003-TEST-1']);
  const untouched = lib.getLibraryRecord(target.id, original);
  assert.equal(untouched.technical.attributes['Замечание аудита'], undefined);
  assert.equal(untouched.revision, target.revision);
  assert.equal(patched.mounting.width, target.mounting.width, 'габариты не меняются без подтверждения');
  assert.equal(patched.mounting.height, target.mounting.height);

  const captured = lib.createInstance(
    { id: 'before-patch', model: target.id, x: 0, y: 0, label: 'A', notes: '' }, undefined, original);
  assert.equal(lib.resolveInstance(captured, { index: result.index }).kind, 'changed');
  assert.equal(lib.resolveInstance(captured, { index: original }).kind, 'resolved');
});

test('переносимый снимок: два щита ссылаются на одну запись без копии каталога', () => {
  const index = lib.getLibraryIndex();
  const fixture = JSON.parse(fs.readFileSync(new URL(
    '../docs/fixtures/unified-library/instances.sample.json', import.meta.url), 'utf8'));
  assert.equal(fixture.format, 'din-studio-equipment-instances');
  assert.equal(fixture.instances.length, 2);
  const resolved = fixture.instances.map(raw => lib.resolveInstance(lib.readInstance(raw), { index }));
  assert.ok(resolved.every(item => item.kind === 'resolved'));
  assert.equal(resolved[0].record, resolved[1].record);
  assert.equal(resolved[0].record.id, 'visio-1-808');
  assert.notEqual(resolved[0].overrides.x, resolved[1].overrides.x);
  assert.notEqual(resolved[0].overrides.label, resolved[1].overrides.label);
  assert.ok(!JSON.stringify(fixture).includes('artwork'), 'каталог не должен копироваться в проект');
});

test('выявление дубликатов и совместимость вариантов остаются в одной модели', () => {
  const index = lib.getLibraryIndex();
  const record = index.records.find(r => r.variants.length > 0);
  assert.ok(record, 'связи наследования должны сохраняться');
  for (const id of record.variants) {
    const variant = lib.getLibraryRecord(id, index);
    assert.ok(variant);
    assert.equal(variant.mounting.width, record.mounting.width);
    assert.equal(variant.mounting.height, record.mounting.height);
  }
  const sku = index.records.find(r => r.code && r.bom.compatibleSku.length > 0);
  if (sku) assert.equal(lib.findBySku(sku.code.toUpperCase())?.id, sku.id);
});
