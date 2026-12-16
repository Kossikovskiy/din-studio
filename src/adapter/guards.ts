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
//     generation и documentRevision; повтор commandId не применяет операцию
//     второй раз и не вызывает владельца документа повторно;
//   * собственного журнала Undo/Redo здесь нет — вызовы делегируются
//     владельцу истории, переданному при активации документа;
//   * устаревший снимок (другая generation/revision) не считается актуальным.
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
  DocumentId,
  DocumentKey,
  DocumentRef,
  DocumentKind,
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
 * Снимок актуален и может снять признак правок только при совпадении
 * generation, projectRevision и documentRevision с текущим состоянием.
 */
export function snapshotIsCurrent(
  snapshot: Pick<PanelSnapshot<unknown>, 'generation' | 'projectRevision' | 'documentRevision'>,
  state: Pick<DocumentState, 'generation' | 'projectRevision' | 'documentRevision'>,
): boolean {
  return (
    snapshot.generation === state.generation &&
    snapshot.projectRevision === state.projectRevision &&
    snapshot.documentRevision === state.documentRevision
  );
}

// ---------------------------------------------------------------------------
// Владелец истории и операций документа.
// ---------------------------------------------------------------------------

/**
 * Порт к существующему владельцу Undo/Redo (сейчас — редактор Щитовой).
 * Реализация хранит историю сама; guard её не дублирует.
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
 * проект и возвращает новую documentRevision; guard лишь фиксирует её.
 */
export type ApplyResult<T> =
  | {
      readonly status: 'applied';
      readonly value: T;
      readonly documentRevision?: DocumentRevision;
    }
  | {
      readonly status: 'unavailable' | 'forbidden' | 'cancelled';
      readonly error: AdapterError;
    };

export interface ContractGuardOptions {
  readonly projectId: ProjectId;
  readonly generation: Generation;
}

export interface ContractGuard {
  readonly lifecycle: AdapterLifecycle;
  readonly projectId: ProjectId;
  readonly generation: Generation;
  readonly document: DocumentState | null;

  activate(input: ActivateInput): OperationResult<DocumentState>;
  deactivate(): void;
  switchGeneration(next: Generation): Generation;
  dispose(): void;
  isCurrentGeneration(token: Generation): boolean;

  execute<N extends CommandName>(
    request: ExecuteRequest<N>,
    apply: (request: ExecuteRequest<N>, current: DocumentState) => ApplyResult<CommandValue<N>>,
  ): CommandResult<CommandValue<N>>;

  undo(request: HistoryRequest): CommandResult<DocumentRevision>;
  redo(request: HistoryRequest): CommandResult<DocumentRevision>;
}

function failure(code: AdapterErrorCode, message: string): AdapterError {
  return { code, message, retryable: code === 'not-active' || code === 'stale-generation' };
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

export function createContractGuard(options: ContractGuardOptions): ContractGuard {
  const project = projectId(options.projectId);
  let currentGeneration = generation(options.generation);
  let lifecycle: AdapterLifecycle = 'attached';
  let active: { readonly state: DocumentState; readonly history: HistoryOwner } | null = null;
  // Только факты применённых команд: commandId -> сигнатура и результат.
  // Это не журнал истории и не хранилище модели.
  const applied = new Map<CommandId, { readonly signature: string; readonly result: CommandResult<unknown> }>();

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

  function commandSignature(document: DocumentRef, name: string): string {
    return `command\u0000${document.projectId}\u0000${document.documentId}\u0000${document.kind}\u0000${name}`;
  }

  function historySignature(direction: 'undo' | 'redo', document: DocumentRef): string {
    return `history\u0000${direction}\u0000${document.projectId}\u0000${document.documentId}\u0000${document.kind}`;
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
    apply: (request: ExecuteRequest<N>, current: DocumentState) => ApplyResult<CommandValue<N>>,
  ): CommandResult<CommandValue<N>> {
    const check = checkIdentity(request.document);
    if (!check.ok) {
      return {
        status: check.status,
        commandId: request.commandId,
        error: failure(check.code, check.message),
      };
    }

    const signature = commandSignature(request.document, request.name);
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
      return previous.result as CommandResult<CommandValue<N>>;
    }

    if (request.expectedRevision !== check.state.documentRevision) {
      return conflict(
        request.commandId,
        'stale-revision',
        'Ревизия документа изменилась.',
        check.state.documentRevision,
      );
    }

    const outcome = apply(request, check.state);
    if (outcome.status !== 'applied') {
      return {
        status: outcome.status,
        commandId: request.commandId,
        error: outcome.error,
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
    applied.set(request.commandId, { signature, result: result as CommandResult<unknown> });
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
      return previous.result as CommandResult<DocumentRevision>;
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
    applied.set(request.commandId, { signature, result: result as CommandResult<unknown> });
    return result;
  }

  function activate(input: ActivateInput): OperationResult<DocumentState> {
    if (lifecycle === 'disposed') {
      return { status: 'unavailable', error: failure('disposed', 'Адаптер освобождён.') };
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

  function deactivate(): void {
    if (lifecycle === 'active') {
      active = null;
      lifecycle = 'attached';
    }
  }

  function switchGeneration(next: Generation): Generation {
    currentGeneration = generation(next);
    active = null;
    if (lifecycle === 'active') lifecycle = 'attached';
    // Новый проект не должен принимать повторы команд прежнего поколения.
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
    activate,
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
