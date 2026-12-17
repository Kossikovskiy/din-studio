// ALPHA8-J2-B · контейнер DINPROJ v3.
//
// Отличия от v2 (ALPHA8-J2-B, ADR-0011):
//   * manifest v2 объявляет не только документы и вложения, но и проектный
//     файл `project.json` с реестром оборудования;
//   * `project.json` хранит только проектный уровень: привязки экземпляров к
//     моделям, снимки используемых моделей и общую графику. Размещение,
//     провода и контакты остаются в документах модулей — второй копии нет;
//   * каждая объявленная запись проверяется по SHA-256 и размеру;
//   * каталог библиотеки не копируется: только используемые модели и одна
//     копия каждой картинки (дедупликация по хешу содержимого).
//
// ZIP-уровень не дублируется: используется проверенный `poc/dinproj-format`
// (`DinprojArchive`, `packArchiveFiles`), который отклоняет опасные имена,
// повторные записи, ZIP64/шифрование и распаковывает с жёстким лимитом.

import {
  DinprojArchive, packArchiveFiles, defaultLimits,
} from '../../poc/dinproj-format/src/dinproj.ts';
import type { DinprojLimits } from '../../poc/dinproj-format/src/dinproj.ts';
import { sha256Hex, sha256Text, utf8Bytes, isSha256Hex } from '../shared/sha256';
import { parseProjectFile, validateProjectAgainstDocuments } from './document';
import type { ProjectBoardDocument } from './document';
import {
  DINPROJ_CONTAINER_VERSION, DINPROJ_MANIFEST_SCHEMA, DINPROJ_MANIFEST_VERSION,
  DINPROJ_PROJECT_PATH, DINPROJ_RELATIONS_PATH, PROJECT_SCHEMA_VERSION,
  ProjectFormatError, isRecord,
} from './types';
import type { ProjectDocumentKind, ProjectFile } from './types';

export const DINPROJ_FEATURES_REQUIRED = [
  'core/documents-v3',
  'core/project-equipment-v1',
  'core/relations-v1',
  'core/attachments-sha256-v1',
  'catalog/external-reference-v1',
  'documents.board-v1',
  'documents.building-v1',
  'documents.points-v1',
  'figures/embedded-v1',
] as const;

export const MAX_PROJECT_JSON_BYTES = 150 * 1024 * 1024;
export const MAX_DOCUMENT_BYTES = 64 * 1024 * 1024;
export const MAX_RELATIONS_BYTES = 16 * 1024 * 1024;
export const MAX_MANIFEST_BYTES = 1024 * 1024;
export const MAX_IFC_BYTES = 64 * 1024 * 1024;
/** Суммарный объём распакованных данных: защищает от архива из многих записей. */
export const MAX_UNPACKED_BYTES = 256 * 1024 * 1024;

export interface ProjectDocumentPayload {
  readonly documentId: string;
  readonly kind: ProjectDocumentKind;
  readonly content: unknown;
}

export interface PackProjectV3Input {
  readonly project: ProjectFile;
  readonly documents: readonly ProjectDocumentPayload[];
  readonly ifcBytes?: Uint8Array | null;
  readonly ifcName?: string | null;
  readonly projectRevision?: number;
  readonly createdAt?: string;
  readonly generator?: string;
  readonly limits?: Partial<DinprojLimits>;
}

export interface ProjectDocumentRecord {
  readonly id: string;
  readonly kind: ProjectDocumentKind;
  readonly schemaVersion: 1;
  readonly path: string;
  readonly sha256: string;
  readonly size: number;
}

export interface ProjectAttachmentRecord {
  readonly path: string;
  readonly kind: 'ifc' | 'other';
  readonly sha256: string;
  readonly size: number;
  readonly documentId?: string;
  readonly originalName?: string;
}

export interface ProjectRecord {
  readonly path: typeof DINPROJ_PROJECT_PATH;
  readonly schemaVersion: typeof PROJECT_SCHEMA_VERSION;
  readonly sha256: string;
  readonly size: number;
}

export interface RelationsRecord {
  readonly path: typeof DINPROJ_RELATIONS_PATH;
  readonly schemaVersion: 1;
  readonly sha256: string;
  readonly size: number;
}

