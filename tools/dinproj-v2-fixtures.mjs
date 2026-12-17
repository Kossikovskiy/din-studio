// Детерминированный генератор синтетических контейнеров DINPROJ v2.
// Только стандартная библиотека Node; пользовательские данные не используются.
// Пересборка: node tools/dinproj-v2-fixtures.mjs
// Формат описан в docs/specs/DINPROJ-v2.md, проверка — tools/dinproj-v2-verify.mjs.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const OUT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../docs/fixtures/dinproj-v2',
);
const encoder = new TextEncoder();
const CREATED_AT = '2026-12-16T00:00:00.000Z';
const PROJECT_ID = 'proj-fixture-0001';
const BASE_FEATURES = [
  'core/documents-v2',
  'core/relations-v1',
  'core/attachments-sha256-v1',
  'catalog/external-reference-v1',
];

// ---------------------------------------------------------------- ZIP (store)

const CRC_TABLE = Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) {
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }
  return value >>> 0;
});

function crc32(data) {
  let value = 0xffffffff;
  for (const byte of data) value = CRC_TABLE[(value ^ byte) & 0xff] ^ (value >>> 8);
  return (value ^ 0xffffffff) >>> 0;
}

function sha256(data) {
  return createHash('sha256').update(data).digest('hex');
}

function u16(value) {
  return Buffer.from([value & 0xff, (value >>> 8) & 0xff]);
}

function u32(value) {
  return Buffer.from([value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, (value >>> 24) & 0xff]);
}

const DOS_TIME = 0;
const DOS_DATE = (46 << 9) | (1 << 5) | 1; // 2026-01-01

function buildZip(entries) {
  const parts = [];
  const central = [];
  let offset = 0;
  for (const entry of entries) {
    const name = encoder.encode(entry.name);
    const data = entry.data;
    const crc = crc32(data);
    const local = Buffer.concat([
      u32(0x04034b50), u16(20), u16(0x0800), u16(0), u16(DOS_TIME), u16(DOS_DATE),
      u32(crc), u32(data.length), u32(data.length), u16(name.length), u16(0),
      name, Buffer.from(data),
    ]);
    central.push({ name, crc, size: data.length, offset });
    parts.push(local);
    offset += local.length;
  }
  const centralBytes = Buffer.concat(central.map((entry) => Buffer.concat([
    u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(0), u16(DOS_TIME), u16(DOS_DATE),
    u32(entry.crc), u32(entry.size), u32(entry.size), u16(entry.name.length),
    u16(0), u16(0), u16(0), u16(0), u32(0), u32(entry.offset), entry.name,
  ])));
  const eocd = Buffer.concat([
    u32(0x06054b50), u16(0), u16(0), u16(central.length), u16(central.length),
    u32(centralBytes.length), u32(offset), u16(0),
  ]);
  return Buffer.concat([...parts, centralBytes, eocd]);
}

function json(value) {
  return encoder.encode(JSON.stringify(value, null, 2));
}

// ---------------------------------------------------------------- document models

function project(title, devices = [], wires = [], extra = {}) {
  return {
    format: 'panel-workbench',
    version: 4,
    title,
    layout: 'free',
    devices,
    wires,
    layers: [{ id: 'base', name: 'Основной', hidden: false, locked: false, exclude: false }],
    guides: [],
    customFigures: [],
    mounts: [],
    ...extra,
  };
}

function device(id, extra = {}) {
  return {
    id,
    modelId: 'fixture-terminal',
    x: 10,
    y: 20,
    width: 18,
    height: 9,
    label: id,
    layerId: 'base',
    ...extra,
  };
}

function boardDoc(documentId, body, extensions = {}) {
  return {
    schema: 'dinproj.board',
    schemaVersion: 1,
    documentId,
    projectId: PROJECT_ID,
    project: body,
    extensions,
  };
}

function buildingDoc(documentId, title) {
  return {
    schema: 'dinproj.building',
    schemaVersion: 1,
    documentId,
    projectId: PROJECT_ID,
    title,
    storeys: [{ id: 'level-1', name: '1', elevationMm: 0 }],
  };
}

function pointsDoc(documentId, buildingDocumentId, points = []) {
  return {
    schema: 'dinproj.points',
    schemaVersion: 1,
    documentId,
    projectId: PROJECT_ID,
    buildingDocumentId,
    units: 'mm',
    coordinateSystem: 'local-mm',
    points,
  };
}

