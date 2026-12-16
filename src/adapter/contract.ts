// Alpha 8 · пакет B — типизированный контракт адаптера Щитовой.
//
// Контракт не зависит от React, DOM и транспорта: здесь нет импортов из
// react/react-dom, нет DOM-типов и сетевых/процессных каналов. Адаптер
// подключается к оболочке как отдельный модуль; рабочая Щитовая (main.tsx,
// Board.tsx, model.ts, сериализация DINPROJ) этим пакетом не изменяется.
//
// В пакете B описан только контракт и проверяемые правила адресации/ревизий
// (см. `guards.ts`). Реализация адаптера действующего редактора и подключение
// к main.tsx — отдельный пакет D. Пока контракт не подключён к продуктивной
// сборке: модуль не импортируется из main.tsx и не входит в dist/index.html.
//
// Авторитетные материалы: docs/alpha8/adapter-contract-handoff.md,
// Alpha-8/Оболочка.md, ADR-Project-Core.md, ADR-DINPROJ.md.

export const ADAPTER_CONTRACT_VERSION = 1 as const;
export type ContractVersion = typeof ADAPTER_CONTRACT_VERSION;

export const ADAPTER_KIND = 'panel' as const;
export type AdapterKind = typeof ADAPTER_KIND;

// ---------------------------------------------------------------------------
// Идентификаторы и ревизии.
// ---------------------------------------------------------------------------

declare const brand: unique symbol;
type Brand<T, B extends string> = T & { readonly [brand]: B };

/** Идентификатор проекта (здания/набора документов). Не равен documentId. */
export type ProjectId = Brand<string, 'ProjectId'>;
/** Идентификатор документа внутри проекта. Не равен projectId. */
export type DocumentId = Brand<string, 'DocumentId'>;
/** Локальный идентификатор объекта документа (device/wire/mount). */
export type LocalId = Brand<string, 'LocalId'>;
/** Идентификатор команды для идемпотентного повтора. */
export type CommandId = Brand<string, 'CommandId'>;
/** Поколение загрузки проекта (src/session.ts): растёт при смене проекта. */
export type Generation = Brand<number, 'Generation'>;
/** Ревизия записи проекта (реестр документов/проект целиком). */
export type ProjectRevision = Brand<number, 'ProjectRevision'>;
/** Ревизия содержимого одного документа. */
export type DocumentRevision = Brand<number, 'DocumentRevision'>;

/** Тип документа. Сейчас реализуется только панельный документ Щитовой. */
export type DocumentKind = 'panel';

/**
 * Рекурсивно неизменяемое представление данных проекта для снимка.
 * Поверхностный `Readonly<T>` не защищает вложенные массивы/объекты.
 */
export type DeepReadonly<T> = T extends (...args: never[]) => unknown
  ? T
  : T extends readonly (infer U)[]
    ? readonly DeepReadonly<U>[]
    : T extends object
      ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
      : T;

/** Ключ документа: projectId и documentId раздельно. */
export interface DocumentKey {
  readonly projectId: ProjectId;
  readonly documentId: DocumentId;
}

/** Ссылка на документ вместе с generation, к которому она относится. */
export interface DocumentRef extends DocumentKey {
  readonly kind: DocumentKind;
  readonly generation: Generation;
}

/** Полное состояние адресации активного документа. */
export interface DocumentState extends DocumentRef {
  readonly projectRevision: ProjectRevision;
  readonly documentRevision: DocumentRevision;
}

/** Вид доменного объекта, на который может ссылаться выбор/команда. */
export type ObjectKind = 'device' | 'wire' | 'mount';

/**
 * Ключ объекта: projectId, documentId, kind, localId. Глобальная коллизия
 * двух проектов с одинаковыми localId исключена составным ключом, а не
 * глобальной таблицей идентификаторов.
 */
export interface ObjectRef extends DocumentKey {
  readonly kind: ObjectKind;
  readonly localId: LocalId;
}

// ---------------------------------------------------------------------------
// Геометрия и вид (без DOM-типов).
// ---------------------------------------------------------------------------

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface ViewState {
  readonly zoom: number;
  readonly x: number;
  readonly y: number;
}

export interface AdapterBounds {
  readonly width: number;
  readonly height: number;
}

/**
 * Запрос изменения viewport. `bounds` — доступная документу область за
 * вычетом доков оболочки; `scale` — системный масштаб DPI. Координаты
 * устройств при этом не меняются.
 */
