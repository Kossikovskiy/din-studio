// Референсная проверка контейнера DINPROJ v2 (спецификация docs/specs/DINPROJ-v2.md).
// Node-only, без внешних зависимостей; не является кодом приложения и не подключается к сборке.
// Проверяет структуру ZIP, CRC/SHA-256, реестр документов, возможности и связи.
// Использование: node tools/dinproj-v2-verify.mjs <file.dinproj>

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';

export const FORMAT_ID = 'din-studio-dinproj';
export const CONTAINER_VERSION = 2;
export const MANIFEST_VERSION = 1;
export const LIMITS = {
  archiveBytes: 200 * 1024 * 1024,
  manifestBytes: 1024 * 1024,
  documentBytes: 64 * 1024 * 1024,
  ifcBytes: 64 * 1024 * 1024,
  totalBytes: 256 * 1024 * 1024,
  entries: 2000,
  nameBytes: 512,
};

const SUPPORTED_FEATURES = new Set([
  'core/documents-v2',
  'core/relations-v1',
  'core/attachments-sha256-v1',
  'catalog/external-reference-v1',
  'documents.board-v1',
  'documents.building-v1',
  'documents.points-v1',
  'attachments.ifc-v1',
  'figures/embedded-v1',
]);
const KINDS = new Set(['board', 'building', 'points']);
const ATTACHMENT_KINDS = new Set(['ifc', 'figure-svg', 'other']);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const HEX_SHA = /^[0-9a-f]{64}$/;
const DEFAULT_CATALOGS = new Set(['fixture-catalog']);
const decoder = new TextDecoder('utf-8', { fatal: true });

export class DinprojV2Error extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'DinprojV2Error';
    this.code = code;
  }
}

function fail(code, message) {
  throw new DinprojV2Error(code, message);
}

const CRC_TABLE = Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) {
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }
  return value >>> 0;
});

