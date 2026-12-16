// Alpha 8 · пакет B — проверяемые правила контракта адаптера Щитовой.
//
// Модуль не зависит от React, DOM и транспорта и не импортирует редактор.
// Он фиксирует инварианты, которые обязана соблюдать будущая реализация
// адаптера (пакет D):
//   * projectId, documentId, generation, projectRevision и documentRevision
//     разделены типами и не смешиваются;
//   * ключ объекта включает projectId/documentId/kind/localId, поэтому два
//     проекта с одинаковыми localId не создают глобальной коллизии;
//   * изменение документа идёт только через execute/undo/redo, учитывает
//     generation и documentRevision; повтор идентичной команды с тем же
//     commandId не применяет операцию второй раз и не вызывает владельца;
//   * иное содержимое команды (имя, документ, цель, канонические аргументы)
//     под уже применённым commandId отклоняется конфликтом command-id-reused;
//   * несериализуемые/недопустимые аргументы команды дают типизированный
//     CommandResult forbidden/invalid-arguments без вызова apply, без
//     изменения документа, истории и commandId;
//   * собственного журнала Undo/Redo здесь нет — вызовы делегируются
//     владельцу истории, переданному при активации документа; результат
//     изменения должен быть подтверждён признаком historyRecorded: true;
//   * устаревший снимок (другой проект/документ/вид или generation/revision)
//     не считается актуальным; снимок создаётся независимой глубоко
//     неизменяемой копией без замораживания исходной модели;
//   * кэш commandId ограничен по размеру и живёт в пределах generation
//     экземпляра guard; после смены generation/dispose очищается.
//
// Область и срок дедупликации commandId (пакет B):
//   * пространство имён — один экземпляр guard в пределах одной generation;
//   * записи сохраняются между deactivate/activate документов этой generation,
//     поэтому повтор после A → B → A не применяет команду заново;
//   * хранятся последние DEFAULT_COMMAND_DEDUP_LIMIT (или заданные
//     commandCacheLimit) успешно применённых commandId; записи НЕ
//     вытесняются: при исчерпании лимита новый commandId получает
//     unavailable/dedup-window-exhausted, а Apply не вызывается;
//   * switchGeneration()/dispose() завершают область гарантии;
//   * долговременная дедупликация между перезагрузками, процессами и
//     generation — обязанность будущего Project Core (пакет H), а не guard.
//   * за пределами указанного окна guard не обещает идемпотентность; пакет D
//     обязан обеспечить идемпотентность на стороне владельца транзакций.
//
// Владелец истории и доменные обработчики остаются в действующем редакторе
// (main.tsx/Board.tsx/model.ts) до подключения адаптера в пакете D.

import type {
  AdapterError,
  AdapterErrorCode,
  AdapterLifecycle,
  CommandId,
  CommandName,
  CommandResult,
  CommandValue,
  DeepReadonly,
  DocumentId,
  DocumentKey,
  DocumentKind,
  DocumentRef,
  DocumentRevision,
  DocumentState,
  ExecuteRequest,
  Generation,
  HistoryRequest,
  LocalId,
  ObjectKind,
  ObjectRef,
  OperationResult,
  PanelSnapshot,
  ProjectId,
  ProjectRevision,
} from './contract';

// ---------------------------------------------------------------------------
// Создание и проверка идентификаторов.
// ---------------------------------------------------------------------------

const MAX_ID_LENGTH = 128;
const ID_TOKEN = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;

function token(value: unknown, label: string): string {
  if (typeof value !== 'string') throw new Error(`${label}: ожидается строка.`);
  if (value.length === 0 || value.length > MAX_ID_LENGTH) {
    throw new Error(`${label}: недопустимая длина идентификатора.`);
  }
  if (!ID_TOKEN.test(value)) throw new Error(`${label}: недопустимые символы идентификатора.`);
  return value;
}