function relationsDoc(relations = []) {
  return { schema: 'dinproj.relations', schemaVersion: 1, relations };
}

function pathFor(kind, id) {
  const folder = kind === 'board' ? 'boards' : kind === 'building' ? 'buildings' : 'points';
  return `${folder}/${id}/document.json`;
}

function makeManifest({ documents, attachments, relations, features, catalog, override }) {
  return {
    schema: 'dinproj.manifest',
    format: 'din-studio-dinproj',
    manifestVersion: 1,
    version: 2,
    projectId: PROJECT_ID,
    projectRevision: 1,
    createdAt: CREATED_AT,
    generator: 'din-studio/alpha8-fixtures',
    catalog,
    features: {
      required: [...BASE_FEATURES, ...(features.required ?? [])],
      optional: features.optional ?? [],
    },
    documents,
    attachments,
    relations,
    ...override,
  };
}

function assemble({ documents = [], attachments = [], relations = [], features = {}, catalog = { id: 'fixture-catalog', version: 1 }, override = {}, extraEntries = [] }) {
  const entries = [...extraEntries];
  const documentRecords = documents.map((document) => {
    const data = json(document.doc);
    entries.push({ name: document.path ?? pathFor(document.kind, document.id), data });
    return {
      id: document.id,
      kind: document.kind,
      schemaVersion: 1,
      path: document.path ?? pathFor(document.kind, document.id),
      sha256: sha256(data),
      size: data.length,
    };
  });
  const attachmentRecords = attachments.map((attachment) => {
    entries.push({ name: attachment.path, data: attachment.data });
    const record = {
      path: attachment.path,
      kind: attachment.kind,
      sha256: sha256(attachment.data),
      size: attachment.data.length,
    };
    if (attachment.documentId) record.documentId = attachment.documentId;
    if (attachment.originalName) record.originalName = attachment.originalName;
    return record;
  });
  const relationsData = json(relationsDoc(relations));
  entries.push({ name: 'relations.json', data: relationsData });

  const manifest = makeManifest({
    documents: documentRecords,
    attachments: attachmentRecords,
    relations: {
      path: 'relations.json',
      schemaVersion: 1,
      sha256: sha256(relationsData),
      size: relationsData.length,
    },
    features,
    catalog,
    override,
  });
  entries.push({ name: 'manifest.json', data: json(manifest) });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  return buildZip(entries);
}

const boardFeatures = { required: ['documents.board-v1'] };
const figureFeatures = { required: ['documents.board-v1', 'figures/embedded-v1'] };
const buildingFeatures = { required: ['documents.building-v1', 'documents.points-v1'] };
const ifcFeatures = { required: ['documents.building-v1', 'attachments.ifc-v1'] };

const singleBoard = [device('dev-1')];
const customFigure = {
  id: 'figure-authored-1',
  name: 'Авторская фигура',
  brand: 'local',
  series: 'fixture',
  category: 'custom',
  code: 'F-1',
  prefix: 'XF',
  width: 20,
  height: 10,
  svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 10"><rect width="20" height="10"/></svg>',
  source: 'fixture',
  license: 'fixture-local',
  contacts: [],
  snapPoints: [],
  snapLines: [],
  variants: [],
  attributes: { note: 'сохранить как данные' },
};