export interface ResizeRequest {
  /** Документ, к которому относится запрос; generation проверяется адаптером. */
  readonly document: DocumentRef;
  readonly bounds: AdapterBounds;
  readonly scale: number;
}

export interface ViewportInfo {
  readonly bounds: AdapterBounds;
  readonly scale: number;
}// ---------------------------------------------------------------------------
// Выбор и события.
// ---------------------------------------------------------------------------

export type PanelSelection = ObjectRef | null;

/** Источник выбора; нужен, чтобы дерево → холст → дерево не зациклились. */
export type SelectionOrigin = 'tree' | 'canvas' | 'inspector' | 'command' | 'host';

export type AdapterLifecycle = 'detached' | 'attached' | 'active' | 'disposed';

// ---------------------------------------------------------------------------
// Ошибки и результаты.
// ---------------------------------------------------------------------------

export type AdapterErrorCode =
  | 'not-attached'
  | 'not-active'
  | 'already-active'
  | 'disposed'
  | 'stale-generation'
  | 'stale-revision'
  | 'wrong-document'
  | 'command-id-reused'
  | 'dedup-window-exhausted'
  | 'invalid-arguments'
  | 'history-empty'
  | 'history-not-recorded'
  | 'invalid-id'
  | 'not-available'
  | 'forbidden'
  | 'cancelled';

export interface AdapterError {
  readonly code: AdapterErrorCode;
  readonly message: string;
  readonly retryable: boolean;
}

export type OutcomeStatus = 'applied' | 'unavailable' | 'forbidden' | 'cancelled' | 'conflict';

/** Результат операции контракта: различает пять исходов. */
export type OperationResult<T> =
  | {
      readonly status: 'applied';
      readonly value: T;
      readonly documentRevision?: DocumentRevision;
    }
  | {
      readonly status: 'unavailable' | 'forbidden' | 'cancelled';
      readonly error: AdapterError;
    }
  | {
      readonly status: 'conflict';
      readonly error: AdapterError;
      readonly currentRevision?: DocumentRevision;
    };

/**
 * Результат команды. Повтор с тем же commandId возвращает сохранённый
 * результат `applied` и не вызывает владельца документа повторно.
 */
export type CommandResult<T = undefined> =
  | {
      readonly status: 'applied';
      readonly commandId: CommandId;
      readonly value: T;
      readonly documentRevision: DocumentRevision;
    }
  | {
      readonly status: 'unavailable' | 'forbidden' | 'cancelled';
      readonly commandId: CommandId;
      readonly error: AdapterError;
    }
  | {
      readonly status: 'conflict';
      readonly commandId: CommandId;
      readonly error: AdapterError;
      readonly currentRevision: DocumentRevision;
    };

// ---------------------------------------------------------------------------
// Команды (типизированный регистр).
// ---------------------------------------------------------------------------

export type ContactSide = 'top' | 'bottom';

/** Локальный конец провода; domain ID устройства — LocalId, не имя. */
export interface DeviceEndpoint {
  readonly device: LocalId;
  readonly side: ContactSide;
  readonly pole: number;
  readonly contactId?: string;
}

/**
 * Начальный регистр команд контракта. Аргументы и результаты описаны
 * структурно и не импортируют model.ts. Отображение на действующие
 * обработчики main.tsx — задача адаптера (пакет D).
 */
export interface PanelCommandMap {
  readonly 'device.add': {
    readonly args: { readonly modelId: string; readonly position?: Point; readonly layerId?: LocalId };
    readonly result: { readonly id: LocalId };
  };
  readonly 'device.move': {
    readonly args: { readonly ids: readonly LocalId[]; readonly delta: Point };
    readonly result: { readonly ids: readonly LocalId[] };
  };
  readonly 'device.remove': {
    readonly args: { readonly ids: readonly LocalId[] };
    readonly result: { readonly ids: readonly LocalId[] };
  };
  readonly 'wire.add': {
    readonly args: { readonly from: DeviceEndpoint; readonly to: DeviceEndpoint };
    readonly result: { readonly id: LocalId };
  };
  readonly 'wire.remove': {
    readonly args: { readonly ids: readonly LocalId[] };
    readonly result: { readonly ids: readonly LocalId[] };
  };
}

export type CommandName = keyof PanelCommandMap;

