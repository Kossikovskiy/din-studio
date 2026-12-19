// ALPHA8-J · единая библиотека оборудования DIN Studio.
// Контракт слоя данных: сущности, представления, экземпляры и исправления.
// Модуль не содержит данных каталога и не зависит от интерфейса.

/** Стабильный идентификатор изделия. Совпадает с ID модели редактора Щитовой. */
export type LibraryId = string;

export const LIBRARY_FORMAT = 'din-studio-equipment-library' as const;
/** Версия контракта библиотеки. Не совпадает с ревизией содержимого и с
 *  версией формата проекта (ALPHA8-J2-B). */
export const LIBRARY_VERSION = 3 as const;

/** Все поддерживаемые representation-виды. Отсутствующие не блокируют изделие. */
export type RepresentationKind =
  | 'panel-mount'   // монтажный вид в щите (существующая SVG-графика)
  | 'ugo'           // условное графическое обозначение
  | 'building-plan' // представление на плане здания
  | 'model-3d'      // 3D-модель
  | 'single-line'   // однолинейная схема
  | 'multi-line'    // многолинейная схема
  | 'contact'       // контактная модель для расключения
  | 'bom';          // позиция спецификации

export const REPRESENTATION_KINDS: readonly RepresentationKind[] = [
  'panel-mount', 'ugo', 'building-plan', 'model-3d',
  'single-line', 'multi-line', 'contact', 'bom',
];

export interface EntityRef {
  readonly id: LibraryId;
  readonly name: string;
}

export type SourceKind = 'manufacturer' | 'catalog' | 'cad' | 'project' | 'unknown';

export interface SourceRef {
  readonly kind: SourceKind;
  readonly title?: string;
  readonly url?: string;
  readonly license?: string;
}

/** Технические характеристики: открытая структура без выдуманных полей. */
export interface TechnicalData {
  readonly parameters?: string;
  readonly attributes: Readonly<Record<string, string>>;
  readonly extra: Readonly<Record<string, unknown>>;
}

/** Монтажные характеристики и габариты в миллиметрах. */
export interface MountingData {
  readonly width: number;
  readonly height: number;
  readonly prefix: string;
  readonly graphic: boolean;
  readonly din: boolean;
  readonly artwork?: {
    readonly x: number; readonly y: number;
    readonly width: number; readonly height: number;
    readonly image: string;
  };
}

export type ContactSide = 'top' | 'bottom';

export interface ElectricalContact {
  readonly id: string;
  readonly name: string;
  readonly side: ContactSide;
  readonly x: number;
  readonly y: number;
  readonly role?: 'input' | 'output' | 'bidirectional';
  readonly maxSection?: number;
}

export interface Representation {
  readonly kind: RepresentationKind;
  readonly available: boolean;
  readonly reason?: string;
  readonly artwork?: MountingData['artwork'];
  readonly contacts?: readonly ElectricalContact[];
}

/** Данные спецификации: артикул и принадлежность, без неподтверждённых SKU. */
export interface BomData {
  readonly sku: string;
  readonly label: string;
  readonly category: string;
  readonly manufacturerId: LibraryId;
  readonly seriesId: LibraryId;
  readonly unit: 'шт';
  readonly compatibleSku: readonly string[];
}

/** current — исходные модели, legacy — архивные, generated — параметрические
 *  модели каталога клемм, embedded — модели встроенного приватного пакета
 *  фигур (без customId), custom — пользовательские фигуры проекта. */
export type RecordStatus = 'current' | 'legacy' | 'generated' | 'embedded' | 'custom';

/** Каноническая запись изделия общей библиотеки. */
export interface LibraryRecord {
  readonly id: LibraryId;
  readonly legacyIds: readonly LibraryId[];
  readonly version: typeof LIBRARY_VERSION;
  /** Порядковый номер подтверждённых исправлений записи (AUD-0003), не хеш. */
  readonly revision: number;
  /** Детерминированная ревизия содержимого записи: меняется только при
   *  изменении самой записи и одинаковa между запусками (REV-J2A-008). */
  readonly contentRevision: string;
  readonly status: RecordStatus;
  readonly manufacturer: EntityRef;
  readonly series: EntityRef;
  readonly category: EntityRef;
  readonly type: EntityRef;
  readonly name: string;
  readonly code: string;
  readonly technical: TechnicalData;
  readonly mounting: MountingData;
  readonly contacts: readonly ElectricalContact[];
  readonly representations: readonly Representation[];
  readonly bom: BomData;
  readonly sources: readonly SourceRef[];
  readonly variants: readonly LibraryId[];
  readonly familyId?: LibraryId;
}

