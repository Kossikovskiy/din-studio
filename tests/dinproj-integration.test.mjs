// Проверка единого контейнера DINPROJ Alpha 5: панельный проект + electrical +
// IFC-байты упаковываются в один архив и восстанавливаются без потерь.
// Использует настоящий parseProject из src/model.ts (как и tests/dinproj.test.mjs).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadModel } from '../poc/dinproj-format/load-model.mjs';
import { packDinproj, unpackDinproj } from '../poc/dinproj-format/src/dinproj.ts';
import {
  packUnifiedDinproj,
  unpackUnifiedDinproj,
  readPreservedEntry,
  DINPROJ_ELECTRICAL_PATH,
  DINPROJ_IFC_PATH,
  DINPROJ_IFC_NAME_PATH,
  DEFAULT_IFC_NAME,
  normalizeIfcName,
} from '../src/dinproj-integration.ts';

const m = await loadModel();
const parseProject = (text) => m.parseProject(text);

test('unified DINPROJ round-trips panel + electrical + IFC bytes', async () => {
  const panel = m.parseProject(JSON.stringify(m.blankProject('Интеграция', 'free')));
  const electrical = { format: 'din-studio-electrical', version: 1, points: [{ id: 'SOCK-0001' }], cables: [] };
  const ifcBytes = new Uint8Array([0x49, 0x53, 0x4f, 0x2d, 0x31, 0x30, 0x33, 0x30, 0x33, 0x2d, 0x32, 0x31, 0x3b]);

  const { bytes } = await packUnifiedDinproj(panel, { electrical, ifcBytes, ifcName: 'План дома.ifc' }, { parseProject });

  const { project, manifest, electrical: restoredElectrical, ifcBytes: restoredIfc, ifcName } = await unpackUnifiedDinproj(bytes, { parseProject });

  assert.equal(manifest.format, 'din-studio-dinproj');
  assert.equal(project.title, 'Интеграция');
  assert.deepEqual(restoredElectrical, electrical);
  assert.deepEqual(Array.from(restoredIfc), Array.from(ifcBytes));
  assert.equal(ifcName, 'План дома.ifc');
});

test('unified DINPROJ without payload opens as panel-only', async () => {
  const panel = m.parseProject(JSON.stringify(m.blankProject('Только щит', 'free')));
  const { bytes } = await packUnifiedDinproj(panel, {}, { parseProject });
  const { project, electrical, ifcBytes, ifcName } = await unpackUnifiedDinproj(bytes, { parseProject });
  assert.equal(project.title, 'Только щит');
  assert.equal(electrical, null);
  assert.equal(ifcBytes, null);
  assert.equal(ifcName, DEFAULT_IFC_NAME);
});

test('IFC name is round-tripped; old containers and hostile names get a safe default', async () => {
  const panel = m.parseProject(JSON.stringify(m.blankProject('Имя IFC', 'free')));
  const ifcBytes = new Uint8Array([0x49, 0x53, 0x4f]);

  const { bytes } = await packUnifiedDinproj(panel, { ifcBytes, ifcName: 'C:\\models\\дом.ifc' }, { parseProject });
  const { preserved } = await unpackDinproj(bytes, { parseProject });
  assert.ok(preserved.some((entry) => entry.name === DINPROJ_IFC_NAME_PATH));
  const opened = await unpackUnifiedDinproj(bytes, { parseProject });
  assert.equal(opened.ifcName, 'дом.ifc');

  // Old container written by the previous writer: model.ifc only, no name entry.
  const { bytes: legacyBytes } = await packDinproj(panel, {
    parseProject,
    extraFiles: { [DINPROJ_IFC_PATH]: ifcBytes },
    generator: 'legacy-test',
  });
  const oldPreserved = (await unpackDinproj(legacyBytes, { parseProject })).preserved;
  assert.ok(!oldPreserved.some((entry) => entry.name === DINPROJ_IFC_NAME_PATH));
  assert.equal((await unpackUnifiedDinproj(legacyBytes, { parseProject })).ifcName, DEFAULT_IFC_NAME);

  // Name is metadata only: separators/control characters never reach the entry path.
  assert.equal(normalizeIfcName('../secret.ifc'), 'secret.ifc');
  assert.equal(normalizeIfcName('   '), DEFAULT_IFC_NAME);
});

test('readPreservedEntry enforces limits and CRC', async () => {
  const panel = m.parseProject(JSON.stringify(m.blankProject('Лимиты', 'free')));
  const ifcBytes = new Uint8Array(256).map((_, i) => i % 251);
  const { bytes } = await packUnifiedDinproj(panel, { ifcBytes }, { parseProject });
  const { preserved } = await unpackDinproj(bytes, { parseProject });

  const ok = await readPreservedEntry(preserved, DINPROJ_IFC_PATH, 1024);
  assert.deepEqual(Array.from(ok), Array.from(ifcBytes));

  await assert.rejects(
    readPreservedEntry(preserved, DINPROJ_IFC_PATH, 100),
    /превышает допустимый размер/,
  );

  // Corrupt a preserved entry's CRC: a tampered payload must be rejected.
  const bad = preserved.map((e) => (e.name === DINPROJ_IFC_PATH ? { ...e, crc32: e.crc32 ^ 0xffffffff } : e));
  await assert.rejects(
    readPreservedEntry(bad, DINPROJ_IFC_PATH, 1024),
    /CRC32 не совпадает/,
  );
});

test('electrical payload path constant matches the container layout', () => {
  assert.equal(DINPROJ_ELECTRICAL_PATH, 'electrical/electrical.json');
  assert.equal(DINPROJ_IFC_PATH, 'architecture/model.ifc');
});