export interface ProjectManifestV3 {
  readonly schema: typeof DINPROJ_MANIFEST_SCHEMA;
  readonly format: 'din-studio-dinproj';
  readonly version: typeof DINPROJ_CONTAINER_VERSION;
  readonly manifestVersion: typeof DINPROJ_MANIFEST_VERSION;
  readonly projectId: string;
  readonly projectRevision: number;
  readonly createdAt: string;
  readonly generator: string;
  readonly features: { readonly required: readonly string[]; readonly optional: readonly string[] };
  readonly library: { readonly format: string; readonly version: number; readonly revision: string } | null;
  readonly project: ProjectRecord;
  readonly documents: readonly ProjectDocumentRecord[];
  readonly attachments: readonly ProjectAttachmentRecord[];
  readonly relations: RelationsRecord;
}

export interface UnpackedProjectV3 {
  readonly project: ProjectFile;
  readonly documents: readonly { readonly documentId: string; readonly kind: ProjectDocumentKind; readonly content: unknown }[];
  readonly relations: unknown;
  readonly attachments: readonly { readonly path: string; readonly kind: string; readonly bytes: Uint8Array; readonly originalName?: string }[];
  readonly ifcBytes: Uint8Array | null;
  readonly ifcName: string | null;
  readonly manifest: ProjectManifestV3;
}

const KIND_FOLDER: Record<ProjectDocumentKind, string> = {
  board: 'boards', building: 'buildings', points: 'points',
};

export function documentPath(kind: ProjectDocumentKind, documentId: string): string {
  return `documents/${KIND_FOLDER[kind]}/${documentId}/document.json`;
}

const DOCUMENT_PATH = /^documents\/(boards|buildings|points)\/([A-Za-z0-9][A-Za-z0-9_-]{0,63})\/document\.json$/;

function documentKindOfFolder(folder: string): ProjectDocumentKind {
  if (folder === 'boards') return 'board';
  if (folder === 'buildings') return 'building';
  return 'points';
}

/** Связи «здание — щит» выводятся из `modules`, а не хранятся второй копией. */
export function buildRelations(project: ProjectFile): Record<string, unknown> {
  const relations = project.modules
    .filter(module => module.buildingId)
    .map(module => ({
      id: `building-board:${module.buildingId}:${module.documentId}`,
      kind: 'building-board',
      from: { documentId: module.buildingId },
      to: { documentId: module.documentId },
    }));
  return { schema: 'dinproj.relations', schemaVersion: 1, relations };
}

function checkRecord(
  record: unknown,
  label: string,
  data: Uint8Array,
): { sha256: string; size: number } {
  if (!isRecord(record) || typeof record.sha256 !== 'string' || !isSha256Hex(record.sha256)
    || typeof record.size !== 'number' || !Number.isInteger(record.size)) {
    throw new ProjectFormatError('MANIFEST_INVALID', 'Некорректная запись manifest: ' + label + '.');
  }
  if (record.size !== data.length) {
    throw new ProjectFormatError('SIZE_MISMATCH', 'Размер записи не совпадает: ' + label + '.');
  }
  if (sha256Hex(data) !== record.sha256) {
    throw new ProjectFormatError('SHA256_MISMATCH', 'SHA-256 записи не совпадает: ' + label + '.');
  }
  return { sha256: record.sha256, size: record.size };
}

/**
 * Собрать контейнер v3. Манифест объявляет все записи; незаявленных записей
 * нет, поэтому открытие не может молча проигнорировать данные.
 */
