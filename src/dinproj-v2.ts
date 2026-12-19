// Alpha 8 · пакет H2: типы и чистые помощники моста к Rust Project Core.
// Модуль не владеет предметной моделью: документ Щитовой приходит из Rust,
// редактор отдаёт только проект и электрику, Undo остаётся в TS.

import type { ProjectEquipmentRegistry } from './project/types';

/** Описание документа в реестре проекта (без содержимого). */
export interface CoreDocumentInfo {
  readonly documentId: string;
  readonly kind: string;
  readonly name: string;
  readonly buildingId: string | null;
  readonly documentRevision: number;
}

/** Состояние открытой v2-сессии; источник — команда `core_state`/`core_open`. */
export interface CoreSessionState {
  readonly format: 'dinproj-v2';
  readonly path: string;
  readonly name: string;
  readonly projectId: string;
  readonly projectRevision: number;
  readonly documentId: string;
  readonly documentRevision: number;
  readonly activeDocumentId: string | null;
  readonly documents: readonly CoreDocumentInfo[];
  readonly generation: number;
  readonly dirty: boolean;
  readonly warnings: readonly string[];
}

/** Документ Щитовой в контейнере v2; `extensions` — чужие данные без изменений. */
export interface CoreDocument {
  readonly schema: string;
  readonly schemaVersion?: number;
  readonly documentId?: string;
  readonly projectId?: string;
  readonly project: unknown;
  readonly extensions?: Record<string, unknown>;
}

/** Документ, отданный редактору при открытии: содержимое целиком, без второй
 *  предметной модели. Здание тоже документ, его содержимое — заголовок. */
export interface OpenedDocument {
  readonly documentId: string;
  readonly kind: string;
  readonly name: string;
  readonly buildingId: string | null;
  readonly content: unknown;
}

export interface OpenedV2 {
  readonly kind?: 'opened';
  readonly document: CoreDocument;
  readonly documents: readonly OpenedDocument[];
  readonly ifc: string | null;
  readonly ifcName: string | null;
  /** Реестр оборудования `project.json`: авторитетные снимки моделей и привязки. */
  readonly equipment?: ProjectEquipmentRegistry | null;
  readonly documentId: string;
  readonly projectId: string;
  readonly state: CoreSessionState;
}

export interface CoreOpenRefusal {
  readonly kind: 'notV2';
  readonly code: string;
  readonly message: string;
}

export type CoreOpenResult = OpenedV2 | CoreOpenRefusal;

export interface SaveV2Report {
  readonly path: string;
  readonly name: string;
  readonly projectRevision: number;
  readonly documentRevision: number;
  readonly replaced: boolean;
  readonly copy: boolean;
  readonly backup: string | null;
  readonly warning: string | null;
  readonly dirty: boolean;
  readonly state: CoreSessionState;
}

/** Изменяемый документ для сохранения: содержимое принадлежит редактору. */
export interface SaveDocumentPayload {
  readonly documentId: string;
  readonly content: unknown;
}

/** Результат структурной операции Core (создание здания или щита). */
export interface StructureResult {
  readonly documentId: string | null;
  readonly document: OpenedDocument | null;
  readonly state: CoreSessionState;
}

export interface CoreError {
  readonly code: string;
  readonly message: string;
  readonly currentRevision?: number | null;
}

/** Формат открытого проекта; определяется по содержимому, не по расширению. */
export type ProjectFormat = 'json' | 'dinproj' | 'v2';

/**
 * Результат единой команды открытия. v2 не копирует байты через IPC:
 * сессию Project Core открывает `core_open` по уже выбранному пути.
 */
export type OpenedProject =
  | { readonly format: 'json'; readonly name: string; readonly text: string }
  | { readonly format: 'dinproj'; readonly name: string; readonly data: string }
  | { readonly format: 'v2'; readonly name: string };

/**
 * Один маршрут сохранения для меню, Ctrl+S и палитры команд.
 *
 * - открытая сессия v2: «Сохранить» пишет ту же ревизию, «Сохранить как» — копию;
 * - открытый JSON или DINPROJ v1: «Сохранить» сохраняет прежний формат на месте;
 * - новый проект (формат ещё не определён) и «Сохранить как» для старого проекта:
 *   создаётся новая v2-копия, исходный JSON/DINPROJ v1 не изменяется
 *   (миграция только в копию);
 * - браузерная контрольная сборка без Rust Core: DINPROJ v3 собирается
 *   TypeScript-сериализатором и скачивается как `.dinproj` (JSON — только
 *   диагностический экспорт, не основной формат проекта).
 */
export type SaveRoute = 'v2-in-place' | 'v2-copy' | 'copy-v2'
  | 'json-in-place' | 'dinproj-in-place' | 'browser-dinproj';

export function saveRoute(input: {
  readonly native: boolean;
  readonly hasV2Session: boolean;
  readonly format: ProjectFormat | null;
  readonly saveAs: boolean;
}): SaveRoute {
  if (!input.native) return 'browser-dinproj';
  if (input.hasV2Session) return input.saveAs ? 'v2-copy' : 'v2-in-place';
  if (input.saveAs || !input.format) return 'copy-v2';
  return input.format === 'json' ? 'json-in-place' : 'dinproj-in-place';
}

/** ZIP local header или пустой архив: контейнер DINPROJ, а не JSON. */
export function isZipBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 4) return false;
  return bytes[0] === 0x50 && bytes[1] === 0x4b
    && ((bytes[2] === 0x03 && bytes[3] === 0x04) || (bytes[2] === 0x05 && bytes[3] === 0x06));
}

export function isOpenedV2(result: CoreOpenResult | null): result is OpenedV2 {
  return Boolean(result && (result as OpenedV2).state && (result as OpenedV2).document);
}

/** Электрика хранится как неизвестные данные документа и возвращается редактору. */
export function electricalOf(document: CoreDocument): unknown | null {
  const value = document.extensions?.electrical;
  return value ?? null;
}

/**
 * Идентификатор команды сохранения. Повторная доставка того же ID и того же
 * содержимого должна быть идемпотентной, поэтому в ID входит поколение,
 * ревизия редактора и хеш содержимого, а не случайный UUID: неизменённый
 * проект даёт тот же ID, а изменённый — новый.
 */
export function saveCommandId(generation: number, revision: number, content: string): string {
  return `save-${Math.max(0, Math.trunc(generation))}-${Math.max(0, Math.trunc(revision))}-${hash36(content)}`;
}

/** FNV-1a 32 бита: стабильный хеш без криптографических зависимостей. */
export function hash36(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(36);
}

/** Текст ошибки транспорта: Rust присылает `{code,message}`, не Error. */
export function coreErrorMessage(error: unknown): string {
  if (error && typeof error === 'object') {
    const candidate = error as { message?: unknown; code?: unknown };
    if (typeof candidate.message === 'string' && candidate.message) {
      return typeof candidate.code === 'string' && candidate.code
        ? `${candidate.code}: ${candidate.message}`
        : candidate.message;
    }
  }
  return error instanceof Error ? error.message : String(error);
}