function crc32(bytes) {
  let value = 0xffffffff;
  for (const byte of bytes) value = CRC_TABLE[(value ^ byte) & 0xff] ^ (value >>> 8);
  return (value ^ 0xffffffff) >>> 0;
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validateEntryName(name) {
  if (name.length === 0 || Buffer.byteLength(name, 'utf8') > LIMITS.nameBytes) {
    fail('ENTRY_NAME_INVALID', `Недопустимая длина имени записи: ${name}`);
  }
  if (name.startsWith('/') || /^[A-Za-z]:/.test(name) || name.includes('\\') || /[\u0000-\u001f\u007f]/.test(name)) {
    fail('ENTRY_NAME_INVALID', `Опасное имя записи: ${name}`);
  }
  for (const segment of name.split('/')) {
    if (segment === '' || segment === '.' || segment === '..' || /[. ]$/.test(segment)) {
      fail('ENTRY_NAME_INVALID', `Опасный сегмент пути: ${name}`);
    }
  }
}

export function readZip(input) {
  const bytes = Buffer.from(input);
  if (bytes.length < 22 || bytes.length > LIMITS.archiveBytes) fail('ARCHIVE_INVALID', 'Некорректный размер архива.');
  let eocd = -1;
  for (let index = bytes.length - 22; index >= 0; index -= 1) {
    if (bytes.readUInt32LE(index) === 0x06054b50) { eocd = index; break; }
  }
  if (eocd < 0) fail('ARCHIVE_INVALID', 'Нет EOCD: архив повреждён или обрезан.');
  const disk = bytes.readUInt16LE(eocd + 4);
  const cdDisk = bytes.readUInt16LE(eocd + 6);
  const count = bytes.readUInt16LE(eocd + 10);
  const cdSize = bytes.readUInt32LE(eocd + 12);
  const cdOffset = bytes.readUInt32LE(eocd + 16);
  if (disk !== 0 || cdDisk !== 0 || count !== bytes.readUInt16LE(eocd + 8)) fail('ARCHIVE_INVALID', 'Многотомный архив не поддерживается.');
  if (count === 0 || count > LIMITS.entries || cdOffset + cdSize > eocd) fail('ARCHIVE_INVALID', 'Некорректный центральный каталог.');

  const entries = [];
  const byName = new Map();
  const byFoldedName = new Map();
  let total = 0;
  let cursor = cdOffset;
  for (let index = 0; index < count; index += 1) {
    if (cursor + 46 > bytes.length || bytes.readUInt32LE(cursor) !== 0x02014b50) fail('ARCHIVE_INVALID', 'Повреждён центральный каталог.');
    const flags = bytes.readUInt16LE(cursor + 8);
    const method = bytes.readUInt16LE(cursor + 10);
    const crc = bytes.readUInt32LE(cursor + 16);
    const compressedSize = bytes.readUInt32LE(cursor + 20);
    const uncompressedSize = bytes.readUInt32LE(cursor + 24);
    const nameLength = bytes.readUInt16LE(cursor + 28);
    const extraLength = bytes.readUInt16LE(cursor + 30);
    const commentLength = bytes.readUInt16LE(cursor + 32);
    const localOffset = bytes.readUInt32LE(cursor + 42);
    const nameStart = cursor + 46;
    if (nameStart + nameLength + extraLength + commentLength > bytes.length) fail('ARCHIVE_INVALID', 'Обрезана запись каталога.');
    let name;
    try { name = decoder.decode(bytes.subarray(nameStart, nameStart + nameLength)); }
    catch { fail('ENTRY_NAME_INVALID', 'Имя записи не в UTF-8.'); }
    validateEntryName(name);
    if ((flags & 0x0001) !== 0 || (flags & 0x0800) === 0 || (method !== 0 && method !== 8)) {
      fail('ARCHIVE_INVALID', `Неподдерживаемые флаги или метод записи: ${name}`);
    }
    const folded = name.toLowerCase();
    if (byFoldedName.has(folded) || byName.has(name)) fail('PATH_CONFLICT', `Конфликтующие пути: ${name}`);
    if (localOffset + 30 > bytes.length || bytes.readUInt32LE(localOffset) !== 0x04034b50) {
      fail('ARCHIVE_INVALID', `Повреждён локальный заголовок: ${name}`);
    }
    const localNameLength = bytes.readUInt16LE(localOffset + 26);
    const localExtraLength = bytes.readUInt16LE(localOffset + 28);
    const localName = decoder.decode(bytes.subarray(localOffset + 30, localOffset + 30 + localNameLength));
    if (localName !== name) fail('PATH_CONFLICT', `Имена локального заголовка и каталога расходятся: ${name}`);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    if (dataStart + compressedSize > bytes.length) fail('ARCHIVE_INVALID', `Обрезаны данные записи: ${name}`);
    total += uncompressedSize;
    if (total > LIMITS.totalBytes || compressedSize > LIMITS.archiveBytes) fail('ARCHIVE_INVALID', 'Превышен лимит распакованных данных.');
    const entry = { name, method, crc, compressedSize, uncompressedSize, dataStart };
    entries.push(entry);
    byName.set(name, entry);
    byFoldedName.set(folded, entry);
    cursor = nameStart + nameLength + extraLength + commentLength;
  }
  return { bytes, entries, byName, total };
}

export function readEntry(zip, name, limit, code = 'CRC_MISMATCH') {
  const entry = zip.byName.get(name);
  if (!entry) fail('MANIFEST_INVALID', `Нет записи ${name}.`);
  if (entry.uncompressedSize > limit) fail('SIZE_MISMATCH', `Запись ${name} превышает лимит.`);
  const compressed = zip.bytes.subarray(entry.dataStart, entry.dataStart + entry.compressedSize);
  let data;
  if (entry.method === 0) {
    if (compressed.length !== entry.uncompressedSize) fail('SIZE_MISMATCH', `Размеры записи ${name} не согласованы.`);
    data = new Uint8Array(compressed);
  } else {
    try { data = inflateRawSync(compressed, { maxOutputLength: entry.uncompressedSize }); }
    catch { fail('ARCHIVE_INVALID', `Не удалось распаковать ${name}.`); }
  }
  if (data.length !== entry.uncompressedSize || crc32(data) !== entry.crc) fail(code, `CRC/размер не совпадает: ${name}`);
  return data;
}

function parseJson(bytes, code, name) {
  try { return JSON.parse(decoder.decode(bytes)); }
  catch { fail(code, `Некорректный JSON: ${name}`); }
}

function checkDigest(record, data, label) {
  if (!isRecord(record) || !HEX_SHA.test(record.sha256 ?? '') || !Number.isInteger(record.size)) {
    fail('MANIFEST_INVALID', `Некорректная контрольная сумма: ${label}`);
  }
  if (record.size !== data.length || sha256(data) !== record.sha256) {
    fail('SHA256_MISMATCH', `SHA-256/размер не совпадает: ${label}`);
  }
}

function expectedPath(kind, id) {
  const folder = kind === 'board' ? 'boards' : kind === 'building' ? 'buildings' : 'points';
  return `${folder}/${id}/document.json`;
}

function validateDocument(doc, identifier, projectId, localIds) {
  if (!isRecord(doc) || doc.schema !== `dinproj.${identifier.kind}` || doc.schemaVersion !== 1) {
    fail('DOCUMENT_SCHEMA_INVALID', `Некорректная схема документа ${identifier.id}.`);
  }
  if (doc.documentId !== identifier.id || doc.projectId !== projectId) {
    fail('DOCUMENT_SCHEMA_INVALID', `Идентификаторы документа ${identifier.id} не совпадают.`);
  }
  if (identifier.kind === 'board') {
    const project = doc.project;
    if (!isRecord(project) || !Array.isArray(project.devices) || !Array.isArray(project.wires)) {
      fail('DOCUMENT_SCHEMA_INVALID', `Некорректный документ щита ${identifier.id}.`);
    }
    for (const device of project.devices) {
      if (!isRecord(device) || typeof device.id !== 'string' || !device.id) {
        fail('DOCUMENT_SCHEMA_INVALID', `Некорректное устройство в ${identifier.id}.`);
      }
      if (localIds.has(device.id)) fail('LOCAL_ID_DUPLICATE', `Повтор локального ID ${device.id} в ${identifier.id}.`);
      localIds.add(device.id);
    }
    for (const wire of project.wires) {
      if (!isRecord(wire) || typeof wire.id !== 'string' || !wire.id) {
        fail('DOCUMENT_SCHEMA_INVALID', `Некорректный провод в ${identifier.id}.`);
      }
      if (localIds.has(wire.id)) fail('LOCAL_ID_DUPLICATE', `Повтор локального ID ${wire.id} в ${identifier.id}.`);
      localIds.add(wire.id);
    }
  } else if (identifier.kind === 'points') {
    if (typeof doc.buildingDocumentId !== 'string' || doc.units !== 'mm' || !Array.isArray(doc.points)) {
      fail('DOCUMENT_SCHEMA_INVALID', `Некорректный документ точек ${identifier.id}.`);
    }
    for (const point of doc.points) {
      if (!isRecord(point) || typeof point.id !== 'string' || !point.id) {
        fail('DOCUMENT_SCHEMA_INVALID', `Некорректная точка в ${identifier.id}.`);
      }
      if (localIds.has(point.id)) fail('LOCAL_ID_DUPLICATE', `Повтор локального ID ${point.id} в ${identifier.id}.`);
      localIds.add(point.id);
    }
  } else if (!Array.isArray(doc.storeys)) {
    fail('DOCUMENT_SCHEMA_INVALID', `Некорректный документ здания ${identifier.id}.`);
  }
}

/**
 * @param {Uint8Array|ArrayBuffer} input
 * @param {{ knownCatalogs?: Set<string> }} options
 */
export function verifyDinprojV2(input, options = {}) {
  const zip = readZip(input);
  const manifestData = readEntry(zip, 'manifest.json', LIMITS.manifestBytes, 'MANIFEST_INVALID');
  const manifest = parseJson(manifestData, 'MANIFEST_INVALID', 'manifest.json');
  if (!isRecord(manifest) || manifest.schema !== 'dinproj.manifest' || manifest.format !== FORMAT_ID) {
    fail('MANIFEST_INVALID', 'Это не manifest DINPROJ.');
  }
  if (manifest.version !== CONTAINER_VERSION) {
    fail('VERSION_UNSUPPORTED', `Неподдерживаемая версия контейнера: ${String(manifest.version)}`);
  }
  if (manifest.manifestVersion !== MANIFEST_VERSION || typeof manifest.projectId !== 'string'
    || !ID_PATTERN.test(manifest.projectId) || !Number.isInteger(manifest.projectRevision)
    || manifest.projectRevision < 1 || typeof manifest.createdAt !== 'string') {
    fail('MANIFEST_INVALID', 'Некорректные поля manifest.');
  }
  const features = manifest.features;
  if (!isRecord(features) || !Array.isArray(features.required) || !Array.isArray(features.optional)
    || !features.required.every((item) => typeof item === 'string')
    || !features.optional.every((item) => typeof item === 'string')) {
    fail('MANIFEST_INVALID', 'Некорректный список возможностей.');
  }
  for (const feature of features.required) {
    if (!SUPPORTED_FEATURES.has(feature)) fail('CAPABILITY_UNSUPPORTED', `Неизвестная обязательная возможность: ${feature}`);
  }
  if (!isRecord(manifest.catalog) || typeof manifest.catalog.id !== 'string'
    || !Number.isInteger(manifest.catalog.version)) {
    fail('MANIFEST_INVALID', 'Некорректная ссылка на общую библиотеку.');
  }
  if (!Array.isArray(manifest.documents) || !Array.isArray(manifest.attachments) || !isRecord(manifest.relations)) {
    fail('DOCUMENT_REGISTRY_INVALID', 'Некорректный реестр документов.');
  }

  const identifiers = new Map();
  const documents = [];
  for (const record of manifest.documents) {
    if (!isRecord(record) || !ID_PATTERN.test(record.id ?? '') || !KINDS.has(record.kind)
      || record.schemaVersion !== 1 || typeof record.path !== 'string') {
      fail('DOCUMENT_REGISTRY_INVALID', 'Некорректная запись реестра документов.');
    }
    if (identifiers.has(record.id)) fail('DOCUMENT_ID_DUPLICATE', `Повтор documentId: ${record.id}`);
    if (record.path !== expectedPath(record.kind, record.id)) {
      fail('DOCUMENT_PATH_INVALID', `Путь документа не соответствует ID: ${record.path}`);
    }
    identifiers.set(record.id, record);
    documents.push(record);
  }
  if (manifest.relations.path !== 'relations.json' || manifest.relations.schemaVersion !== 1) {
    fail('MANIFEST_INVALID', 'Некорректное описание relations.json.');
  }

  const declared = new Set(['manifest.json', 'relations.json']);
  for (const record of [...documents, ...manifest.attachments]) {
    if (declared.has(record.path)) fail('PATH_CONFLICT', `Повтор пути в манифесте: ${record.path}`);
    declared.add(record.path);
  }
  for (const entry of zip.entries) {
    if (!declared.has(entry.name)) fail('UNDECLARED_ENTRY', `Необъявленная запись архива: ${entry.name}`);
  }

  const localIds = new Map();
  for (const record of documents) {
    const data = readEntry(zip, record.path, LIMITS.documentBytes);
    checkDigest(record, data, record.path);
    const doc = parseJson(data, 'DOCUMENT_SCHEMA_INVALID', record.path);
    const perDocument = new Set();
    validateDocument(doc, record, manifest.projectId, perDocument);
    localIds.set(record.id, perDocument);
  }

  const relationsData = readEntry(zip, 'relations.json', LIMITS.documentBytes);
  checkDigest(manifest.relations, relationsData, 'relations.json');
  const relations = parseJson(relationsData, 'DOCUMENT_SCHEMA_INVALID', 'relations.json');
  if (!isRecord(relations) || relations.schema !== 'dinproj.relations' || relations.schemaVersion !== 1
    || !Array.isArray(relations.relations)) {
    fail('DOCUMENT_SCHEMA_INVALID', 'Некорректная схема relations.json.');
  }
  const relationIds = new Set();
  for (const relation of relations.relations) {
    if (!isRecord(relation) || typeof relation.id !== 'string' || typeof relation.kind !== 'string') {
      fail('RELATION_INVALID', 'Некорректная междокументная связь.');
    }
    if (relationIds.has(relation.id)) fail('RELATION_INVALID', `Повтор ID связи: ${relation.id}`);
    relationIds.add(relation.id);
    for (const side of [relation.from, relation.to]) {
      if (!isRecord(side) || typeof side.documentId !== 'string' || !identifiers.has(side.documentId)) {
        fail('RELATION_INVALID', `Ссылка на неизвестный документ: ${String(side?.documentId)}`);
      }
      if (side.localId !== undefined && !localIds.get(side.documentId)?.has(side.localId)) {
        fail('RELATION_INVALID', `Ссылка на неизвестный локальный ID: ${side.localId}`);
      }
    }
  }

  for (const record of manifest.attachments) {
    if (!isRecord(record) || typeof record.path !== 'string' || !ATTACHMENT_KINDS.has(record.kind)) {
      fail('ATTACHMENT_INVALID', 'Некорректная запись вложения.');
    }
    validateEntryName(record.path);
    if (record.documentId !== undefined && !identifiers.has(record.documentId)) {
      fail('ATTACHMENT_INVALID', `Вложение ссылается на неизвестный документ: ${record.documentId}`);
    }
    if (record.originalName !== undefined) {
      const name = record.originalName;
      if (typeof name !== 'string' || !name || /[\\/]|[\u0000-\u001f\u007f]/.test(name)
        || Buffer.byteLength(name, 'utf8') > 200) {
        fail('ATTACHMENT_INVALID', `Недопустимое исходное имя вложения: ${String(name)}`);
      }
    }
    const limit = record.kind === 'ifc' ? LIMITS.ifcBytes : LIMITS.documentBytes;
    const data = readEntry(zip, record.path, limit, 'SHA256_MISMATCH');
    checkDigest(record, data, record.path);
    if (record.kind === 'ifc' && !new RegExp(`^buildings/${record.documentId}/model\\.ifc$`).test(record.path)) {
      fail('ATTACHMENT_INVALID', `Некорректный путь IFC-вложения: ${record.path}`);
    }
  }

  const warnings = [];
  const knownCatalogs = options.knownCatalogs ?? DEFAULT_CATALOGS;
  if (!knownCatalogs.has(manifest.catalog.id)) {
    warnings.push({
      code: 'CATALOG_MODEL_MISSING',
      message: `Модель оборудования ${manifest.catalog.id} недоступна; экземпляры сохраняются с исходными идентификаторами, подмена запрещена.`,
    });
  }
  return {
    ok: true,
    projectId: manifest.projectId,
    projectRevision: manifest.projectRevision,
    documents: documents.map((record) => ({ id: record.id, kind: record.kind, path: record.path })),
    attachments: manifest.attachments.map((record) => ({ path: record.path, kind: record.kind })),
    warnings,
  };
}

const invokedFile = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedFile === fileURLToPath(import.meta.url)) {
  const file = process.argv[2];
  if (!file) {
    console.error('Usage: node tools/dinproj-v2-verify.mjs <file.dinproj>');
    process.exit(2);
  }
  try {
    const result = verifyDinprojV2(fs.readFileSync(file));
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    console.error(`${error.code ?? 'VERIFY_ERROR'}: ${error.message}`);
    process.exit(1);
  }
}
