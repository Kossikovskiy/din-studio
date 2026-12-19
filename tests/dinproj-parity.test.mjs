// ALPHA8-J2-B · паритет TS↔Rust для DINPROJ v3 (направление Rust → TS).
//
// `ts-built.dinproj` собирает TS, `rust-rebuilt.dinproj` — Rust (тест
// `crates/din-storage/tests/dinproj_v3_parity.rs`). Оба контейнера обязаны
// открываться TS-реализацией и давать одинаковые идентификаторы, ревизии,
// модели, экземпляры, контакты, размеры, графику, провода, связи и IFC.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import { loadAppV3 } from './load-app-v3.mjs';

const { container, canonical } = await loadAppV3();
const fixture = name => new Uint8Array(fs.readFileSync(new URL('../docs/fixtures/dinproj-v3/' + name, import.meta.url)));
const expected = JSON.parse(fs.readFileSync(
  new URL('../docs/fixtures/dinproj-v3/expected.json', import.meta.url), 'utf8'));

const open = name => container.unpackProjectV3(fixture(name));

function summary(opened) {
  const project = opened.project;
  const board = opened.documents.find(document => document.kind === 'board');
  return {
    projectId: project.projectId,
    documents: opened.manifest.documents.map(record => ({
      id: record.id, kind: record.kind, path: record.path, sha256: record.sha256, size: record.size,
    })),
    models: project.equipment.models.map(model => ({
      modelId: model.modelId, revision: model.revision, width: model.width,
      height: model.height, contacts: model.contacts.length, status: model.status,
      artwork: model.artwork ? model.artwork.graphicsHash : null,
    })),
    instances: project.equipment.instances.map(binding => ({
      instanceId: binding.instanceId, documentId: binding.documentId,
      modelId: binding.modelId, modelRevision: binding.modelRevision,
    })),
    graphics: project.equipment.graphics.map(asset => ({
      hash: asset.hash, mime: asset.mime, size: asset.data.length,
    })),
    wires: board.content.project.wires.map(wire => ({
      id: wire.id, from: wire.from.device, to: wire.to.device,
    })),
    ifc: opened.ifcBytes ? {
      sha256: opened.manifest.attachments.find(item => item.kind === 'ifc').sha256,
      size: opened.ifcBytes.length,
    } : null,
    projectSha256: opened.manifest.project.sha256,
  };
}

const sortById = (items, key) => [...items].sort((a, b) => String(a[key]).localeCompare(String(b[key])));

function compare(opened, revision) {
  const actual = summary(opened);
  assert.equal(actual.projectId, expected.projectId);
  assert.equal(opened.manifest.projectRevision, revision, 'ревизия проекта');
  assert.equal(opened.manifest.version, 3);
  assert.equal(opened.manifest.manifestVersion, 2);

  assert.deepEqual(sortById(actual.documents, 'id'), sortById(expected.documents, 'id'));
  assert.deepEqual(sortById(actual.models, 'modelId'), sortById(expected.models, 'modelId'));
  assert.deepEqual(sortById(actual.instances, 'instanceId'), sortById(expected.instances, 'instanceId'));
  assert.deepEqual(sortById(actual.graphics, 'hash'), sortById(expected.graphics, 'hash'));
  assert.deepEqual(actual.wires, expected.wires);
  assert.deepEqual(actual.ifc, { sha256: expected.ifc.sha256, size: expected.ifc.size });
  assert.equal(actual.projectSha256, expected.projectSha256, 'project.json не изменился');

  const relations = opened.relations.relations;
  assert.deepEqual(relations, expected.relations.entries, 'связи зданий и щитов');
  assert.equal(opened.relations.relations.length, 1);
}

test('TS открывает TS-контейнер согласно общей сводке', async () => {
  compare(await open('ts-built.dinproj'), expected.projectRevision);
});

test('TS открывает пересобранный Rust контейнер: данные и связи те же', async () => {
  const rust = await open('rust-rebuilt.dinproj');
  compare(rust, expected.projectRevision + 1);
  // Пересборка меняет только ревизию контейнера.
  assert.equal(rust.manifest.project.sha256, expected.projectSha256);
});

test('канонические векторы совпадают в TS и Rust', () => {
  for (const [input, revision] of Object.entries(expected.canonical)) {
    assert.equal(canonical.contentRevision(input), revision, 'contentRevision(' + JSON.stringify(input) + ')');
  }
});

test('канонические векторы значений: строки, числа, массивы, вложенные объекты', () => {
  const entries = expected.canonicalJson;
  assert.ok(entries.length >= 15, 'набор векторов не сокращён');
  for (const entry of entries) {
    assert.equal(canonical.contentRevision(entry.value), entry.revision,
      'contentRevision(' + JSON.stringify(entry.value) + ')');
  }
  // Две последние записи — один объект с разным порядком ключей.
  assert.equal(entries[entries.length - 1].revision, entries[entries.length - 2].revision);
});

test('известные числовые расхождения остаются явными, а не выдаются за паритет', () => {
  const entries = expected.canonicalKnownDivergences;
  assert.ok(entries.length >= 3, 'числовые расхождения задокументированы');
  for (const entry of entries) {
    const value = JSON.parse(entry.json);
    assert.equal(canonical.stableStringify(value), entry.tsStable, entry.json);
    assert.equal(canonical.contentRevision(value), entry.tsRevision, entry.json);
    assert.notEqual(entry.tsRevision, entry.rustRevision, 'расхождение ' + entry.json + ' не скрыто');
  }
});