export async function packProjectV3(input: PackProjectV3Input): Promise<{
  bytes: Uint8Array; manifest: ProjectManifestV3;
}> {
  // Полная проверка проектного уровня до записи: повреждённый проект не
  // превращается в файл, который потом не откроется.
  const project = parseProjectFile(JSON.parse(JSON.stringify(input.project)));
  const seen = new Set<string>();
  const documents = input.documents.map(document => {
    if (!KIND_FOLDER[document.kind]) {
      throw new ProjectFormatError('PROJECT_SCHEMA_INVALID', 'Неизвестный тип документа проекта.');
    }
    if (seen.has(document.documentId)) {
      throw new ProjectFormatError('DUPLICATE_MODULE_ID', 'Повтор документа проекта: ' + document.documentId + '.');
    }
    seen.add(document.documentId);
    return document;
  });
  // Реестр документов проекта обязан совпадать с переданными документами.
  if (project.modules.length !== documents.length) {
    throw new ProjectFormatError('DOCUMENT_REGISTRY_INVALID',
      'Список документов project.json не совпадает с содержимым проекта.');
  }
  for (const module of project.modules) {
    const document = documents.find(item => item.documentId === module.documentId);
    if (!document || document.kind !== module.kind) {
      throw new ProjectFormatError('DOCUMENT_REGISTRY_INVALID',
        'Документ ' + module.documentId + ' не совпадает с project.json.');
    }
  }
  const boards: ProjectBoardDocument[] = documents
    .filter(document => document.kind === 'board')
    .map(document => {
      if (!isRecord(document.content) || !isRecord(document.content.project)) {
        throw new ProjectFormatError('DOCUMENT_SCHEMA_INVALID',
          'Документ щита ' + document.documentId + ' не содержит проект.');
      }
      return { documentId: document.documentId, content: document.content.project as never };
    });
  validateProjectAgainstDocuments(project, boards);

  const documentFiles = documents.map(document => {
    // Содержимое документа принадлежит редактору и сохраняется без потери
    // неизвестных полей; контейнер проверяет только конверт.
    if (!isRecord(document.content)
      || document.content.schema !== 'dinproj.' + document.kind
      || document.content.documentId !== document.documentId) {
      throw new ProjectFormatError('DOCUMENT_SCHEMA_INVALID',
        'Документ ' + document.documentId + ' не совпадает со схемой.');
    }
    return { document, text: JSON.stringify(document.content, null, 2) };
  });

  const projectText = JSON.stringify(project, null, 2);
  const projectBytes = utf8Bytes(projectText);
  // relations.json — производное представление принадлежности зданий: источник
  // истины один (`project.modules`), вторая копия не редактируется вручную.
  const relationsText = JSON.stringify(buildRelations(project), null, 2);
  const relationsBytes = utf8Bytes(relationsText);

  const documentRecords: ProjectDocumentRecord[] = documentFiles.map(file => {
    const bytes = utf8Bytes(file.text);
    return {
      id: file.document.documentId,
      kind: file.document.kind,
      schemaVersion: 1 as const,
      path: documentPath(file.document.kind, file.document.documentId),
      sha256: sha256Hex(bytes),
      size: bytes.length,
    };
  });

  const attachmentRecords: ProjectAttachmentRecord[] = [];
  const files: { name: string; data: Uint8Array | string }[] = [
    { name: DINPROJ_PROJECT_PATH, data: projectText },
    { name: DINPROJ_RELATIONS_PATH, data: relationsText },
  ];
  for (const file of documentFiles) {
    files.push({ name: documentPath(file.document.kind, file.document.documentId), data: file.text });
  }
  if (input.ifcBytes && input.ifcBytes.length) {
    // IFC принадлежит зданию, если оно есть в проекте; иначе остаётся
    // проектным вложением. Оба пути принимает din-storage (v3).
    const buildingId = project.modules.find(module => module.kind === 'building')?.documentId;
    const path = buildingId ? `buildings/${buildingId}/model.ifc` : 'architecture/model.ifc';
    files.push({ name: path, data: input.ifcBytes });
    attachmentRecords.push({
      path, kind: 'ifc', sha256: sha256Hex(input.ifcBytes), size: input.ifcBytes.length,
      ...(buildingId ? { documentId: buildingId } : {}),
      ...(input.ifcName ? { originalName: input.ifcName } : {}),
    });
  }

  const manifest: ProjectManifestV3 = {
    schema: DINPROJ_MANIFEST_SCHEMA,
    format: 'din-studio-dinproj',
    version: DINPROJ_CONTAINER_VERSION,
    manifestVersion: DINPROJ_MANIFEST_VERSION,
    projectId: project.projectId,
    projectRevision: Math.max(1, Math.trunc(input.projectRevision ?? 1)),
    createdAt: input.createdAt ?? new Date().toISOString(),
    generator: input.generator ?? 'din-studio/alpha8-j2b',
    features: { required: [...DINPROJ_FEATURES_REQUIRED], optional: [] },
    library: project.library ? { ...project.library } : null,
    project: {
      path: DINPROJ_PROJECT_PATH,
      schemaVersion: PROJECT_SCHEMA_VERSION,
      sha256: sha256Text(projectText),
      size: projectBytes.length,
    },
    documents: documentRecords,
    attachments: attachmentRecords,
    relations: {
      path: DINPROJ_RELATIONS_PATH,
      schemaVersion: 1,
      sha256: sha256Hex(relationsBytes),
      size: relationsBytes.length,
    },
  };

  const bytes = await packArchiveFiles(
    [{ name: 'manifest.json', data: JSON.stringify(manifest, null, 2) }, ...files],
    { createdAt: manifest.createdAt, limits: input.limits },
  );
  return { bytes, manifest };
}