function counter(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${label}: ожидается целое неотрицательное число.`);
  }
  return value;
}

export function projectId(value: string): ProjectId {
  return token(value, 'projectId') as ProjectId;
}

export function documentId(value: string): DocumentId {
  return token(value, 'documentId') as DocumentId;
}

export function localId(value: string): LocalId {
  return token(value, 'localId') as LocalId;
}

/**
 * Идентификатор уже существующего объекта загруженного проекта. Старые проекты
 * содержат ID с пробелами и кириллицей (например, `QF 1`): перенумеровывать их
 * нельзя, иначе участятся ссылки проводов. Однозначность составного ключа
 * дают projectId/documentId/kind и encodeURIComponent в objectKey, поэтому здесь
 * проверяется только пригодность строки как VALUE ключа, а не её «новизна».
 */
export function existingLocalId(value: string): LocalId {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_ID_LENGTH) {
    throw new Error('localId: недопустимая длина идентификатора.');
  }
  if (/[\u0000-\u001f\u007f]/.test(value)) {
    throw new Error('localId: недопустимые символы идентификатора.');
  }
  return value as LocalId;
}

export function commandId(value: string): CommandId {
  return token(value, 'commandId') as CommandId;
}

export function generation(value: number): Generation {
  return counter(value, 'generation') as Generation;
}

export function projectRevision(value: number): ProjectRevision {
  return counter(value, 'projectRevision') as ProjectRevision;
}

export function documentRevision(value: number): DocumentRevision {
  return counter(value, 'documentRevision') as DocumentRevision;
}

// ---------------------------------------------------------------------------
// Составные ключи.
// ---------------------------------------------------------------------------

/** Строковый ключ документа для карт/реестров; projectId и documentId раздельно. */
export function documentKeyKey(key: DocumentKey): string {
  return `${encodeURIComponent(key.projectId)}/${encodeURIComponent(key.documentId)}`;
}

/** Глобально однозначный ключ объекта: projectId/documentId/kind/localId. */
export function objectKey(ref: ObjectRef): string {
  return `${documentKeyKey(ref)}/${ref.kind}/${encodeURIComponent(ref.localId)}`;
}

export function sameDocumentKey(a: DocumentKey, b: DocumentKey): boolean {
  return a.projectId === b.projectId && a.documentId === b.documentId;
}

/** Принадлежит ли ссылка на объект данному документу (та же пара ключей). */
export function objectRefInDocument(ref: ObjectRef, document: DocumentKey): boolean {
  return sameDocumentKey(ref, document);
}

export function makeObjectRef(document: DocumentKey, kind: ObjectKind, id: LocalId): ObjectRef {
  return Object.freeze({
    projectId: document.projectId,
    documentId: document.documentId,
    kind,
    localId: id,
  });
}

/**
 * Снимок актуален только при совпадении адресации (projectId, documentId,
 * kind) и всех ревизий/generation с текущим состоянием. Снимок другого
 * документа или проекта не может считаться актуальным даже при совпадающих
 * номерах ревизий.
 */
export function snapshotIsCurrent(
  snapshot: Pick<
    PanelSnapshot<unknown>,
    'projectId' | 'documentId' | 'kind' | 'generation' | 'projectRevision' | 'documentRevision'
  >,
  state: Pick<
    DocumentState,
    'projectId' | 'documentId' | 'kind' | 'generation' | 'projectRevision' | 'documentRevision'
  >,
): boolean {
  return (
    snapshot.projectId === state.projectId &&
    snapshot.documentId === state.documentId &&
    snapshot.kind === state.kind &&
    snapshot.generation === state.generation &&
    snapshot.projectRevision === state.projectRevision &&
    snapshot.documentRevision === state.documentRevision
  );
}

/**
 * Поддерживаемые данные снимка: `null`, `undefined`, строки, булевы значения,
 * конечные числа, массивы и plain-объекты (прототип `Object.prototype` или
 * `null`) с собственными перечислимыми строковыми data-свойствами. Функции,
 * символы, bigint, `NaN`/`Infinity`, Date/Map/Set/классовые экземпляры,
 * геттеры/сеттеры, символьные и неперечислимые свойства, разреженные массивы
 * и циклы не поддерживаются и отклоняются TypeError.
 *
 * Создаёт независимую рекурсивно замороженную копию для снимка. Исходный
 * объект не замораживается и может изменяться дальше; ранее созданный снимок
 * остаётся неизменным. JSON.stringify/parse не используются из-за потери
 * типов/undefined и отсутствия контроля над объектами.
 */
function cloneSnapshotData(value: unknown, seen: Set<object>): unknown {
  if (value === null) return null;
  const type = typeof value;
  if (type === 'undefined' || type === 'string' || type === 'boolean') return value;
  if (type === 'number') {
    if (!Number.isFinite(value as number)) {
      throw new TypeError('Числовые данные снимка должны быть конечными.');
    }
    return value;
  }
  if (type !== 'object') {
    throw new TypeError(`Тип данных снимка не поддерживается: ${type}.`);
  }
  const object = value as object;
  if (seen.has(object)) {
    throw new TypeError('Циклические ссылки в данных снимка недопустимы.');
  }
  seen.add(object);
  try {
    if (Array.isArray(value)) {
      if (Object.getOwnPropertySymbols(value).length > 0) {
        throw new TypeError('Символьные свойства массива снимка не поддерживаются.');
      }
      const extraKeys = Object.keys(value).filter((key) => !/^(0|[1-9]\d*)$/.test(key));
      if (extraKeys.length > 0) {
        throw new TypeError('Дополнительные свойства массива снимка не поддерживаются.');
      }
      const copy: unknown[] = [];
      for (let index = 0; index < value.length; index += 1) {
        if (!Object.prototype.hasOwnProperty.call(value, index)) {
          throw new TypeError('Разреженные массивы в снимке не поддерживаются.');
        }
        const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
        if (!descriptor || !('value' in descriptor)) {
          throw new TypeError('Свойства-аксессоры в массиве снимка не поддерживаются.');
        }
        copy.push(cloneSnapshotData(descriptor.value, seen));
      }
      return Object.freeze(copy);
    }
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) {
      throw new TypeError('Поддерживаются только plain-объекты снимка.');
    }
    if (Object.getOwnPropertySymbols(value).length > 0) {
      throw new TypeError('Символьные свойства снимка не поддерживаются.');
    }
    const copy: Record<string, unknown> = proto === null ? Object.create(null) : {};
    const record = value as Record<string, unknown>;
    for (const key of Object.keys(record)) {
      const descriptor = Object.getOwnPropertyDescriptor(record, key);
      if (!descriptor || !descriptor.enumerable || !('value' in descriptor)) {
        throw new TypeError('Поддерживаются только перечислимые data-свойства снимка.');
      }
      copy[key] = cloneSnapshotData(descriptor.value, seen);
    }
    for (const key of Reflect.ownKeys(object)) {
      if (typeof key === 'string' && !Object.prototype.propertyIsEnumerable.call(object, key)) {
        throw new TypeError('Неперечислимые свойства снимка не поддерживаются.');
      }
    }
    return Object.freeze(copy);
  } finally {
    seen.delete(object);
  }
}

/** Независимая глубоко неизменяемая копия поддерживаемых данных для снимка. */
export function createSnapshotCopy<T>(value: T): DeepReadonly<T> {
  return cloneSnapshotData(value, new Set<object>()) as DeepReadonly<T>;
}

// ---------------------------------------------------------------------------
// Каноническое сравнение аргументов команды.
// ---------------------------------------------------------------------------

/**
 * Детерминированная сериализация аргументов, не зависящая от порядка ключей
 * объекта: ключи сортируются по коду символов, свойства со значением
 * undefined опускаются (необязательное поле, заданное явно, эквивалентно
 * отсутствующему), массивы сохраняют порядок. Поддерживаются только простые
 * данные: null/undefined, строки, булевы, конечные числа, массивы без
 * дополнительных свойств и plain-объекты с перечислимыми строковыми
 * data-свойствами. Циклы, символы, bigint, функции, непростые объекты,
 * геттеры/сеттеры и нефинитные числа отклоняются TypeError.
 */
function canonicalValue(value: unknown, seen: Set<object>): string {
  if (value === null) return 'null';
  const type = typeof value;
  if (type === 'string') return JSON.stringify(value);
  if (type === 'boolean') return value === true ? 'true' : 'false';
  if (type === 'number') {
    if (!Number.isFinite(value as number)) {
      throw new TypeError('Числовые аргументы команды должны быть конечными.');
    }
    return JSON.stringify(value);
  }
  if (type === 'undefined') return 'undefined';
  if (type !== 'object') {
    throw new TypeError(`Аргументы команды должны быть сериализуемыми данными (получено: ${type}).`);
  }
  const object = value as object;
  if (seen.has(object)) {
    throw new TypeError('Циклические аргументы команды недопустимы.');
  }
  seen.add(object);
  try {
    if (Array.isArray(value)) {
      if (Object.getOwnPropertySymbols(value).length > 0) {
        throw new TypeError('Символьные свойства аргументов не поддерживаются.');
      }
      const extraKeys = Object.keys(value).filter((key) => !/^(0|[1-9]\d*)$/.test(key));
      if (extraKeys.length > 0) {
        throw new TypeError('Дополнительные свойства массива аргументов не поддерживаются.');
      }
      const items: string[] = [];
      for (let index = 0; index < value.length; index += 1) {
        if (!Object.prototype.hasOwnProperty.call(value, index)) {
          throw new TypeError('Разреженные массивы аргументов не поддерживаются.');
        }
        const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
        if (!descriptor || !('value' in descriptor)) {
          throw new TypeError('Свойства-аксессоры в аргументах не поддерживаются.');
        }
        items.push(canonicalValue(descriptor.value, seen));
      }
      return `[${items.join(',')}]`;
    }
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) {
      throw new TypeError('Аргументы команды должны состоять из простых объектов и массивов.');
    }
    if (Object.getOwnPropertySymbols(value).length > 0) {
      throw new TypeError('Символьные свойства аргументов не поддерживаются.');
    }
    const record = value as Record<string, unknown>;
    const keys: string[] = [];
    for (const key of Object.keys(record)) {
      const descriptor = Object.getOwnPropertyDescriptor(record, key);
      if (!descriptor || !descriptor.enumerable || !('value' in descriptor)) {
        throw new TypeError('Свойства-аксессоры в аргументах не поддерживаются.');
      }
      if (descriptor.value !== undefined) keys.push(key);
    }
    for (const key of Reflect.ownKeys(record)) {
      if (typeof key === 'string' && !Object.prototype.propertyIsEnumerable.call(record, key)) {
        throw new TypeError('Неперечислимые свойства аргументов не поддерживаются.');
      }
    }
    keys.sort();
    return `{${keys
      .map((key) => `${JSON.stringify(key)}:${canonicalValue(record[key], seen)}`)
      .join(',')}}`;
  } finally {
    seen.delete(object);
  }
}

/** Каноническая строка аргументов команды (порядок ключей не важен). */
export function canonicalArgs(args: unknown): string {
  return canonicalValue(args, new Set<object>());
}

// ---------------------------------------------------------------------------
// Владелец истории и операций документа.
// ---------------------------------------------------------------------------

/**
 * Порт к существующему владельцу Undo/Redo (сейчас — редактор Щитовой).
 * Реализация хранит историю сама; guard её не дублирует. Любое изменение
 * документа, выполненное через `execute`, обязано быть записано владельцем
 * истории (подтверждается `historyRecorded: true`); пакет D несёт
 * ответственность за единственный путь записи.
 */
export interface HistoryOwner {
  canUndo(): boolean;
  canRedo(): boolean;
  /** Выполнить отмену у владельца; вернуть новую documentRevision или null. */
  undo(): DocumentRevision | null;
  /** Выполнить возврат у владельца; вернуть новую documentRevision или null. */
  redo(): DocumentRevision | null;
}

export interface ActivateInput {
  readonly documentId: DocumentId;
  readonly projectRevision: ProjectRevision;
  readonly documentRevision: DocumentRevision;
  readonly history: HistoryOwner;
}

/**
 * Результат доменного применения команды. Владелец документа сам меняет
 * проект через владельца истории и возвращает новую documentRevision;
 * `historyRecorded: true` подтверждает, что изменение записано в
 * единственный журнал владельца, а не в обход него. Guard лишь фиксирует
 * ревизию.
 */
export type ApplyResult<T> =
  | {
      readonly status: 'applied';
      readonly value: T;
      readonly documentRevision?: DocumentRevision;
      readonly historyRecorded: true;
    }
  | {
      readonly status: 'unavailable' | 'forbidden' | 'cancelled';
      readonly error: AdapterError;
    };

/**
 * Применение команды. `history` передаётся явно: доменный обработчик
 * обязан использовать владельца истории, переданного при активации.
 */
export type ApplyCommand<N extends CommandName> = (
  request: ExecuteRequest<N>,
  current: DocumentState,
  history: HistoryOwner,
) => ApplyResult<CommandValue<N>>;

/** Предел по умолчанию для LRU-кэша применённых commandId в одной generation. */
export const DEFAULT_COMMAND_DEDUP_LIMIT = 256;

export interface ContractGuardOptions {
  readonly projectId: ProjectId;
  readonly generation: Generation;
  /** Положительное целое; по умолчанию DEFAULT_COMMAND_DEDUP_LIMIT. */
  readonly commandCacheLimit?: number;
  /**
   * По желанию — реестр владельца транзакций. С ним guard не ограничивает
   * число команд и не вытесняет записи; владелец сам определяет срок жизни.
   * Без него сохраняется безопасное окно DEFAULT_COMMAND_DEDUP_LIMIT.
   */
  readonly commandLedger?: AppliedCommandLedger;
}

export interface ContractGuard {
  readonly lifecycle: AdapterLifecycle;
  readonly projectId: ProjectId;
  readonly generation: Generation;
  readonly document: DocumentState | null;
  /** Диагностика: сколько записей содержит ограниченный кэш commandId. */
  readonly cachedCommands: number;

  activate(input: ActivateInput): OperationResult<DocumentState>;
  /** Владелец сообщил о новой ревизии (например, правка через UI редактора). */
  syncRevision(next: DocumentRevision): void;
  deactivate(): void;
  switchGeneration(next: Generation): Generation;
  dispose(): void;
  isCurrentGeneration(token: Generation): boolean;

  execute<N extends CommandName>(
    request: ExecuteRequest<N>,
    apply: ApplyCommand<N>,
  ): CommandResult<CommandValue<N>>;

  undo(request: HistoryRequest): CommandResult<DocumentRevision>;
  redo(request: HistoryRequest): CommandResult<DocumentRevision>;
}

const RETRYABLE_CODES: ReadonlySet<AdapterErrorCode> = new Set<AdapterErrorCode>([
  'not-attached',
  'not-active',
  'stale-generation',
  'stale-revision',
  'history-empty',
]);

function failure(code: AdapterErrorCode, message: string): AdapterError {
  return { code, message, retryable: RETRYABLE_CODES.has(code) };
}

function invalidArguments(error: unknown): AdapterError {
  const message =
    error instanceof Error && error.message.length > 0
      ? error.message
      : 'Недопустимые аргументы команды.';
  return failure('invalid-arguments', message);
}

function resolveCacheLimit(value: number | undefined): number {
  if (value === undefined) return DEFAULT_COMMAND_DEDUP_LIMIT;
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error('commandCacheLimit: ожидается положительное целое число.');
  }
  return value;
}

type IdentityCheck =
  | {
      readonly ok: false;
      readonly status: 'unavailable' | 'forbidden';
      readonly code: AdapterErrorCode;
      readonly message: string;
    }
  | {
      readonly ok: true;
      readonly state: DocumentState;
      readonly history: HistoryOwner;
    };

/**
 * Запись о применённой команде. Это не журнал истории и не копия модели:
 * только идентификатор, подпись contents и результат для идемпотентного
 * повтора. Хранится у владельца транзакций (пакет D) либо в ограниченном
 * окне самого guard (пакет B).
 */
export interface AppliedCommandEntry {
  readonly signature: string;
  readonly resultRevision: DocumentRevision;
  readonly result: CommandResult<unknown>;
}

/**
 * Порт дедупликации, принадлежит владельцу транзакций. Когда он передан,
 * guard делегирует ему учёт commandId и не накладывает собственное окно:
 * длительные сессии не блокируются, а повтор команды не применяется дважды.
 * Владелец определяет срок жизни записей (обычно до смены generation).
 */
export interface AppliedCommandLedger {
  readonly size: number;
  get(id: CommandId): AppliedCommandEntry | undefined;
  set(id: CommandId, entry: AppliedCommandEntry): void;
  clear(): void;
}

function createLimitedLedger(limit: number): AppliedCommandLedger {
  const entries = new Map<CommandId, AppliedCommandEntry>();
  return {
    get size() { return entries.size; },
    get: (id) => entries.get(id),
    set: (id, entry) => { entries.delete(id); entries.set(id, entry); },
    clear: () => { entries.clear(); },
  };
}

/**
 * Простая реализация реестра применённых команд для владельца транзакций.
 * Живёт в экземпляре владельца и очищается при смене generation/dispose;
 * не содержит ни модели, ни второго журнала Undo/Redo.
 */
export function createCommandLedger(): AppliedCommandLedger {
  const entries = new Map<CommandId, AppliedCommandEntry>();
  return {
    get size() { return entries.size; },
    get: (id) => entries.get(id),
    set: (id, entry) => { entries.set(id, entry); },
    clear: () => { entries.clear(); },
  };
}

export function createContractGuard(options: ContractGuardOptions): ContractGuard {
  const project = projectId(options.projectId);
  const cacheLimit = resolveCacheLimit(options.commandCacheLimit);
  // Делегирование: владелец транзакций отвечает за долговременную
  // идемпотентность, поэтому ограниченное окно guard не применяется.
  const delegatedLedger = options.commandLedger ?? null;
  const applied: AppliedCommandLedger = delegatedLedger ?? createLimitedLedger(cacheLimit);
  let currentGeneration = generation(options.generation);
  // Guard представляет уже присоединённый адаптер (attach/detach и состояние
  // `detached` реализует PanelAdapter в пакете D); до активации — attached.
  let lifecycle: AdapterLifecycle = 'attached';
  let active: { readonly state: DocumentState; readonly history: HistoryOwner } | null = null;
  // Факты применённых команд: commandId -> подпись и результат. Это не журнал
  // истории и не хранилище модели. Записи переживают deactivate/activate.
  // Без делегирования — ограниченное окно без вытеснения; с реестром владельца
  // транзакций лимит не действует, а срок жизни определяет владелец.

  function remember(id: CommandId, entry: AppliedCommandEntry): void {
    applied.set(id, entry);
  }

  function touch(id: CommandId, entry: AppliedCommandEntry): void {
    // Делегированный реестр сам управляет сроком жизни; в ограниченном окне
    // запись остаётся на месте при повторе — вытеснение запрещено контрактом.
    applied.set(id, entry);
  }

  function windowExhausted(): boolean {
    return delegatedLedger === null && applied.size >= cacheLimit;
  }

  function checkIdentity(document: DocumentRef): IdentityCheck {
    if (lifecycle === 'disposed') {
      return { ok: false, status: 'unavailable', code: 'disposed', message: 'Адаптер освобождён.' };
    }
    if (document.generation !== currentGeneration) {
      return { ok: false, status: 'unavailable', code: 'stale-generation', message: 'Поколение проекта устарело.' };
    }
    if (lifecycle !== 'active' || !active) {
      return { ok: false, status: 'unavailable', code: 'not-active', message: 'Документ не активирован.' };
    }
    if (active.state.generation !== currentGeneration) {
      return { ok: false, status: 'unavailable', code: 'stale-generation', message: 'Поколение проекта устарело.' };
    }
    if (
      document.projectId !== active.state.projectId ||
      document.documentId !== active.state.documentId ||
      document.kind !== active.state.kind
    ) {
      return { ok: false, status: 'forbidden', code: 'wrong-document', message: 'Ссылка относится к другому документу.' };
    }
    return { ok: true, state: active.state, history: active.history };
  }

  function commandSignature(document: DocumentRef, name: string, args: unknown): string {
    return canonicalArgs([
      'command',
      document.projectId,
      document.documentId,
      document.kind,
      document.generation,
      name,
      args,
    ]);
  }

  function historySignature(direction: 'undo' | 'redo', document: DocumentRef): string {
    return canonicalArgs([
      'history',
      direction,
      document.projectId,
      document.documentId,
      document.kind,
      document.generation,
    ]);
  }

  function conflict<T>(
    id: CommandId,
    code: AdapterErrorCode,
    message: string,
    currentRevision: DocumentRevision,
  ): CommandResult<T> {
    return { status: 'conflict', commandId: id, error: failure(code, message), currentRevision };
  }

  function execute<N extends CommandName>(
    request: ExecuteRequest<N>,
    apply: ApplyCommand<N>,
  ): CommandResult<CommandValue<N>> {
    const check = checkIdentity(request.document);
    if (!check.ok) {
      return {
        status: check.status,
        commandId: request.commandId,
        error: failure(check.code, check.message),
      };
    }

    let signature: string;
    try {
      signature = commandSignature(request.document, request.name, request.args);
    } catch (error) {
      return {
        status: 'forbidden',
        commandId: request.commandId,
        error: invalidArguments(error),
      };
    }
    const previous = applied.get(request.commandId);
    if (previous) {
      if (previous.signature !== signature) {
        return conflict(
          request.commandId,
          'command-id-reused',
          'commandId уже использован для другой команды.',
          check.state.documentRevision,
        );
      }
      if (previous.resultRevision !== check.state.documentRevision) {
        return conflict(
          request.commandId,
          'stale-revision',
          'Повтор команды относится к другой ревизии документа.',
          check.state.documentRevision,
        );
      }
      touch(request.commandId, previous);
      return previous.result as CommandResult<CommandValue<N>>;
    }

    if (windowExhausted()) {
      return {
        status: 'unavailable',
        commandId: request.commandId,
        error: failure(
          'dedup-window-exhausted',
          `Окно дедупликации commandId исчерпано (${cacheLimit}); требуется новое поколение или идемпотентность владельца транзакций.`,
        ),
      };
    }

    if (request.expectedRevision !== check.state.documentRevision) {
      return conflict(
        request.commandId,
        'stale-revision',
        'Ревизия документа изменилась.',
        check.state.documentRevision,
      );
    }

    const outcome = apply(request, check.state, check.history);
    if (outcome.status !== 'applied') {
      return {
        status: outcome.status,
        commandId: request.commandId,
        error: outcome.error,
      };
    }
    if (outcome.historyRecorded !== true) {
      return {
        status: 'unavailable',
        commandId: request.commandId,
        error: failure(
          'history-not-recorded',
          'Изменение документа не подтверждено владельцем истории.',
        ),
      };
    }

    const nextRevision = outcome.documentRevision ?? check.state.documentRevision;
    const nextState = Object.freeze({ ...check.state, documentRevision: nextRevision });
    active = { state: nextState, history: check.history };

    const result: CommandResult<CommandValue<N>> = {
      status: 'applied',
      commandId: request.commandId,
      value: outcome.value,
      documentRevision: nextRevision,
    };
    remember(request.commandId, {
      signature,
      resultRevision: nextRevision,
      result: result as CommandResult<unknown>,
    });
    return result;
  }

  function history(
    direction: 'undo' | 'redo',
    request: HistoryRequest,
  ): CommandResult<DocumentRevision> {
    const check = checkIdentity(request.document);
    if (!check.ok) {
      return {
        status: check.status,
        commandId: request.commandId,
        error: failure(check.code, check.message),
      };
    }

    const signature = historySignature(direction, request.document);
    const previous = applied.get(request.commandId);
    if (previous) {
      if (previous.signature !== signature) {
        return conflict(
          request.commandId,
          'command-id-reused',
          'commandId уже использован для другой команды.',
          check.state.documentRevision,
        );
      }
      if (previous.resultRevision !== check.state.documentRevision) {
        return conflict(
          request.commandId,
          'stale-revision',
          'Повтор команды истории относится к другой ревизии документа.',
          check.state.documentRevision,
        );
      }
      touch(request.commandId, previous);
      return previous.result as CommandResult<DocumentRevision>;
    }

    if (windowExhausted()) {
      return {
        status: 'unavailable',
        commandId: request.commandId,
        error: failure(
          'dedup-window-exhausted',
          `Окно дедупликации commandId исчерпано (${cacheLimit}); требуется новое поколение или идемпотентность владельца транзакций.`,
        ),
      };
    }

    if (request.expectedRevision !== check.state.documentRevision) {
      return conflict(
        request.commandId,
        'stale-revision',
        'Ревизия документа изменилась.',
        check.state.documentRevision,
      );
    }

    const ready = direction === 'undo' ? check.history.canUndo() : check.history.canRedo();
    if (!ready) {
      return {
        status: 'unavailable',
        commandId: request.commandId,
        error: failure('history-empty', direction === 'undo' ? 'Отменять нечего.' : 'Возвращать нечего.'),
      };
    }

    const nextRevision = direction === 'undo' ? check.history.undo() : check.history.redo();
    if (nextRevision === null) {
      return {
        status: 'unavailable',
        commandId: request.commandId,
        error: failure('history-empty', direction === 'undo' ? 'Отмена не выполнена.' : 'Возврат не выполнен.'),
      };
    }

    const nextState = Object.freeze({ ...check.state, documentRevision: nextRevision });
    active = { state: nextState, history: check.history };

    const result: CommandResult<DocumentRevision> = {
      status: 'applied',
      commandId: request.commandId,
      value: nextRevision,
      documentRevision: nextRevision,
    };
    remember(request.commandId, {
      signature,
      resultRevision: nextRevision,
      result: result as CommandResult<unknown>,
    });
    return result;
  }

  function activate(input: ActivateInput): OperationResult<DocumentState> {
    if (lifecycle === 'disposed') {
      return { status: 'unavailable', error: failure('disposed', 'Адаптер освобождён.') };
    }
    if (lifecycle === 'active') {
      return {
        status: 'unavailable',
        error: failure('already-active', 'Документ уже активен; сначала выполните deactivate.'),
      };
    }
    if (lifecycle !== 'attached') {
      return { status: 'unavailable', error: failure('not-attached', 'Адаптер не присоединён.') };
    }
    const state: DocumentState = Object.freeze({
      projectId: project,
      documentId: documentId(input.documentId),
      kind: 'panel' as DocumentKind,
      generation: currentGeneration,
      projectRevision: projectRevision(input.projectRevision),
      documentRevision: documentRevision(input.documentRevision),
    });
    active = { state, history: input.history };
    lifecycle = 'active';
    return { status: 'applied', value: state, documentRevision: state.documentRevision };
  }

  function syncRevision(next: DocumentRevision): void {
    if (lifecycle !== 'active' || !active) return;
    const revision = documentRevision(next);
    if (revision === active.state.documentRevision) return;
    active = { state: Object.freeze({ ...active.state, documentRevision: revision }), history: active.history };
  }

  function deactivate(): void {
    if (lifecycle === 'active') {
      active = null;
      lifecycle = 'attached';
    }
  }

  function switchGeneration(next: Generation): Generation {
    if (lifecycle === 'disposed') return currentGeneration;
    const nextGeneration = generation(next);
    if (nextGeneration === currentGeneration) return currentGeneration;
    currentGeneration = nextGeneration;
    active = null;
    if (lifecycle === 'active') lifecycle = 'attached';
    // Новое поколение начинает собственную область дедупликации commandId.
    applied.clear();
    return currentGeneration;
  }

  function dispose(): void {
    if (lifecycle === 'disposed') return;
    lifecycle = 'disposed';
    active = null;
    applied.clear();
  }

  function isCurrentGeneration(token: Generation): boolean {
    return token === currentGeneration;
  }

  return {
    get lifecycle() {
      return lifecycle;
    },
    get projectId() {
      return project;
    },
    get generation() {
      return currentGeneration;
    },
    get document() {
      return active ? active.state : null;
    },
    get cachedCommands() {
      return applied.size;
    },
    activate,
    syncRevision,
    deactivate,
    switchGeneration,
    dispose,
    isCurrentGeneration,
    execute,
    undo(request: HistoryRequest) {
      return history('undo', request);
    },
    redo(request: HistoryRequest) {
      return history('redo', request);
    },
  };
}
