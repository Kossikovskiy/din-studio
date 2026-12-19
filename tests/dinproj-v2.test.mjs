// Пакет F: автоматические проверки спецификации DINPROJ v2.
// Валидные контейнеры принимаются, неподдерживаемые — отбраковываются с кодом;
// действующий читатель v1 не открывает часть многодокументного проекта v2.
// Фикстуры синтетические: docs/fixtures/dinproj-v2/.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyDinprojV2, readZip, readEntry, LIMITS, DinprojV2Error } from '../tools/dinproj-v2-verify.mjs';
import { packDinproj, unpackDinproj, inspectDinproj } from '../poc/dinproj-format/src/dinproj.ts';

const FIXTURES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../docs/fixtures/dinproj-v2');
const read = (name) => fs.readFileSync(path.join(FIXTURES, name));
const decode = (bytes) => new TextDecoder().decode(bytes);

const valid = [
  ['empty.dinproj', 0, 0],
  ['board-single.dinproj', 1, 0],
  ['boards-shared-local-id.dinproj', 2, 0],
  ['buildings-two.dinproj', 4, 0],
  ['with-ifc.dinproj', 1, 0],
  ['missing-catalog-model.dinproj', 1, 1],
];

for (const [name, documentCount, warningCount] of valid) {
  test(`v2 принимает ${name}`, () => {
    const result = verifyDinprojV2(read(name));
    assert.equal(result.ok, true);
    assert.equal(result.documents.length, documentCount);
    assert.equal(result.warnings.length, warningCount);
    assert.equal(result.projectRevision, 1);
  });
}

test('IFC-вложение сверяется по SHA-256 и сохраняет исходное имя', () => {
  const result = verifyDinprojV2(read('with-ifc.dinproj'));
  assert.equal(result.attachments.length, 1);
  assert.equal(result.attachments[0].kind, 'ifc');
  const zip = readZip(read('with-ifc.dinproj'));
  const manifest = JSON.parse(decode(readEntry(zip, 'manifest.json', LIMITS.manifestBytes)));
  assert.equal(manifest.attachments[0].originalName, 'Дом.ifc');
});

test('неизвестные поля и пользовательские фигуры сохраняются как данные', () => {
  const zip = readZip(read('board-single.dinproj'));
  const manifest = JSON.parse(decode(readEntry(zip, 'manifest.json', LIMITS.manifestBytes)));
  const doc = JSON.parse(decode(readEntry(zip, manifest.documents[0].path, LIMITS.documentBytes)));
  assert.equal(doc.extensions.vendorNote, 'неизвестное поле');
  assert.equal(doc.project.customFigures[0].id, 'figure-authored-1');
  assert.equal(doc.project.devices[0].id, 'dev-1');
});

test('совпадающие локальные ID в разных щитах не являются дублями', () => {
  const result = verifyDinprojV2(read('boards-shared-local-id.dinproj'));
  assert.deepEqual(result.documents.map((doc) => doc.id), ['board-a', 'board-b']);
});

const invalid = [
  ['unknown-version.dinproj', 'VERSION_UNSUPPORTED'],
  ['unknown-capability.dinproj', 'CAPABILITY_UNSUPPORTED'],
  ['corrupt-archive.dinproj', 'ARCHIVE_INVALID'],
  ['conflicting-paths.dinproj', 'PATH_CONFLICT'],
  ['duplicate-ids.dinproj', 'DOCUMENT_ID_DUPLICATE'],
  ['decoy-project-json.dinproj', 'UNDECLARED_ENTRY'],
];

for (const [name, code] of invalid) {
  test(`v2 отбраковывает ${name}: ${code}`, () => {
    assert.throws(
      () => verifyDinprojV2(read(name)),
      (error) => error instanceof DinprojV2Error && error.code === code,
    );
  });
}

const neverParse = () => { throw new Error('parseProject не должен вызываться до отклонения версии'); };

for (const name of ['board-single.dinproj', 'boards-shared-local-id.dinproj', 'buildings-two.dinproj']) {
  test(`читатель v1 молча не открывает ${name}`, async () => {
    const bytes = read(name);
    await assert.rejects(() => unpackDinproj(bytes, { parseProject: neverParse }));
    await assert.rejects(() => inspectDinproj(bytes));
  });
}

test('читатель v1 отклоняет версию 2 даже при подложенном project.json', async () => {
  const bytes = read('decoy-project-json.dinproj');
  await assert.rejects(() => unpackDinproj(bytes, { parseProject: neverParse }), /Неподдерживаемая версия контейнера DINPROJ/);
  await assert.rejects(() => inspectDinproj(bytes), /Неподдерживаемая версия контейнера DINPROJ/);
});

test('читатель v1 продолжает открывать действующий контейнер v1', async () => {
  const { bytes, manifest } = await packDinproj({
    format: 'panel-workbench', version: 4, title: 'Совместимость', devices: [], wires: [],
  });
  assert.equal(manifest.version, 1);
  const opened = await unpackDinproj(bytes, { parseProject: (text) => JSON.parse(text) });
  assert.equal(opened.manifest.version, 1);
  assert.equal(opened.project.title, 'Совместимость');
});
