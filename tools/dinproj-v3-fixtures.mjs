// ALPHA8-J2-B · генератор общих фикстур паритета TS↔Rust для DINPROJ v3.
//
// Собирает контейнер только через TS-реализацию и рядом кладёт языконезависимую
// сводку `expected.json`. Rust-тест открывает `ts-built.dinproj` и сверяет
// сводку; TS-тест открывает Rust-пересборку и сверяет ту же сводку.
//
// Запуск: node tools/dinproj-v3-fixtures.mjs

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadAppV3 } from '../tests/load-app-v3.mjs';

const { editor, library, equip, projectDoc, container, canonical: canonicalModule } = await loadAppV3();
const index = library.getLibraryIndex();

const withContacts = index.records.find(record => record.contacts.length > 0 && record.contentRevision);
const other = index.records.find(record => record.id !== withContacts.id && record.contentRevision);
if (!withContacts || !other) throw new Error('В библиотеке нет подходящих моделей для фикстуры.');

const device = (id, model, x, y, extra = {}) => ({
  id, model, x, y, layerId: 'base', label: id, notes: '', ...extra,
});
const contact = withContacts.contacts[0];
const panel = editor.parseProject(JSON.stringify({
  ...editor.blankProject('Паритет J2-B', 'free'),
  devices: [
    device('dev-1', withContacts.id, 100, 200),
    device('dev-2', withContacts.id, 160, 200),
    device('dev-3', other.id, 220, 200),
  ],
  wires: [{
    id: 'wire-1', index: 1,
    from: { device: 'dev-1', side: contact.side, pole: 0 },
    to: { device: 'dev-2', side: contact.side, pole: 0 },
    color: editor.wireColors[0].value, section: 1.5, layerId: 'base', waypoints: [],
  }],
}));

const equipment = equip.buildProjectEquipment({
  boards: [{ documentId: 'board-main', devices: panel.devices }],
  index,
});

const projectId = 'fixture-j2b';
const modules = projectDoc.projectModules([
  { documentId: 'board-main', kind: 'board', name: 'Щит', buildingId: 'building-1' },
  { documentId: 'building-1', kind: 'building', name: 'Здание', buildingId: null },
]);
const projectFile = projectDoc.createProjectFile({
  projectId,
  name: 'Паритет J2-B',
  modules,
  library: { format: 'din-studio-library', version: 3, revision: index.revision },
  equipment,
});
const ifcText = 'ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((\'ViewDefinition [CoordinationView]\'),\'2;1\');\nENDSEC;\nEND-ISO-10303-21;\n';
const ifcBytes = new TextEncoder().encode(ifcText);

const { bytes, manifest } = await container.packProjectV3({
  project: projectFile,
  documents: [
    {
      documentId: 'board-main', kind: 'board',
      content: {
        schema: 'dinproj.board', schemaVersion: 1, documentId: 'board-main',
        projectId, project: panel, extensions: {},
      },
    },
    {
      documentId: 'building-1', kind: 'building',
      content: {
        schema: 'dinproj.building', schemaVersion: 1, documentId: 'building-1',
        projectId, storeys: [], extensions: {},
      },
    },
  ],
  ifcBytes,
  ifcName: 'parity.ifc',
  projectRevision: 1,
  createdAt: '2026-01-01T00:00:00.000Z',
  generator: 'din-studio/alpha-8-parity',
});

// Канонические векторы: одинаковые строки обязаны давать один хеш в TS и Rust.
const canonicalInputs = [
  '<svg/>',
  'Привет',
  '<svg xmlns="http://www.w3.org/2000/svg"/>',
  'line\nbreak',
];
const canonical = {};
for (const input of canonicalInputs) canonical[input] = canonicalModule.contentRevision(input);

