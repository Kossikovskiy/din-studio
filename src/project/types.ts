// ALPHA8-J2-B · целевой контракт проектных данных DIN Studio.
//
// Один проект — один переносимый документ. Документы модулей (щиты, здания,
// точки) остаются содержимым редактора; проектный реестр оборудования хранит
// то, чего нет ни в одном документе модуля: привязку экземпляра к модели,
// ревизию модели и автономные снимки используемых моделей с графикой.
//
// Источник истины размещения — документ модуля (устройства и провода).
// Источник истины привязки к библиотеке — реестр оборудования проекта.
// Поля не дублируются: у каждого факта ровно один владелец.

import type { ElectricalContact } from '../library/types';

export const PROJECT_SCHEMA = 'din-studio-project' as const;
export const PROJECT_SCHEMA_VERSION = 3 as const;
export const PROJECT_EQUIPMENT_SCHEMA = 'din-studio-project-equipment' as const;

/** Версия контейнера DINPROJ. Не совпадает с версией схемы проекта. */
export const DINPROJ_CONTAINER_VERSION = 3 as const;
export const DINPROJ_MANIFEST_VERSION = 2 as const;
export const DINPROJ_MANIFEST_SCHEMA = 'dinproj.manifest' as const;
export const DINPROJ_PROJECT_PATH = 'project.json' as const;
export const DINPROJ_RELATIONS_PATH = 'relations.json' as const;

/** Стабильный ID проекта и документов: тот же алфавит, что в Rust Core. */
export const PROJECT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

export type ProjectDocumentKind = 'board' | 'building' | 'points';

/** Общий проектный графический ресурс: дедупликация по содержимому. */
export interface ProjectGraphicsAsset {
  /** Стабильный хеш содержимого (см. `contentRevision`). */
  readonly hash: string;
  readonly mime: 'image/svg+xml' | 'image/png';
  /** Содержимое data-URL или исходный SVG/PNG-текст. */
  readonly data: string;
}

/** Монтажная графика модели: ссылка на общий ресурс проекта. */
export interface ProjectArtworkRef {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly graphicsHash: string;
}

/** Точка/линия привязки типовой модели; нужна для автономной геометрии. */
export interface ProjectSnapPoint {
  readonly id: string;
  readonly name: string;
  readonly compatibility: string;
  readonly x: number;
  readonly y: number;
}

export interface ProjectSnapLine {
  readonly id: string;
  readonly name: string;
  readonly compatibility: string;
  readonly axis: 'x' | 'y';
  readonly position: number;
  readonly from: number;
  readonly to: number;
}

/**
 * Снимок типового изделия на конкретной ревизии. Хранится один раз на пару
 * `modelId + revision`; 100 одинаковых автоматов дают одну запись и одну
 * графику (J2-B §11).
 */
export interface ProjectModelSnapshot {
  readonly modelId: string;
  readonly revision: string;
  readonly libraryVersion: 3;
  readonly status: string;
  readonly name: string;
  readonly code: string;
  readonly category: string;
  readonly manufacturer: string;
  readonly series: string;
  readonly type: string;
  readonly width: number;
  readonly height: number;
  readonly prefix: string;
  readonly graphic: boolean;
  readonly din: boolean;
  readonly contacts: readonly ElectricalContact[];
  readonly artwork?: ProjectArtworkRef;
  readonly attributes?: Readonly<Record<string, string>>;
  readonly parameters?: string;
  readonly source?: string;
  readonly snapPoints?: readonly ProjectSnapPoint[];
  readonly snapLines?: readonly ProjectSnapLine[];
}

/** Привязка размещённого экземпляра к типовой модели. Размещение — в документе. */
export interface ProjectEquipmentBinding {
  /** Стабильный ID экземпляра: совпадает с ID устройства в документе модуля. */
  readonly instanceId: string;
  /** Документ модуля, которому принадлежит размещение. */
  readonly documentId: string;
  readonly modelId: string;
  readonly modelRevision: string;
  readonly libraryVersion: 3;
}

export interface ProjectEquipmentRegistry {
  readonly schema: typeof PROJECT_EQUIPMENT_SCHEMA;
  readonly schemaVersion: typeof PROJECT_SCHEMA_VERSION;
  readonly models: readonly ProjectModelSnapshot[];
  readonly graphics: readonly ProjectGraphicsAsset[];
  readonly instances: readonly ProjectEquipmentBinding[];
}

/** Описание модуля в проекте; реестр документов остаётся в manifest. */
export interface ProjectModuleRef {
  readonly documentId: string;
  readonly kind: ProjectDocumentKind;
  readonly name: string;
  readonly buildingId: string | null;
}

export interface ProjectLibraryRef {
  readonly format: string;
  readonly version: number;
  /** Ревизия содержимого библиотеки на момент сохранения (справочно). */
  readonly revision: string;
}

/** `project.json`: проектный уровень, которого нет в документах модулей. */
export interface ProjectFile {
  readonly schema: typeof PROJECT_SCHEMA;
  readonly schemaVersion: typeof PROJECT_SCHEMA_VERSION;
  readonly projectId: string;
  readonly units: 'mm';
  readonly name: string;
  readonly modules: readonly ProjectModuleRef[];
  readonly library: ProjectLibraryRef | null;
  readonly equipment: ProjectEquipmentRegistry;
  readonly metadata: Readonly<Record<string, unknown>>;
  readonly extensions: Readonly<Record<string, unknown>>;
}

/** Состояние экземпляра относительно установленной библиотеки. */
export type ProjectResolutionState =
  | 'current' | 'changed' | 'missing' | 'archived' | 'replaced' | 'custom' | 'ambiguous';

export interface ProjectResolution {
  readonly instanceId: string;
  readonly documentId: string;
  readonly modelId: string;
  readonly state: ProjectResolutionState;
  /** Характеристики берутся из снимка проекта, а не из изменившейся библиотеки. */
  readonly pinned: boolean;
  readonly warnings: readonly string[];
  /** Возможная замена; применяется только решением пользователя. */
  readonly replacementModelId?: string;
}

/** Диагностика формата проекта: стабильный код + сообщение для пользователя. */
export interface ProjectDiagnostic {
  readonly code: string;
  readonly message: string;
  readonly path?: string;
}

export class ProjectFormatError extends Error {
  readonly code: string;
  readonly diagnostics: readonly ProjectDiagnostic[];
  constructor(code: string, message: string, diagnostics: readonly ProjectDiagnostic[] = []) {
    super(message);
    this.name = 'ProjectFormatError';
    this.code = code;
    this.diagnostics = diagnostics.length ? diagnostics : [{ code, message }];
  }
}

export function projectError(code: string, message: string, path?: string): ProjectFormatError {
  return new ProjectFormatError(code, message, [{ code, message, ...(path ? { path } : {}) }]);
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
