// ALPHA8-J2-B · project.json — проектный уровень DINPROJ v3.
//
// Здесь нет копии реестра документов: владелец списка документов — manifest
// контейнера. `modules` содержит только отображаемые имена и принадлежность
// зданию, необходимые до чтения содержимого документов; при чтении значения
// сверяются с manifest, расхождение — фатальная ошибка формата.

import { validateProjectEquipment } from './equipment';
import {
  PROJECT_ID_PATTERN, PROJECT_SCHEMA, PROJECT_SCHEMA_VERSION, ProjectFormatError, isRecord,
} from './types';
import type {
  ProjectDocumentKind, ProjectEquipmentRegistry, ProjectFile, ProjectLibraryRef,
  ProjectModuleRef,
} from './types';

export interface ProjectDocumentRef {
  readonly documentId: string;
  readonly kind: ProjectDocumentKind;
  readonly name: string;
  readonly buildingId: string | null;
}

export function projectModules(documents: readonly ProjectDocumentRef[]): readonly ProjectModuleRef[] {
  const seen = new Set<string>();
  for (const document of documents) {
    if (!PROJECT_ID_PATTERN.test(document.documentId)) {
      throw new ProjectFormatError('PROJECT_SCHEMA_INVALID',
        'Некорректный ID документа проекта: ' + document.documentId + '.');
    }
    if (seen.has(document.documentId)) {
      throw new ProjectFormatError('DUPLICATE_MODULE_ID',
        'Повтор документа проекта: ' + document.documentId + '.');
    }
    seen.add(document.documentId);
  }
  for (const document of documents) {
    if (document.buildingId !== null && !seen.has(document.buildingId)) {
      throw new ProjectFormatError('DANGLING_DOCUMENT_REF',
        'Документ ссылается на отсутствующее здание: ' + document.buildingId + '.');
    }
  }
  return documents.map(document => ({ documentId: document.documentId, kind: document.kind,
    name: document.name, buildingId: document.buildingId }));
}

export function createProjectFile(input: {
  readonly projectId: string;
  readonly name: string;
  readonly modules: readonly ProjectModuleRef[];
  readonly library: ProjectLibraryRef | null;
  readonly equipment: ProjectEquipmentRegistry;
  readonly metadata?: Readonly<Record<string, unknown>>;
  readonly extensions?: Readonly<Record<string, unknown>>;
}): ProjectFile {
  if (!PROJECT_ID_PATTERN.test(input.projectId)) {
    throw new ProjectFormatError('PROJECT_SCHEMA_INVALID', 'Некорректный ID проекта.');
  }
  return {
    schema: PROJECT_SCHEMA,
    schemaVersion: PROJECT_SCHEMA_VERSION,
    projectId: input.projectId,
    units: 'mm',
    name: input.name,
    modules: input.modules.map(module => ({ ...module })),
    library: input.library ? { ...input.library } : null,
    equipment: input.equipment,
    metadata: { ...(input.metadata ?? {}) },
    extensions: { ...(input.extensions ?? {}) },
  };
}

function parseKind(value: unknown): ProjectDocumentKind {
  if (value === 'board' || value === 'building' || value === 'points') return value;
  throw new ProjectFormatError('PROJECT_SCHEMA_INVALID', 'Неизвестный тип документа проекта.');
}

/**
 * Проверка и нормализация project.json. Неизвестная версия схемы — отказ с
 * однозначным кодом, а не попытка прочитать файл частично.
 */