const fixtures = {
  'empty.dinproj': assemble({}),

  'board-single.dinproj': assemble({
    documents: [{ id: 'board-1', kind: 'board', doc: boardDoc('board-1', project('Щит 1', singleBoard, [], { customFigures: [customFigure] }), { vendorNote: 'неизвестное поле' }) }],
    features: figureFeatures,
  }),

  'boards-shared-local-id.dinproj': assemble({
    documents: [
      { id: 'board-a', kind: 'board', doc: boardDoc('board-a', project('Щит A', [device('dev-1')])) },
      { id: 'board-b', kind: 'board', doc: boardDoc('board-b', project('Щит B', [device('dev-1')])) },
    ],
    relations: [{
      id: 'rel-1', kind: 'panel-to-panel',
      from: { documentId: 'board-a', localId: 'dev-1', version: 1 },
      to: { documentId: 'board-b', localId: 'dev-1', version: 1 },
    }],
    features: boardFeatures,
  }),

  'buildings-two.dinproj': assemble({
    documents: [
      { id: 'building-1', kind: 'building', doc: buildingDoc('building-1', 'Здание 1') },
      { id: 'points-1', kind: 'points', doc: pointsDoc('points-1', 'building-1', [{ id: 'point-1', type: 'socket', x: 100, y: 200, z: 900, levelId: 'level-1' }]) },
      { id: 'building-2', kind: 'building', doc: buildingDoc('building-2', 'Здание 2') },
      { id: 'points-2', kind: 'points', doc: pointsDoc('points-2', 'building-2', [{ id: 'point-1', type: 'switch', x: 50, y: 75, z: 1100, levelId: 'level-1' }]) },
    ],
    features: buildingFeatures,
  }),

  'with-ifc.dinproj': assemble({
    documents: [{ id: 'building-ifc', kind: 'building', doc: buildingDoc('building-ifc', 'Здание с IFC') }],
    attachments: [{
      path: 'buildings/building-ifc/model.ifc',
      kind: 'ifc',
      documentId: 'building-ifc',
      originalName: 'Дом.ifc',
      data: encoder.encode('ISO-10303-21;\nHEADER;\nENDSEC;\nEND-ISO-10303-21;\n'),
    }],
    features: ifcFeatures,
  }),

  'missing-catalog-model.dinproj': assemble({
    documents: [{ id: 'board-catalog', kind: 'board', doc: boardDoc('board-catalog', project('Щит без изделия', [device('dev-old', { catalogKey: 'catalog://fixture/unknown-terminal', model: 'UNKNOWN-SKU' })])) }],
    features: boardFeatures,
    catalog: { id: 'missing-catalog', version: 1 },
  }),

  // ALPHA8-J2-B: версия 3 стала текущей (DINPROJ v3), поэтому неподдерживаемая
  // версия для проверки отказа — 4.
  'unknown-version.dinproj': assemble({ documents: [{ id: 'board-1', kind: 'board', doc: boardDoc('board-1', project('Щит', singleBoard)) }], features: boardFeatures, override: { version: 4 } }),

  'unknown-capability.dinproj': assemble({
    documents: [{ id: 'board-1', kind: 'board', doc: boardDoc('board-1', project('Щит', singleBoard)) }],
    features: { required: ['documents.board-v1', 'future/unknown-v9'] },
  }),

  'conflicting-paths.dinproj': assemble({
    documents: [{ id: 'board-1', kind: 'board', doc: boardDoc('board-1', project('Щит', singleBoard)) }],
    features: boardFeatures,
    extraEntries: [
      { name: 'assets/Note.svg', data: encoder.encode('a') },
      { name: 'assets/note.svg', data: encoder.encode('b') },
    ],
  }),

  'duplicate-ids.dinproj': assemble({
    documents: [
      { id: 'board-1', kind: 'board', doc: boardDoc('board-1', project('Щит A', singleBoard)) },
      { id: 'board-1', kind: 'board', path: 'boards/board-1-copy/document.json', doc: boardDoc('board-1', project('Щит B', singleBoard)) },
    ],
    features: boardFeatures,
  }),

  // Регрессия R5: пути допустимы для читателя v1 и есть корневой project.json,
  // но manifest объявляет версию 2. Старый читатель должен отказать по версии
  // до чтения project.json, а не открыть один документ молча.
  'decoy-project-json.dinproj': (() => {
    const manifest = makeManifest({
      documents: [],
      attachments: [],
      relations: { path: 'relations.json', schemaVersion: 1, sha256: '0'.repeat(64), size: 0 },
      features: { required: BASE_FEATURES },
      catalog: { id: 'fixture-catalog', version: 1 },
      override: {},
    });
    return buildZip([
      { name: 'manifest.json', data: json(manifest) },
      { name: 'project.json', data: json(project('Подложка', singleBoard)) },
      { name: 'panels/board-a/document.json', data: json(boardDoc('board-a', project('Щит A', singleBoard))) },
    ]);
  })(),
};

// Повреждённый архив: обрезаем EOCD, сохраняя уникальный diagnostic-код.
const validBytes = fixtures['board-single.dinproj'];
fixtures['corrupt-archive.dinproj'] = validBytes.subarray(0, validBytes.length - 10);

fs.mkdirSync(OUT_DIR, { recursive: true });
for (const [name, bytes] of Object.entries(fixtures)) {
  fs.writeFileSync(path.join(OUT_DIR, name), bytes);
}
console.log(`DINPROJ v2 fixtures: ${Object.keys(fixtures).length} files -> ${OUT_DIR}`);