export type CommandArgs<N extends CommandName = CommandName> = PanelCommandMap[N]['args'];

export type CommandValue<N extends CommandName = CommandName> = PanelCommandMap[N]['result'];

export interface ExecuteRequest<N extends CommandName = CommandName> {
  readonly commandId: CommandId;
  readonly name: N;
  readonly args: CommandArgs<N>;
  readonly document: DocumentRef;
  readonly expectedRevision: DocumentRevision;
}

/** Запрос выбора: несёт generation через документ, к которому относится выбор. */
export interface SelectionRequest {
  readonly document: DocumentRef;
  readonly ref: ObjectRef | null;
  readonly origin: SelectionOrigin;
}

/** Команда истории. Undo/Redo остаются у владельца документа. */
export interface HistoryRequest {
  readonly commandId: CommandId;
  readonly document: DocumentRef;
  readonly expectedRevision: DocumentRevision;
}

// ---------------------------------------------------------------------------
// Снимок и описание.
// ---------------------------------------------------------------------------

/**
 * Согласованный снимок документа. `project` — только представление для
 * чтения (`DeepReadonly`, независимая копия создаётся `createSnapshotCopy`);
 * существующий формат DINPROJ/JSON v4 не меняется. Устаревший снимок
 * (другой проект/документ/вид или generation/revision) не должен сбрасывать
 * признак правок.
 */
export interface PanelSnapshot<TProject = unknown> {
  readonly projectId: ProjectId;
  readonly documentId: DocumentId;
  readonly kind: DocumentKind;
  readonly generation: Generation;
  readonly projectRevision: ProjectRevision;
  readonly documentRevision: DocumentRevision;
  readonly project: DeepReadonly<TProject>;
}

export interface TreeNode {
  readonly id: string;
  readonly label: string;
  /**
   * `building` и `board` — узлы реестра документов (дерево проекта),
   * `document` — группы содержимого активного щита.
   */
  readonly kind: 'project' | 'building' | 'board' | 'document' | ObjectKind;
  readonly children?: readonly TreeNode[];
}

export interface CommandDescriptor {
  readonly name: CommandName;
  readonly title: string;
  readonly enabled: boolean;
  readonly reason?: string;
}

/**
 * Описание панели. Содержимое (каталог, инспектор) панель рисует сама;
 * оболочка не копирует список моделей.
 */
export interface PanelDescriptor {
  readonly id: string;
  readonly title: string;
  readonly available: boolean;
  readonly ownsContent: true;
}

export interface AdapterStatus {
  readonly state: 'ready' | 'busy' | 'blocked';
  readonly message: string;
}

export interface AdapterDescription {
  readonly adapter: AdapterKind;
  readonly contractVersion: ContractVersion;
  readonly lifecycle: AdapterLifecycle;
  readonly projectId: ProjectId | null;
  readonly generation: Generation | null;
  readonly document: DocumentState | null;
  readonly tree: readonly TreeNode[];
  readonly commands: readonly CommandDescriptor[];
  readonly panels: readonly PanelDescriptor[];
  readonly status: AdapterStatus;
}

// ---------------------------------------------------------------------------
// Хост (ограниченный контейнер без DOM/транспорта).
// ---------------------------------------------------------------------------

export interface CatalogModelView {
  readonly id: string;
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly prefix: string;
}

/** Доступ к общему каталогу только на чтение; копировать его в оболочку нельзя. */
export interface CatalogReader {
  getModel(id: string): CatalogModelView | null;
}

export interface AdapterHost {
  readonly contractVersion: ContractVersion;
  readonly catalog: CatalogReader;
  /** Регистрация команд в единственном реестре оболочки; возвращает снятие. */
  registerCommands(commands: readonly CommandDescriptor[]): AdapterUnsubscribe;
  /** Публикация события после фиксации изменения, не до неё. */
  publish(event: AdapterEvent): void;
}

export interface AttachContext {
  readonly projectId: ProjectId;
  readonly documentId: DocumentId;
  readonly generation: Generation;
  readonly projectRevision: ProjectRevision;
  readonly documentRevision: DocumentRevision;
}

export interface AttachedInfo {
  readonly lifecycle: 'attached';
  readonly projectId: ProjectId;
  readonly generation: Generation;
}

export interface ActivatedDocument {
  readonly lifecycle: 'active';
  readonly document: DocumentState;
  readonly view: ViewState;
}

