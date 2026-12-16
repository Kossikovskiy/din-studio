// Alpha 8 · пакет H2: типы и чистые помощники моста к Rust Project Core.
// Модуль не владеет предметной моделью: документ Щитовой приходит из Rust,
// редактор отдаёт только проект и электрику, Undo остаётся в TS.

/** Состояние открытой v2-сессии; источник — команда `core_state`/`core_open`. */
export interface CoreSessionState {
  readonly format: 'dinproj-v2';
  readonly path: string;
  readonly name: string;
  readonly projectId: string;
  readonly projectRevision: number;
  readonly documentId: string;
  readonly documentRevision: number;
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

export interface OpenedV2 {
  readonly kind?: 'opened';
  readonly document: CoreDocument;
  readonly ifc: string | null;
  readonly ifcName: string | null;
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
}

export interface CoreError {
  readonly code: string;
  readonly message: string;
  readonly currentRevision?: number | null;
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