export function parseProjectFile(raw: unknown): ProjectFile {
  let value: unknown = raw;
  if (typeof raw === 'string') {
    try { value = JSON.parse(raw); } catch {
      throw new ProjectFormatError('PROJECT_JSON_INVALID', 'project.json повреждён: некорректный JSON.');
    }
  }
  if (!isRecord(value)) {
    throw new ProjectFormatError('PROJECT_SCHEMA_INVALID', 'project.json не является объектом.');
  }
  if (value.schema !== PROJECT_SCHEMA) {
    throw new ProjectFormatError('PROJECT_SCHEMA_INVALID', 'Неизвестная схема проектного файла.');
  }
  if (value.schemaVersion !== PROJECT_SCHEMA_VERSION) {
    throw new ProjectFormatError('PROJECT_VERSION_UNSUPPORTED',
      'Неподдерживаемая версия проекта: ' + String(value.schemaVersion) + '. Ожидается '
      + PROJECT_SCHEMA_VERSION + '.');
  }
  if (typeof value.projectId !== 'string' || !PROJECT_ID_PATTERN.test(value.projectId)) {
    throw new ProjectFormatError('PROJECT_SCHEMA_INVALID', 'Некорректный ID проекта.');
  }
  if (value.units !== 'mm') {
    throw new ProjectFormatError('PROJECT_SCHEMA_INVALID', 'Единицы проекта должны быть мм.');
  }
  if (!Array.isArray(value.modules)) {
    throw new ProjectFormatError('PROJECT_SCHEMA_INVALID', 'Отсутствует список документов проекта.');
  }
  const seen = new Set<string>();
  const modules: ProjectModuleRef[] = value.modules.map(item => {
    if (!isRecord(item) || typeof item.documentId !== 'string'
      || !PROJECT_ID_PATTERN.test(item.documentId)
      || typeof item.name !== 'string'
      || (item.buildingId !== null && typeof item.buildingId !== 'string')) {
      throw new ProjectFormatError('PROJECT_SCHEMA_INVALID', 'Некорректное описание документа проекта.');
    }
    if (seen.has(item.documentId)) {
      throw new ProjectFormatError('DUPLICATE_MODULE_ID', 'Повтор документа проекта: ' + item.documentId + '.');
    }
    seen.add(item.documentId);
    return { documentId: item.documentId, kind: parseKind(item.kind),
      name: item.name, buildingId: (item.buildingId as string | null) ?? null };
  });
  for (const module of modules) {
    if (module.buildingId && !seen.has(module.buildingId)) {
      throw new ProjectFormatError('DANGLING_DOCUMENT_REF',
        'Документ ссылается на отсутствующее здание: ' + module.buildingId + '.');
    }
  }
  const library = value.library === null || value.library === undefined ? null : (() => {
    if (!isRecord(value.library) || typeof value.library.format !== 'string'
      || typeof value.library.version !== 'number' || typeof value.library.revision !== 'string') {
      throw new ProjectFormatError('PROJECT_SCHEMA_INVALID', 'Некорректная ссылка на библиотеку.');
    }
    return { format: value.library.format, version: value.library.version,
      revision: value.library.revision } as ProjectLibraryRef;
  })();
  const equipment = validateProjectEquipment(value.equipment, modules);
  return {
    schema: PROJECT_SCHEMA,
    schemaVersion: PROJECT_SCHEMA_VERSION,
    projectId: value.projectId,
    units: 'mm',
    name: typeof value.name === 'string' ? value.name : '',
    modules,
    library,
    equipment,
    metadata: isRecord(value.metadata) ? { ...value.metadata } : {},
    extensions: isRecord(value.extensions) ? { ...value.extensions } : {},
  };
}

/** Сериализация без потери неизвестных полей: extensions/metadata сохраняются. */
export function serializeProjectFile(project: ProjectFile): string {
  return JSON.stringify(project, null, 2);
}

/** Документ щита: устройства и провода как данные редактора. */
export interface ProjectBoardContent {
  readonly devices?: readonly { readonly id?: unknown; readonly model?: unknown }[];
  readonly wires?: readonly {
    readonly id?: unknown;
    readonly from?: { readonly device?: unknown };
    readonly to?: { readonly device?: unknown };
  }[];
}

export interface ProjectBoardDocument {
  readonly documentId: string;
  readonly content: ProjectBoardContent;
}

/**
 * Целостность проекта: каждая привязка соответствует размещённому устройству,
 * каждое устройство имеет привязку, концы проводов существуют. Проверяется на
 * сохранении и при открытии, чтобы повреждённые данные не открывались молча.
 */