// Значения, представимые одинаково в JSON: строки (Unicode, escape-последовательности),
// логические, null, массивы, вложенные объекты и числа, которые JS и Rust
// сериализуют идентично. Порядок ключей в исходном объекте не важен: две
// последние записи — один и тот же объект с разным порядком ключей.
const sameOrderA = { b: { z: 1, a: [true, { k: 'v' }] }, a: 'x' };
const sameOrderB = { a: 'x', b: { a: [true, { k: 'v' }], z: 1 } };
const canonicalValues = [
  'Привет, мир',
  'quote " and backslash \\',
  '\u0000\u001f',
  true,
  false,
  null,
  0,
  42,
  -17,
  17.5,
  0.5,
  1000000,
  1e21,
  [1, 'two', null],
  {},
  [],
  sameOrderA,
  sameOrderB,
];
const canonicalJson = canonicalValues.map(value => ({
  value,
  revision: canonicalModule.contentRevision(value),
}));

// Известные числовые расхождения документированы, а не замаскированы: JS
// нормализует интегральные float, отрицательный ноль и целые больше 2^53
// иначе, чем serde_json. Эти значения не входят в гарантированный паритет
// ревизий, но их фактическое поведение остаётся проверяемым с обеих сторон.
const fnvRevision = text => {
  const fnv = seed => {
    let hash = seed;
    for (let index = 0; index < text.length; index += 1) {
      hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193) >>> 0;
    }
    return (hash >>> 0).toString(16).padStart(8, '0');
  };
  return fnv(0x811c9dc5) + fnv(0x9e3779b9);
};
const canonicalKnownDivergences = [
  { json: '1.0', rustStable: '1.0' },
  { json: '-0.0', rustStable: '-0.0' },
  { json: '9007199254740993', rustStable: '9007199254740993' },
].map(({ json, rustStable }) => {
  const parsed = JSON.parse(json);
  return {
    json,
    tsStable: canonicalModule.stableStringify(parsed),
    tsRevision: canonicalModule.contentRevision(parsed),
    rustStable,
    rustRevision: fnvRevision(rustStable),
  };
});

const expected = {
  projectId,
  projectRevision: 1,
  library: { format: 'din-studio-library', version: 3, revision: index.revision },
  documents: manifest.documents.map(record => ({
    id: record.id, kind: record.kind, path: record.path, sha256: record.sha256, size: record.size,
  })),
  relations: {
    sha256: manifest.relations.sha256,
    size: manifest.relations.size,
    entries: container.buildRelations(projectFile).relations,
  },
  models: equipment.models.map(snapshot => ({
    modelId: snapshot.modelId,
    revision: snapshot.revision,
    width: snapshot.width,
    height: snapshot.height,
    contacts: snapshot.contacts.length,
    status: snapshot.status,
    artwork: snapshot.artwork ? snapshot.artwork.graphicsHash : null,
  })),
  instances: equipment.instances.map(binding => ({
    instanceId: binding.instanceId,
    documentId: binding.documentId,
    modelId: binding.modelId,
    modelRevision: binding.modelRevision,
  })),
  graphics: equipment.graphics.map(asset => ({
    hash: asset.hash, mime: asset.mime, size: asset.data.length,
  })),
  wires: (panel.wires ?? []).map(wire => ({
    id: wire.id, from: wire.from.device, to: wire.to.device,
  })),
  ifc: {
    path: manifest.attachments.find(attachment => attachment.kind === 'ifc').path,
    size: ifcBytes.length,
    sha256: manifest.attachments.find(attachment => attachment.kind === 'ifc').sha256,
  },
  projectSha256: manifest.project.sha256,
  projectSize: manifest.project.size,
  canonical,
  canonicalJson,
  canonicalKnownDivergences,
};

const root = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(root, '../docs/fixtures/dinproj-v3');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'ts-built.dinproj'), Buffer.from(bytes));
fs.writeFileSync(path.join(outDir, 'expected.json'), JSON.stringify(expected, null, 2) + '\n');
console.log('ts-built.dinproj:', bytes.length, 'bytes');
console.log('expected.json:', Object.keys(expected).length, 'sections');