/** Индекс общей библиотеки — один на приложение, не копируется в проекты. */
export interface LibraryIndex {
  readonly format: typeof LIBRARY_FORMAT;
  readonly version: typeof LIBRARY_VERSION;
  readonly revision: string;
  readonly manufacturers: readonly EntityRef[];
  readonly series: readonly EntityRef[];
  readonly categories: readonly EntityRef[];
  readonly records: readonly LibraryRecord[];
  readonly appliedPatches: readonly string[];
}

/** Параметры проекта, хранимые в экземпляре; модель остаётся общей. */
export interface ProjectOverride {
  readonly x: number;
  readonly y: number;
  readonly label: string;
  readonly notes: string;
  readonly layerId?: string;
  readonly frame?: unknown;
  readonly bus?: unknown;
  readonly cross?: unknown;
  readonly terminalExtras?: unknown;
  readonly terminalPorts?: unknown;
  readonly mountId?: string;
}

/** Минимальный снимок для автономного открытия без библиотеки. */
export interface InstanceSnapshot {
  readonly name: string;
  readonly code: string;
  readonly category: string;
  readonly width: number;
  readonly height: number;
  readonly prefix?: string;
  readonly graphic?: boolean;
  readonly din?: boolean;
  /** Эффективные контакты переопределений bus/cross/terminalPorts. */
  readonly contacts?: readonly ElectricalContact[];
  /** Монтажная графика (data-URL) для отрисовки без библиотеки. */
  readonly artwork?: MountingData['artwork'];
}

/** Экземпляр изделия в проекте/щите/модуле: ссылка + свои параметры.
 *  ALPHA8-J2-B: `modelRevision` — детерминированная ревизия содержимого модели,
 *  а не порядковый номер исправлений. Ревизия общего индекса здесь больше не
 *  дублируется: она принадлежит индексу, а не экземпляру. */
export interface EquipmentInstance {
  readonly instanceId: string;
  readonly modelId: LibraryId;
  readonly modelVersion: typeof LIBRARY_VERSION;
  /** `contentRevision` модели, на которой зафиксирован экземпляр. */
  readonly modelRevision: string;
  readonly overrides: ProjectOverride;
  readonly snapshot: InstanceSnapshot;
}

/** Состояние экземпляра относительно установленной библиотеки (J2-B §10). */
export type InstanceResolutionState =
  | 'current'   // запись найдена, ревизия совпадает
  | 'changed'   // модель изменилась; экземпляр остаётся на своей ревизии
  | 'missing'   // записи нет; используется снимок проекта
  | 'archived'  // запись переведена в архив
  | 'replaced'  // прежний ID связан с действующей записью через legacyIds
  | 'custom'    // пользовательская фигура проекта
  | 'ambiguous'; // артикул совпадает с несколькими записями

export type MissingPolicy = 'placeholder' | 'snapshot' | 'reject';

export interface ResolutionOutcome {
  readonly kind: 'resolved' | 'changed' | 'missing';
  /** Расширенное состояние J2-B: archived/replaced/custom/ambiguous. */
  readonly state: InstanceResolutionState;
  readonly modelId: LibraryId;
  readonly record?: LibraryRecord;
  readonly overrides: ProjectOverride;
  readonly snapshot: InstanceSnapshot;
  readonly warnings: readonly string[];
}

export type PatchPath =
  | 'name' | 'code' | 'category'
  | 'technical.parameters'
  | `technical.attributes.${string}`
  | 'mounting.width' | 'mounting.height'
  | 'contacts' | 'sources';

/** Исправление по результатам аудита: применяются только подтверждённые записи с источником. */
export interface LibraryPatch {
  readonly id: string;
  readonly reason: string;
  readonly source: string;
  readonly modelId: LibraryId;
  readonly verified: boolean;
  readonly changes: readonly { readonly path: PatchPath; readonly value: unknown }[];
  /** Ожидаемая ревизия записи; несовпадение — конфликт, а не применение. */
  readonly expectedRevision?: number;
}

export type PatchStatus =
  | 'applied' | 'pending' | 'rejected' | 'conflict' | 'invalid' | 'missing';

export interface PatchOutcome {
  readonly id: string;
  readonly status: PatchStatus;
  readonly reason?: string;
}

/** `pending` сохраняет прежний контракт (все неприменённые патчи);
 *  `outcomes` даёт явный результат по каждому патчу. */
export interface PatchResult {
  readonly index: LibraryIndex;
  readonly applied: readonly string[];
  readonly pending: readonly LibraryPatch[];
  readonly outcomes: readonly PatchOutcome[];
}

/** Явная обработка неоднозначности бренд + артикул. */
export interface SkuLookup {
  readonly code: string;
  readonly brand?: string;
  readonly records: readonly LibraryRecord[];
  readonly ambiguous: boolean;
  readonly record?: LibraryRecord;
}