function kindFromManifest(raw: unknown): ProjectDocumentKind {
  if (raw === 'board' || raw === 'building' || raw === 'points') return raw;
  throw new ProjectFormatError('DOCUMENT_REGISTRY_INVALID', 'Неизвестный тип документа manifest.');
}

export function parseManifestV3(raw: unknown): ProjectManifestV3 {
  if (!isRecord(raw) || raw.schema !== DINPROJ_MANIFEST_SCHEMA || raw.format !== 'din-studio-dinproj') {
    throw new ProjectFormatError('MANIFEST_INVALID', 'Это не manifest DINPROJ.');
  }
  if (raw.version !== DINPROJ_CONTAINER_VERSION) {
    throw new ProjectFormatError('VERSION_UNSUPPORTED',
      'Неподдерживаемая версия контейнера DINPROJ: ' + String(raw.version) + '.');
  }
  if (raw.manifestVersion !== DINPROJ_MANIFEST_VERSION) {
    throw new ProjectFormatError('VERSION_UNSUPPORTED',
      'Неподдерживаемая версия manifest: ' + String(raw.manifestVersion) + '.');
  }
  if (typeof raw.projectId !== 'string' || !raw.projectId
    || typeof raw.projectRevision !== 'number' || !Number.isInteger(raw.projectRevision) || raw.projectRevision < 1
    || typeof raw.createdAt !== 'string'
    || !isRecord(raw.project) || !isRecord(raw.relations)
    || !Array.isArray(raw.documents) || !Array.isArray(raw.attachments)
    || !isRecord(raw.features)) {
    throw new ProjectFormatError('MANIFEST_INVALID', 'Некорректные поля manifest.');
  }
  const required = raw.features.required;
  const optional = raw.features.optional;
  if (!Array.isArray(required) || !required.every(item => typeof item === 'string')
    || !Array.isArray(optional) || !optional.every(item => typeof item === 'string')) {
    throw new ProjectFormatError('MANIFEST_INVALID', 'Некорректный список возможностей.');
  }
  for (const feature of required) {
    if (!(DINPROJ_FEATURES_REQUIRED as readonly string[]).includes(feature)) {
      throw new ProjectFormatError('CAPABILITY_UNSUPPORTED',
        'Неизвестная обязательная возможность: ' + feature + '.');
    }
  }
  if (raw.project.path !== DINPROJ_PROJECT_PATH
    || raw.project.schemaVersion !== PROJECT_SCHEMA_VERSION
    || typeof raw.project.sha256 !== 'string' || typeof raw.project.size !== 'number') {
    throw new ProjectFormatError('MANIFEST_INVALID', 'Некорректная запись project.json.');
  }
  if (raw.relations.path !== DINPROJ_RELATIONS_PATH || raw.relations.schemaVersion !== 1
    || typeof raw.relations.sha256 !== 'string' || typeof raw.relations.size !== 'number') {
    throw new ProjectFormatError('MANIFEST_INVALID', 'Некорректная запись relations.json.');
  }
  const documents: ProjectDocumentRecord[] = [];
  const paths = new Set<string>();
  for (const record of raw.documents) {
    if (!isRecord(record) || typeof record.id !== 'string' || !record.id
      || typeof record.path !== 'string' || typeof record.sha256 !== 'string'
      || typeof record.size !== 'number' || record.schemaVersion !== 1) {
      throw new ProjectFormatError('DOCUMENT_REGISTRY_INVALID', 'Некорректная запись реестра документов.');
    }
    const kind = kindFromManifest(record.kind);
    if (!paths.add(record.path)) {
      throw new ProjectFormatError('PATH_CONFLICT', 'Повтор пути в manifest: ' + record.path + '.');
    }
    const match = DOCUMENT_PATH.exec(record.path);
    if (!match || match[2] !== record.id || documentKindOfFolder(match[1]) !== kind) {
      throw new ProjectFormatError('DOCUMENT_PATH_INVALID',
        'Путь документа не соответствует ID: ' + record.path + '.');
    }
    if (documents.some(item => item.id === record.id)) {
      throw new ProjectFormatError('DOCUMENT_ID_DUPLICATE', 'Повтор documentId: ' + record.id + '.');
    }
    documents.push({
      id: record.id, kind, schemaVersion: 1, path: record.path,
      sha256: record.sha256, size: record.size,
    });
  }
  const attachments: ProjectAttachmentRecord[] = raw.attachments.map(record => {
    if (!isRecord(record) || typeof record.path !== 'string' || typeof record.sha256 !== 'string'
      || typeof record.size !== 'number' || (record.kind !== 'ifc' && record.kind !== 'other')) {
      throw new ProjectFormatError('ATTACHMENT_INVALID', 'Некорректная запись вложения.');
    }
    return record as unknown as ProjectAttachmentRecord;
  });
  const library = raw.library === null || raw.library === undefined ? null : (() => {
    if (!isRecord(raw.library) || typeof raw.library.format !== 'string'
      || typeof raw.library.version !== 'number' || typeof raw.library.revision !== 'string') {
      throw new ProjectFormatError('MANIFEST_INVALID', 'Некорректная ссылка на библиотеку.');
    }
    return { format: raw.library.format, version: raw.library.version, revision: raw.library.revision };
  })();
  return {
    schema: DINPROJ_MANIFEST_SCHEMA,
    format: 'din-studio-dinproj',
    version: DINPROJ_CONTAINER_VERSION,
    manifestVersion: DINPROJ_MANIFEST_VERSION,
    projectId: raw.projectId,
    projectRevision: raw.projectRevision,
    createdAt: raw.createdAt,
    generator: typeof raw.generator === 'string' ? raw.generator : '',
    features: { required: [...required], optional: [...optional] },
    library,
    project: {
      path: DINPROJ_PROJECT_PATH, schemaVersion: PROJECT_SCHEMA_VERSION,
      sha256: raw.project.sha256 as string, size: raw.project.size as number,
    },
    documents,
    attachments,
    relations: {
      path: DINPROJ_RELATIONS_PATH, schemaVersion: 1,
      sha256: raw.relations.sha256 as string, size: raw.relations.size as number,
    },
  };
}