export function validateProjectAgainstDocuments(
  project: ProjectFile,
  boards: readonly ProjectBoardDocument[],
): void {
  const byDocument = new Map<string, Map<string, unknown>>();
  for (const board of boards) {
    const devices = new Map<string, unknown>();
    if (board.content.devices !== undefined && !Array.isArray(board.content.devices)
      || board.content.wires !== undefined && !Array.isArray(board.content.wires)) {
      throw new ProjectFormatError('DOCUMENT_SCHEMA_INVALID', 'Некорректное содержимое щита ' + board.documentId + '.');
    }
    for (const device of board.content.devices ?? []) {
      if (!isRecord(device) || typeof device.id !== 'string' || !device.id) {
        throw new ProjectFormatError('DEVICE_ID_INVALID', 'Устройство без стабильного ID в ' + board.documentId + '.');
      }
      if (devices.has(device.id)) {
        throw new ProjectFormatError('DUPLICATE_DEVICE_ID',
          'Повтор ID устройства в ' + board.documentId + ': ' + device.id + '.');
      }
      devices.set(device.id, device.model);
    }
    byDocument.set(board.documentId, devices);
    for (const wire of board.content.wires ?? []) {
      if (!isRecord(wire)) {
        throw new ProjectFormatError('DOCUMENT_SCHEMA_INVALID', 'Некорректный провод в ' + board.documentId + '.');
      }
      for (const end of [wire.from, wire.to]) {
        if (!isRecord(end) || typeof end.device !== 'string' || !devices.has(end.device)) {
          throw new ProjectFormatError('WIRE_ENDPOINT_DANGLING',
            'Провод ссылается на отсутствующее устройство в ' + board.documentId + '.');
        }
      }
    }
  }
  const bindings = new Map<string, Set<string>>();
  for (const binding of project.equipment.instances) {
    const devices = byDocument.get(binding.documentId);
    if (!devices) {
      throw new ProjectFormatError('DANGLING_DOCUMENT_REF',
        'Привязка ссылается на отсутствующий документ щита: ' + binding.documentId + '.');
    }
    if (!devices.has(binding.instanceId)) {
      throw new ProjectFormatError('DANGLING_INSTANCE_REF',
        'Привязка ссылается на отсутствующее устройство ' + binding.instanceId + '.');
    }
    const rawModel = devices.get(binding.instanceId);
    const model = typeof rawModel === 'string' ? rawModel.replace(/^glaydino-/, 'visio-') : '';
    if (model !== binding.modelId) {
      throw new ProjectFormatError('INSTANCE_MODEL_MISMATCH',
        'Модель привязки не совпадает с устройством ' + binding.instanceId + '.');
    }
    const bound = bindings.get(binding.documentId) ?? new Set<string>();
    bound.add(binding.instanceId);
    bindings.set(binding.documentId, bound);
  }
  for (const [documentId, devices] of byDocument) {
    const bound = bindings.get(documentId);
    for (const deviceId of devices.keys()) {
      if (!bound?.has(deviceId)) {
        throw new ProjectFormatError('MISSING_INSTANCE_BINDING',
          'Устройство ' + deviceId + ' не имеет привязки к модели в реестре проекта.');
      }
    }
  }
}

/** Совпадение проектного реестра документов и manifest контейнера. */
export function assertModulesMatchManifest(
  modules: readonly ProjectModuleRef[],
  manifest: readonly ProjectDocumentRef[],
): void {
  if (modules.length !== manifest.length) {
    throw new ProjectFormatError('DOCUMENT_REGISTRY_INVALID',
      'Список документов project.json не совпадает с manifest.');
  }
  const byId = new Map(manifest.map(item => [item.documentId, item]));
  for (const module of modules) {
    const record = byId.get(module.documentId);
    if (!record || record.kind !== module.kind) {
      throw new ProjectFormatError('DOCUMENT_REGISTRY_INVALID',
        'Документ ' + module.documentId + ' не совпадает с manifest.');
    }
  }
}