export interface DeactivateOptions {
  /** Подтверждение потери незаписанных изменений при деактивации. */
  readonly discardChanges?: boolean;
}

export interface DeactivatedInfo {
  readonly dirty: boolean;
  readonly discarded: boolean;
}

// ---------------------------------------------------------------------------
// События.
// ---------------------------------------------------------------------------

export interface AttachedEvent {
  readonly type: 'attached';
  readonly projectId: ProjectId;
  readonly generation: Generation;
}

export interface ActivatedEvent {
  readonly type: 'activated';
  readonly document: DocumentRef;
  readonly documentRevision: DocumentRevision;
}

export interface DeactivatedEvent {
  readonly type: 'deactivated';
  readonly document: DocumentRef;
}

export interface DocumentChangedEvent {
  readonly type: 'documentChanged';
  readonly document: DocumentRef;
  readonly documentRevision: DocumentRevision;
  readonly commandId?: CommandId;
}

export interface SelectionChangedEvent {
  readonly type: 'selectionChanged';
  readonly document: DocumentRef;
  readonly selection: PanelSelection;
  readonly origin: SelectionOrigin;
}

export interface SnapshotEvent {
  readonly type: 'snapshot';
  readonly document: DocumentRef;
  readonly documentRevision: DocumentRevision;
}

export interface ResizedEvent {
  readonly type: 'resized';
  readonly generation: Generation;
  readonly bounds: AdapterBounds;
  readonly scale: number;
}

export interface DisposedEvent {
  readonly type: 'disposed';
  readonly projectId: ProjectId | null;
  readonly generation: Generation | null;
}

export type AdapterEvent =
  | AttachedEvent
  | ActivatedEvent
  | DeactivatedEvent
  | DocumentChangedEvent
  | SelectionChangedEvent
  | SnapshotEvent
  | ResizedEvent
  | DisposedEvent;

export type AdapterEventListener = (event: AdapterEvent) => void;
export type AdapterUnsubscribe = () => void;

// ---------------------------------------------------------------------------
// Типизированные запросы и интерфейс адаптера.
// ---------------------------------------------------------------------------

/** Запросы только на чтение: описание и согласованный снимок. */
export interface PanelQueries<TProject = unknown> {
  describe(): Promise<OperationResult<AdapterDescription>>;
  snapshot(): Promise<OperationResult<PanelSnapshot<TProject>>>;
}

/**
 * Контракт адаптера Щитовой для общей оболочки.
 *
 * Undo/Redo не имеют собственного журнала в контракте: `undo`/`redo`
 * делегируют владельцу документа (сейчас — действующему редактору) и
 * возвращают его результат и новую documentRevision.
 *
 * `commandId` идентифицирует команду в пределах generation и поколения
 * экземпляра адаптера. Повтор идентичной команды (имя, документ, цель,
 * канонические аргументы) возвращает сохранённый результат без повторного
 * изменения документа; иное содержимое под тем же `commandId` отклоняется
 * конфликтом `command-id-reused`. Окно дедупликации ограничено; при его
 * исчерпании новые `commandId` отклоняются `dedup-window-exhausted`, а не
 * вытесняются с риском повторного применения. Долговременная дедупликация
 * между процессами/перезагрузками — гарантия будущего Project Core.
 */
export interface PanelAdapter<TProject = unknown> extends PanelQueries<TProject> {
  readonly contractVersion: ContractVersion;

  attach(host: AdapterHost, context: AttachContext): Promise<OperationResult<AttachedInfo>>;
  activate(snapshot: PanelSnapshot<TProject>, view?: ViewState): Promise<OperationResult<ActivatedDocument>>;
  select(request: SelectionRequest): OperationResult<PanelSelection>;
  execute<N extends CommandName>(request: ExecuteRequest<N>): Promise<CommandResult<CommandValue<N>>>;
  undo(request: HistoryRequest): Promise<CommandResult<DocumentRevision>>;
  redo(request: HistoryRequest): Promise<CommandResult<DocumentRevision>>;
  resize(request: ResizeRequest): OperationResult<ViewportInfo>;
  deactivate(options?: DeactivateOptions): Promise<OperationResult<DeactivatedInfo>>;
  dispose(): Promise<OperationResult<void>>;
  subscribe(listener: AdapterEventListener): AdapterUnsubscribe;
}