function decodeUtf8(bytes: Uint8Array, label: string): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new ProjectFormatError('TEXT_INVALID', label + ' не является корректным UTF-8.');
  }
}

function parseJson(bytes: Uint8Array, label: string, code: string): unknown {
  try {
    return JSON.parse(decodeUtf8(bytes, label));
  } catch (error) {
    if (error instanceof ProjectFormatError) throw error;
    throw new ProjectFormatError(code, label + ' повреждён: некорректный JSON.');
  }
}

/**
 * Открыть контейнер v3. Сначала читается manifest (он мал), затем только
 * объявленные записи; каждая сверяется с SHA-256 и размером. Любая незаявленная
 * запись — отказ, а не молчаливое игнорирование.
 */
export async function unpackProjectV3(
  input: Uint8Array | ArrayBuffer,
  options: { limits?: Partial<DinprojLimits> } = {},
): Promise<UnpackedProjectV3> {
  const limits: DinprojLimits = { ...defaultLimits, ...(options.limits ?? {}) };
  let archive: DinprojArchive;
  try {
    archive = DinprojArchive.open(input, limits);
  } catch (error) {
    throw new ProjectFormatError('ARCHIVE_INVALID',
      'Не удалось прочитать архив DINPROJ: ' + (error instanceof Error ? error.message : String(error)));
  }
  const manifestBytes = await archive.read('manifest.json', MAX_MANIFEST_BYTES);
  if (!manifestBytes) throw new ProjectFormatError('MANIFEST_INVALID', 'В архиве нет manifest.json.');
  let unpackedTotal = 0;
  const account = (bytes: Uint8Array, label: string): Uint8Array => {
    unpackedTotal += bytes.length;
    if (unpackedTotal > MAX_UNPACKED_BYTES) {
      throw new ProjectFormatError('ARCHIVE_INVALID',
        'Превышен суммарный объём распакованных данных: ' + label + '.');
    }
    return bytes;
  };
  account(manifestBytes, 'manifest.json');
  const manifest = parseManifestV3(parseJson(manifestBytes, 'manifest.json', 'MANIFEST_INVALID'));

  const declared = new Set<string>(['manifest.json', manifest.project.path, manifest.relations.path]);
  for (const document of manifest.documents) declared.add(document.path);
  for (const attachment of manifest.attachments) declared.add(attachment.path);
  for (const name of archive.names) {
    if (!declared.has(name)) {
      throw new ProjectFormatError('UNEXPECTED_ENTRY', 'Необъявленная запись архива: ' + name + '.');
    }
  }

  const projectBytes = await archive.read(manifest.project.path, MAX_PROJECT_JSON_BYTES);
  if (!projectBytes) throw new ProjectFormatError('MANIFEST_INVALID', 'В архиве нет project.json.');
  account(projectBytes, manifest.project.path);
  checkRecord(manifest.project, 'project.json', projectBytes);
  const project = parseProjectFile(parseJson(projectBytes, 'project.json', 'PROJECT_JSON_INVALID'));
  if (project.projectId !== manifest.projectId) {
    throw new ProjectFormatError('PROJECT_ID_MISMATCH', 'projectId в project.json и manifest не совпадают.');
  }

  const documents: { documentId: string; kind: ProjectDocumentKind; content: unknown }[] = [];
  for (const record of manifest.documents) {
    const bytes = await archive.read(record.path, MAX_DOCUMENT_BYTES);
    if (!bytes) throw new ProjectFormatError('DOCUMENT_REGISTRY_INVALID', 'Нет объявленного документа: ' + record.path + '.');
    account(bytes, record.path);
    checkRecord(record, record.path, bytes);
    const content = parseJson(bytes, record.path, 'DOCUMENT_INVALID');
    if (!isRecord(content) || content.schema !== 'dinproj.' + record.kind
      || content.documentId !== record.id) {
      throw new ProjectFormatError('DOCUMENT_SCHEMA_INVALID',
        'Документ ' + record.id + ' не совпадает со схемой.');
    }
    documents.push({ documentId: record.id, kind: record.kind, content });
  }

  const relationsBytes = await archive.read(manifest.relations.path, MAX_RELATIONS_BYTES);
  if (!relationsBytes) throw new ProjectFormatError('MANIFEST_INVALID', 'В архиве нет relations.json.');
  account(relationsBytes, manifest.relations.path);
  checkRecord(manifest.relations, 'relations.json', relationsBytes);
  const relations = parseJson(relationsBytes, 'relations.json', 'RELATIONS_INVALID');
  if (!isRecord(relations) || relations.schema !== 'dinproj.relations'
    || relations.schemaVersion !== 1 || !Array.isArray(relations.relations)) {
    throw new ProjectFormatError('RELATIONS_INVALID', 'Некорректная схема relations.json.');
  }

  // В контейнере допустимо не более одного IFC-вложения: выбрать одно
  // значение из нескольких нельзя без потери данных.
  const ifcRecords = manifest.attachments.filter(record => record.kind === 'ifc');
  if (ifcRecords.length > 1) {
    throw new ProjectFormatError('ATTACHMENT_INVALID',
      'В контейнере больше одного IFC-вложения: выбор неоднозначен.');
  }
  const attachments: { path: string; kind: string; bytes: Uint8Array; originalName?: string }[] = [];
  let ifcBytes: Uint8Array | null = null;
  let ifcName: string | null = null;
  for (const record of manifest.attachments) {
    const limit = record.kind === 'ifc' ? MAX_IFC_BYTES : MAX_DOCUMENT_BYTES;
    const bytes = await archive.read(record.path, limit);
    if (!bytes) throw new ProjectFormatError('ATTACHMENT_INVALID', 'Нет объявленного вложения: ' + record.path + '.');
    account(bytes, record.path);
    checkRecord(record, record.path, bytes);
    attachments.push({ path: record.path, kind: record.kind, bytes,
      ...(record.originalName ? { originalName: record.originalName } : {}) });
    if (record.kind === 'ifc') {
      ifcBytes = bytes;
      ifcName = record.originalName ?? record.path.split('/').pop() ?? null;
    }
  }

  // Реестр документов project.json сверяется с manifest.
  if (project.modules.length !== documents.length) {
    throw new ProjectFormatError('DOCUMENT_REGISTRY_INVALID',
      'Список документов project.json не совпадает с manifest.');
  }
  const byId = new Map(documents.map(document => [document.documentId, document]));
  for (const module of project.modules) {
    const document = byId.get(module.documentId);
    if (!document || document.kind !== module.kind) {
      throw new ProjectFormatError('DOCUMENT_REGISTRY_INVALID',
        'Документ ' + module.documentId + ' не совпадает с manifest.');
    }
  }
  // relations.json обязан совпадать с project.modules: это производный индекс,
  // расхождение означает повреждённый или подменённый проект. Сравнивается
  // полный набор (id, kind, from, to); повтор и подмена сторон — отказ.
  const relationIdentity = (relation: unknown): string => {
    if (!isRecord(relation) || typeof relation.id !== 'string'
      || typeof relation.kind !== 'string'
      || !isRecord(relation.from) || typeof relation.from.documentId !== 'string'
      || !isRecord(relation.to) || typeof relation.to.documentId !== 'string') {
      throw new ProjectFormatError('RELATIONS_INVALID', 'Некорректная междокументная связь.');
    }
    return JSON.stringify([relation.id, relation.kind, relation.from.documentId, relation.to.documentId]);
  };
  const expectedRelations = buildRelations(project) as { relations: readonly unknown[] };
  const actualRelations = (relations as { relations: unknown[] }).relations;
  if (expectedRelations.relations.length !== actualRelations.length) {
    throw new ProjectFormatError('RELATIONS_INVALID',
      'relations.json не совпадает с принадлежностью документов project.json.');
  }
  const expectedKeys = new Set(expectedRelations.relations.map(relationIdentity));
  const actualKeys = new Set<string>();
  for (const relation of actualRelations) {
    const key = relationIdentity(relation);
    if (!expectedKeys.has(key)) {
      throw new ProjectFormatError('RELATIONS_INVALID',
        'relations.json содержит связь, отсутствующую в project.json.');
    }
    if (actualKeys.has(key)) {
      throw new ProjectFormatError('RELATIONS_INVALID', 'Повтор связи: ' + key + '.');
    }
    actualKeys.add(key);
  }
  if (actualKeys.size !== expectedKeys.size) {
    throw new ProjectFormatError('RELATIONS_INVALID',
      'relations.json не совпадает с принадлежностью документов project.json.');
  }
  // Привязки оборудования сверяются с фактическим содержимым документов.
  validateProjectAgainstDocuments(project, documents
    .filter(document => document.kind === 'board')
    .map(document => {
      const board = document.content as Record<string, unknown>;
      if (!isRecord(board.project)) {
        throw new ProjectFormatError('DOCUMENT_SCHEMA_INVALID',
          'Документ щита ' + document.documentId + ' не содержит проект.');
      }
      return { documentId: document.documentId, content: board.project as never };
    }));

  return { project, documents, relations, attachments, ifcBytes, ifcName, manifest };
}
