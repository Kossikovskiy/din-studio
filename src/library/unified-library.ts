// ALPHA8-J · единая библиотека оборудования.
// Надстройка над единственным работающим каталогом Щитовой (src/model.ts):
// данные не дублируются, создаются сущности, представления, экземпляры и
// механизм подтверждённых исправлений. Редактор продолжает использовать
// editor.catalog; новые модули используют индекс этой библиотеки.

import equipmentLibrary from '../equipment-library.json';
import * as editor from '../model';
import * as contract from './types';
import { contentRevision } from '../shared/canonical';
import type {
  BomData, ElectricalContact, EntityRef, EquipmentInstance, InstanceResolutionState,
  InstanceSnapshot, LibraryIndex, LibraryPatch, LibraryRecord, MissingPolicy, MountingData,
  PatchOutcome, PatchResult, PatchStatus, ProjectOverride, Representation, ResolutionOutcome,
  SkuLookup, SourceRef, TechnicalData,
} from './types';

/**
 * Версия контракта библиотеки (формат записи), версия формата проекта и
 * ревизия содержимого — разные величины (J2-B §9). Здесь остаётся только
 * контракт; ревизия индекса вычисляется из содержимого, а runtime-токен
 * инвалидации — `editor.catalogRevision()`.
 */
export const LIBRARY_CONTRACT_VERSION = contract.LIBRARY_VERSION;

const normalizeId = (id: string): string => String(id || '').replace(/^glaydino-/, 'visio-');
const text = (value: unknown, fallback = ''): string =>
  typeof value === 'string' ? value : fallback;
const finite = (value: unknown, fallback = 0): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;
const slug = (value: string): string => {
  const s = String(value || '').toLowerCase().trim()
    .replace(/[^a-z0-9а-яё]+/gi, '-').replace(/^-+|-+$/g, '');
  return s || 'unknown';
};
const entity = (id: string, name: string): EntityRef => ({ id: slug(id), name: name || id });
const byName = (a: EntityRef, b: EntityRef) => a.name.localeCompare(b.name, 'ru');
const uniqueEntities = (items: readonly EntityRef[]): EntityRef[] =>
  Array.from(new Map(items.map(e => [e.id, e])).values()).sort(byName);

/** Изоляция экземпляров: вложенные структуры не делятся с устройством,
 *  другими экземплярами или сериализованной формой (REV-J-001).
 *  REV-J1F-001: нативный DataCloneError не выходит за публичную границу —
 *  несериализуемые значения заменяются диагностируемой ошибкой контракта. */
function clone<T>(value: T, context = 'overrides/snapshot оборудования'): T {
  if (value === undefined || value === null) return value;
  try {
    if (typeof structuredClone === 'function') return structuredClone(value);
    return JSON.parse(JSON.stringify(value)) as T;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`Несериализуемое значение в ${context}: ${detail}. `
      + 'Допустимы только данные JSON: числа, строки, булевы значения, массивы и объекты без функций и DOM-узлов.');
  }
}

function toContacts(list: readonly editor.Contact[]): ElectricalContact[] {
  const perSide: Record<'top' | 'bottom', number> = { top: 0, bottom: 0 };
  return list.map(c => {
    const side: 'top' | 'bottom' = c.side === 'top' ? 'top' : 'bottom';
    const id = c.id ?? `${side}:${perSide[side]++}`;
    return {
      id, name: c.name, side, x: finite(c.x), y: finite(c.y),
      ...(c.role ? { role: c.role } : {}),
      ...(typeof c.maxSection === 'number' ? { maxSection: c.maxSection } : {}),
    };
  });
}

function toSources(model: editor.Model, attributes: Record<string, string>): SourceRef[] {
  const result: SourceRef[] = [];
  if (model.source) {
    result.push(/^https?:\/\//i.test(model.source)
      ? { kind: 'catalog', url: model.source, title: model.source }
      : { kind: 'unknown', title: model.source });
  }
  const dimension = attributes['Источник размеров'];
  if (dimension && dimension !== model.source) result.push({ kind: 'catalog', title: dimension });
  const license = attributes['Права визуала'];
  if (license) result.push({ kind: 'cad', title: 'Права визуала', license });
  if (!result.length) result.push({ kind: 'unknown', title: 'Источник не указан в записи каталога' });
  return result;
}

function toRepresentations(model: editor.Model, contacts: readonly ElectricalContact[]): Representation[] {
  const artwork = model.artwork
    ? { x: finite(model.artwork.x), y: finite(model.artwork.y), width: finite(model.artwork.width),
        height: finite(model.artwork.height), image: model.artwork.image }
    : undefined;
  return contract.REPRESENTATION_KINDS.map(kind => {
    if (kind === 'panel-mount') return { kind, available: !!artwork,
      ...(artwork ? { artwork } : { reason: 'Монтажная графика отсутствует' }) };
    if (kind === 'contact') return { kind, available: contacts.length > 0,
      ...(contacts.length ? { contacts } : { reason: 'Контакты не заданы' }) };
    if (kind === 'bom') return { kind, available: true };
    return { kind, available: false, reason: 'Представление не предоставлено в Alpha 8' };
  });
}

function toRecord(model: editor.Model, status: LibraryRecord['status']): LibraryRecord {
  const contacts = toContacts(model.contacts || []);
  const attributes: Record<string, string> = { ...(model.attributes ?? {}) };
  const extra: Record<string, unknown> = {};
  if (model.basic?.poles !== undefined) extra.poles = model.basic.poles;
  if (model.basic?.cap) extra.cap = model.basic.cap;
  if (model.basic?.bar) extra.bar = model.basic.bar;
  if (model.variantName) extra.variantName = model.variantName;
  const technical: TechnicalData = {
    attributes,
    extra,
    ...(model.parameters ? { parameters: model.parameters } : {}),
  };
  const mounting: MountingData = {
    width: finite(model.width), height: finite(model.height), prefix: text(model.prefix, 'X'),
    graphic: model.graphic === true, din: model.din === true,
    ...(model.artwork ? { artwork: {
      x: finite(model.artwork.x), y: finite(model.artwork.y),
      width: finite(model.artwork.width), height: finite(model.artwork.height),
      image: model.artwork.image,
    } } : {}),
  };
  const manufacturer = entity(editor.catalogBrand(model), editor.catalogBrand(model));
  const series = entity(model.series || 'Без серии', model.series || 'Без серии');
  const categoryName = model.category || 'Прочее';
  const typeName = editor.catalogType(model);
  const skuRecord = editor.terminalSkuRecord(model);
  const bom: BomData = {
    sku: model.code || '', label: model.name, category: categoryName,
    manufacturerId: manufacturer.id, seriesId: series.id, unit: 'шт',
    compatibleSku: [...(skuRecord?.compatible ?? [])],
  };
  // Канонический ID не дублируется в legacyIds: он уже является id записи (REV-J-007).
  const aliases = new Set<string>();
  if (model.id.startsWith('visio-')) aliases.add('glaydino-' + model.id.slice('visio-'.length));
  const rawId = [...equipmentLibrary.models, ...equipmentLibrary.legacyModels]
    .find(item => normalizeId(item.id) === model.id)?.id;
  if (rawId && rawId !== model.id) aliases.add(rawId);
  const base: Omit<LibraryRecord, 'contentRevision'> = {
    id: model.id, legacyIds: [...aliases], version: contract.LIBRARY_VERSION,
    revision: 1, status,
    manufacturer, series, category: entity(categoryName, categoryName),
    type: entity(typeName, typeName), name: model.name, code: model.code,
    technical, mounting, contacts,
    representations: toRepresentations(model, contacts), bom,
    sources: toSources(model, attributes),
    variants: editor.equipmentVariants(model).map(v => v.id),
    ...(model.familyId ? { familyId: model.familyId } : {}),
  };
  // contentRevision не включает порядковый `revision`: это хеш содержимого, а не
  // счётчик исправлений. Одинаковый каталог даёт одинаковую ревизию при
  // перезапуске; изменение одной записи не меняет ревизии остальных (REV-J2A-008).
  return { ...base, contentRevision: contentRevision(base) };
}

/**
 * Глубокая защита от мутации: замораживаются не только объект индекса, но и
 * записи, массивы, вложенные technical/mounting, контакты, представления,
 * legacyIds, источники и варианты. `Object.freeze` верхнего уровня недостаточен
 * для вложенных структур, поэтому защита рекурсивная (REV-J2A-002).
 * Данные индекса — копии полей моделей, поэтому заморозка не затрагивает
 * сам каталог редактора.
 */
function freezeDeep<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value;
  Object.freeze(value);
  for (const key of Object.keys(value)) {
    freezeDeep((value as Record<string, unknown>)[key]);
  }
  return value;
}

/** Индекс строится из того же источника, что и каталог редактора: второго каталога нет. */
export function buildLibraryIndex(): LibraryIndex {
  const currentIds = new Set(equipmentLibrary.models.map(m => normalizeId(m.id)));
  const legacyIds = new Set(equipmentLibrary.legacyModels.map(m => normalizeId(m.id)));
  const models: editor.Model[] = [...editor.catalog];
  const seen = new Set(models.map(m => m.id));
  for (const raw of equipmentLibrary.legacyModels) {
    const id = normalizeId(raw.id);
    const model = editor.getModel(id);
    if (model && !seen.has(id)) { models.push(model); seen.add(id); }
  }
  const records = models.map(model => {
    const status: LibraryRecord['status'] = model.customId ? 'custom'
      : model.familyId ? 'embedded'
      : currentIds.has(model.id) ? 'current'
      : legacyIds.has(model.id) ? 'legacy' : 'generated';
    return toRecord(model, status);
  });
  // Ревизия содержимого библиотеки (не версия контракта и не runtime-токен):
  // хеш самих записей. Одинаковый каталог после перезапуска даёт ту же ревизию.
  const revision = contentRevision(records);
  return freezeDeep({
    format: contract.LIBRARY_FORMAT, version: contract.LIBRARY_VERSION,
    revision,
    manufacturers: uniqueEntities(records.map(r => r.manufacturer)),
    series: uniqueEntities(records.map(r => r.series)),
    categories: uniqueEntities(records.map(r => r.category)),
    records, appliedPatches: [],
  });
}

let cached: LibraryIndex | undefined;
let cachedRevision = -1;
let cachedComposition = '';

/**
 * Дешёвая структурная проба каталога: длина и крайние ID. Нужна только для
 * обнаружения внешней замены состава массива (push/pop/сортировка) без полной
 * подписи; поля записей на месте не проверяются — такие мутации не являются
 * поддерживаемым способом изменения каталога (см. контракт ниже).
 */
function catalogComposition(): string {
  const list = editor.catalog;
  return `${list.length}|${list[0]?.id ?? ''}|${list[list.length - 1]?.id ?? ''}`;
}

/**
 * Один индекс на приложение.
 *
 * Контракт изменения каталога (REV-J2A-003): поддерживаемый путь — функции
 * `src/model.ts`, которые вызывают `resetCatalog` и увеличивают
 * `catalogRevision()`. Любое изменение токена ревизии безусловно перестраивает
 * индекс: полная подпись каталога не вычисляется ни на горячем пути, ни при
 * инвалидации, поэтому сокращённая сигнатура не может вернуть устаревшие
 * `source`, `snapPoints`, `snapLines`, SVG или записи другого проекта.
 *
 * Горячий путь без изменений читает только число ревизии и O(1)-пробу состава.
 * Прямая мутация экспортируемого `editor.catalog` не поддерживается: изменение
 * полей записи на месте без `resetCatalog` не обнаруживается. Для осознанных
 * внешних изменений предусмотрена явная `invalidateLibraryIndex()`.
 *
 * Возвращаемый индекс глубоко заморожен (REV-J2A-002).
 */
export function getLibraryIndex(): LibraryIndex {
  const revision = editor.catalogRevision();
  if (cached && cachedRevision === revision && cachedComposition === catalogComposition()) {
    return cached;
  }
  cached = buildLibraryIndex();
  cachedRevision = revision;
  cachedComposition = catalogComposition();
  return cached;
}

/** Управляемая инвалидация: только для осознанного изменения исходного каталога
 *  вне `resetCatalog`. Штатные изменения обязаны увеличивать `catalogRevision()`. */
export function invalidateLibraryIndex(): void {
  cached = undefined;
  cachedRevision = -1;
  cachedComposition = '';
}

export function getLibraryRecord(id: string, index: LibraryIndex = getLibraryIndex()): LibraryRecord | undefined {
  const canonical = normalizeId(id);
  const legacy = id.startsWith('glaydino-') ? 'visio-' + id.slice('glaydino-'.length) : canonical;
  return index.records.find(r => r.id === canonical || r.id === legacy
    || r.legacyIds.includes(id) || r.legacyIds.includes(canonical));
}

/** Полный результат поиска: неоднозначность не скрывается (REV-J-004). */
export function lookupBySku(code: string, brand?: string, index: LibraryIndex = getLibraryIndex()): SkuLookup {
  const needle = code.trim().toLowerCase();
  const brandNeedle = brand?.trim().toLowerCase();
  const records = needle ? index.records.filter(r => r.code.toLowerCase() === needle
    && (!brandNeedle || r.manufacturer.name.toLowerCase() === brandNeedle)) : [];
  return {
    code: needle, ...(brandNeedle ? { brand: brandNeedle } : {}),
    records: [...records], ambiguous: records.length > 1,
    ...(records[0] ? { record: records[0] } : {}),
  };
}

/** Совместимая обёртка: возвращает первое совпадение. Для различения дублей
 *  используйте lookupBySku и проверяйте `ambiguous`. */
export function findBySku(code: string, brand?: string, index: LibraryIndex = getLibraryIndex()): LibraryRecord | undefined {
  return lookupBySku(code, brand, index).record;
}

export function getRepresentation(id: string, kind: contract.RepresentationKind, index: LibraryIndex = getLibraryIndex()): Representation | undefined {
  return getLibraryRecord(id, index)?.representations.find(r => r.kind === kind);
}

// --- Экземпляры: ссылка на общую модель + параметры проекта -----------------

/**
 * Экземпляр строится из размещённого устройства. Параметры проекта остаются
 * принадлежностью документа модуля; здесь фиксируются ссылка на модель, её
 * ревизия содержимого и автономный снимок. Ревизия общего индекса в экземпляр
 * не копируется: она принадлежит индексу (J2-B §9).
 */
export function createInstance(device: editor.Device, index?: LibraryIndex): EquipmentInstance {
  const idx = index ?? getLibraryIndex();
  const modelId = normalizeId(device.model);
  // Мёртвая ветка `getModel ?? deviceModel` устранена: deviceModel — единственный
  // источник эффективных параметров (frame/bus/cross/terminalPorts) (REV-J-002).
  const effective = editor.deviceModel(device);
  const record = getLibraryRecord(modelId, idx);
  const contacts = effective ? toContacts(effective.contacts || []) : [];
  const artwork = effective?.artwork ? {
    x: finite(effective.artwork.x), y: finite(effective.artwork.y),
    width: finite(effective.artwork.width), height: finite(effective.artwork.height),
    image: effective.artwork.image,
  } : undefined;
  const snapshot: InstanceSnapshot = effective
    ? {
        name: effective.name, code: effective.code, category: effective.category,
        width: finite(effective.width), height: finite(effective.height),
        prefix: text(effective.prefix, 'X'), graphic: effective.graphic === true,
        din: effective.din === true,
        ...(contacts.length ? { contacts } : {}),
        ...(artwork ? { artwork } : {}),
      }
    : { name: device.label || modelId, code: '', category: '', width: 0, height: 0 };
  const overrides: ProjectOverride = clone({
    x: finite(device.x), y: finite(device.y),
    label: text(device.label), notes: text(device.notes),
    ...(device.layerId ? { layerId: device.layerId } : {}),
    ...(device.frame !== undefined ? { frame: device.frame } : {}),
    ...(device.bus !== undefined ? { bus: device.bus } : {}),
    ...(device.cross !== undefined ? { cross: device.cross } : {}),
    ...(device.terminalExtras !== undefined ? { terminalExtras: device.terminalExtras } : {}),
    ...(device.terminalPorts !== undefined ? { terminalPorts: device.terminalPorts } : {}),
    ...(device.mountId ? { mountId: device.mountId } : {}),
  });
  return {
    instanceId: device.id, modelId, modelVersion: contract.LIBRARY_VERSION,
    modelRevision: record?.contentRevision ?? '',
    overrides, snapshot: clone(snapshot),
  };
}

/** Экземпляр переносимого проекта: только ссылка, ревизия и параметры.
 *  Формат v2 (ALPHA8-J2-B): ревизия модели — строковый хеш содержимого. */
export function serializeInstance(instance: EquipmentInstance): Record<string, unknown> {
  return {
    format: 'din-studio-equipment-instance', version: 2,
    instanceId: instance.instanceId, modelId: instance.modelId,
    modelVersion: instance.modelVersion, modelRevision: instance.modelRevision,
    overrides: clone(instance.overrides), snapshot: clone(instance.snapshot),
  };
}

/** Минимальная защита вложенных структур: без универсального валидатора
 *  предметных конфигураций (REV-J-008; полная типизация — J2). */
function validOverridesShape(overrides: Record<string, unknown>): boolean {
  if (!Number.isFinite(overrides.x) || !Number.isFinite(overrides.y)
    || typeof overrides.label !== 'string' || typeof overrides.notes !== 'string') return false;
  for (const key of ['layerId', 'mountId'] as const) {
    if (overrides[key] !== undefined && typeof overrides[key] !== 'string') return false;
  }
  for (const key of ['frame', 'bus', 'cross', 'terminalPorts'] as const) {
    const value = overrides[key];
    if (value !== undefined && (value === null || typeof value !== 'object' || Array.isArray(value))) return false;
  }
  if (overrides.terminalExtras !== undefined && !Array.isArray(overrides.terminalExtras)) return false;
  return true;
}

function validSnapshotContacts(value: unknown): boolean {
  if (value === undefined) return true;
  if (!Array.isArray(value) || value.length > 200) return false;
  return value.every(c => c && typeof c === 'object' && !Array.isArray(c)
    && typeof (c as Record<string, unknown>).id === 'string'
    && typeof (c as Record<string, unknown>).name === 'string'
    && ['top', 'bottom'].includes(String((c as Record<string, unknown>).side))
    && Number.isFinite((c as Record<string, unknown>).x)
    && Number.isFinite((c as Record<string, unknown>).y));
}

export function readInstance(raw: unknown): EquipmentInstance {
  const valid = raw && typeof raw === 'object' && !Array.isArray(raw)
    ? raw as Record<string, unknown> : undefined;
  const overrides = valid?.overrides && typeof valid.overrides === 'object' && !Array.isArray(valid.overrides)
    ? valid.overrides as Record<string, unknown> : undefined;
  const snapshot = valid?.snapshot && typeof valid.snapshot === 'object' && !Array.isArray(valid.snapshot)
    ? valid.snapshot as Record<string, unknown> : undefined;
  if (!valid || valid.format !== 'din-studio-equipment-instance' || valid.version !== 2
    || typeof valid.instanceId !== 'string' || !valid.instanceId
    || typeof valid.modelId !== 'string' || !valid.modelId
    || typeof valid.modelRevision !== 'string' || valid.modelRevision.length > 64
    || !overrides || !validOverridesShape(overrides)
    || !snapshot || typeof snapshot.name !== 'string' || typeof snapshot.code !== 'string'
    || typeof snapshot.category !== 'string' || !Number.isFinite(snapshot.width)
    || !Number.isFinite(snapshot.height) || !validSnapshotContacts(snapshot.contacts)) {
    throw new Error('Некорректная ссылка на оборудование проекта.');
  }
  return {
    instanceId: valid.instanceId, modelId: normalizeId(valid.modelId),
    modelVersion: contract.LIBRARY_VERSION,
    modelRevision: valid.modelRevision,
    overrides: clone(overrides) as unknown as ProjectOverride,
    snapshot: clone(snapshot) as unknown as InstanceSnapshot,
  };
}

/**
 * Разрешение ссылки проекта. Характеристики уже размещённого оборудования не
 * подменяются автоматически: если библиотека изменилась, экземпляр остаётся на
 * своей ревизии, а результат получает состояние `changed` и предупреждение.
 * `placeholder` даёт рабочую заглушку с тем же ID, `snapshot` — только снимок
 * проекта, `reject` — отказ без подмены модели.
 */
export function resolveInstance(instance: EquipmentInstance, options: {
  index?: LibraryIndex; policy?: MissingPolicy } = {}): ResolutionOutcome {
  const index = options.index ?? getLibraryIndex();
  const policy: MissingPolicy = options.policy ?? 'placeholder';
  const record = getLibraryRecord(instance.modelId, index);
  const overrides = clone(instance.overrides);
  const snapshot = clone(instance.snapshot);
  if (record) {
    const state: InstanceResolutionState = record.status === 'custom' ? 'custom'
      : record.status === 'legacy' ? 'archived'
      : record.contentRevision === instance.modelRevision ? 'current' : 'changed';
    if (record.contentRevision !== instance.modelRevision) return {
      kind: 'changed', state, modelId: record.id, record, overrides, snapshot,
      warnings: ['Запись библиотеки изменилась (' + record.contentRevision + ' вместо '
        + instance.modelRevision + '); экземпляр остаётся на сохранённой ревизии. '
        + 'Замена характеристик выполняется только решением пользователя.'],
    };
    return { kind: 'resolved', state, modelId: record.id, record,
      overrides, snapshot, warnings: [] };
  }
  // Запись отсутствует: прежний ID мог быть заменён другой записью (J2-B §10).
  const replacement = index.records.find(item => item.legacyIds.includes(instance.modelId));
  const sku = instance.snapshot.code
    ? lookupBySku(instance.snapshot.code, undefined, index) : undefined;
  const notes: string[] = ['Оборудование отсутствует в библиотеке.'];
  if (replacement) notes.push('Найдена замена: ' + replacement.id + '. Применение — только по решению пользователя.');
  if (sku?.ambiguous) notes.push('Артикул ' + instance.snapshot.code + ' совпадает с несколькими записями.');
  const state: InstanceResolutionState = replacement ? 'replaced'
    : sku?.ambiguous ? 'ambiguous' : 'missing';
  if (policy === 'reject') return {
    kind: 'missing', state, modelId: instance.modelId, overrides, snapshot,
    warnings: notes,
  };
  if (policy === 'snapshot') return {
    kind: 'missing', state, modelId: instance.modelId, overrides, snapshot,
    warnings: [...notes, 'Использован снимок проекта.'],
  };
  const s = instance.snapshot;
  const placeholder: LibraryRecord = {
    id: instance.modelId, legacyIds: [], version: contract.LIBRARY_VERSION,
    revision: 0, contentRevision: '', status: 'legacy',
    manufacturer: { id: 'unknown', name: 'Неизвестный производитель' },
    series: { id: 'unknown', name: 'Без серии' },
    category: entity(s.category || 'Прочее', s.category || 'Прочее'),
    type: entity('Прочее', 'Прочее'), name: s.name, code: s.code,
    technical: { attributes: {}, extra: {} },
    mounting: { width: s.width, height: s.height, prefix: s.prefix ?? 'X',
      graphic: s.graphic === true, din: s.din === true,
      ...(s.artwork ? { artwork: clone(s.artwork) } : {}) },
    contacts: clone(s.contacts ?? []),
    representations: contract.REPRESENTATION_KINDS.map(kind => {
      if (kind === 'contact' && s.contacts?.length) {
        return { kind, available: true, contacts: clone(s.contacts) };
      }
      if (kind === 'panel-mount' && s.artwork) {
        return { kind, available: true, artwork: clone(s.artwork) };
      }
      return { kind, available: false, reason: 'Запись отсутствует в библиотеке' };
    }),
    bom: { sku: s.code, label: s.name, category: s.category, manufacturerId: 'unknown',
      seriesId: 'unknown', unit: 'шт', compatibleSku: [] },
    sources: [{ kind: 'project', title: 'Снимок проекта' }], variants: [],
  };
  return {
    kind: 'missing', state, modelId: instance.modelId, record: placeholder,
    overrides, snapshot,
    warnings: [...notes, 'Создана заглушка с сохранённым ID; характеристики взяты из проекта.'],
  };
}

// --- Подтверждённые исправления (механизм ожидания AUD-0003) ----------------

const PATCH_PATHS = new Set<string>([
  'name', 'code', 'category', 'technical.parameters',
  'mounting.width', 'mounting.height', 'contacts', 'sources',
]);
const isPatchPath = (path: string): path is contract.PatchPath =>
  PATCH_PATHS.has(path) || path.startsWith('technical.attributes.');

function patchContacts(value: unknown): ElectricalContact[] {
  if (!Array.isArray(value) || value.length > 200) throw new Error('Некорректный список контактов исправления.');
  const contacts = value.map((raw, i) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Некорректный контакт исправления.');
    const c = raw as Record<string, unknown>;
    if (typeof c.name !== 'string' || !c.name.trim()) throw new Error('Контакт исправления без названия.');
    if (c.side !== 'top' && c.side !== 'bottom') throw new Error('Некорректная сторона контакта исправления.');
    if (typeof c.x !== 'number' || !Number.isFinite(c.x)
      || typeof c.y !== 'number' || !Number.isFinite(c.y)) throw new Error('Некорректные координаты контакта исправления.');
    if (c.id !== undefined && typeof c.id !== 'string') throw new Error('Некорректный ID контакта исправления.');
    if (c.role !== undefined && !['input', 'output', 'bidirectional'].includes(String(c.role))) throw new Error('Некорректная роль контакта.');
    if (c.maxSection !== undefined && (typeof c.maxSection !== 'number' || !Number.isFinite(c.maxSection) || c.maxSection <= 0)) throw new Error('Некорректное сечение контакта.');
    return {
      id: typeof c.id === 'string' ? c.id : `${c.side}:${i}`,
      name: c.name, side: c.side as ElectricalContact['side'], x: c.x, y: c.y,
      ...(c.role ? { role: c.role as ElectricalContact['role'] } : {}),
      ...(typeof c.maxSection === 'number' ? { maxSection: c.maxSection } : {}),
    };
  });
  if (new Set(contacts.map(c => c.id)).size !== contacts.length) throw new Error('Повтор ID контакта исправления.');
  return clone(contacts);
}

function patchSources(value: unknown): SourceRef[] {
  if (!Array.isArray(value) || value.length > 20) throw new Error('Некорректный список источников исправления.');
  return clone(value.map(raw => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Некорректный источник исправления.');
    const s = raw as Record<string, unknown>;
    const kind = String(s.kind ?? 'unknown');
    if (!['manufacturer', 'catalog', 'cad', 'project', 'unknown'].includes(kind)) throw new Error('Неизвестный вид источника.');
    const fields: Record<string, string> = {};
    for (const key of ['title', 'url', 'license'] as const) {
      if (s[key] === undefined) continue;
      if (typeof s[key] !== 'string') throw new Error('Некорректное поле источника.');
      fields[key] = s[key] as string;
    }
    return { kind: kind as SourceRef['kind'], ...fields };
  }));
}

function applyChange(record: LibraryRecord, change: { path: string; value: unknown }): LibraryRecord {
  const path = change.path;
  if (!isPatchPath(path)) throw new Error('Неподдерживаемый путь исправления: ' + path);
  if (path === 'name' || path === 'code' || path === 'category') {
    if (typeof change.value !== 'string' || !change.value.trim() || change.value.length > 200) throw new Error('Некорректная строка исправления.');
    const value = change.value;
    if (path === 'category') return { ...record, category: entity(value, value), bom: { ...record.bom, category: value } };
    if (path === 'code') return { ...record, code: value, bom: { ...record.bom, sku: value } };
    return { ...record, name: value, bom: { ...record.bom, label: value } };
  }
  if (path === 'technical.parameters') {
    if (typeof change.value !== 'string' || change.value.length > 1000) throw new Error('Некорректные параметры исправления.');
    return { ...record, technical: { ...record.technical, parameters: change.value } };
  }
  if (path.startsWith('technical.attributes.')) {
    const key = path.slice('technical.attributes.'.length);
    if (!key || key.length > 60 || typeof change.value !== 'string' || change.value.length > 250) throw new Error('Некорректное исправление атрибута.');
    return { ...record, technical: { ...record.technical,
      attributes: { ...record.technical.attributes, [key]: change.value } } };
  }
  if (path === 'mounting.width' || path === 'mounting.height') {
    if (typeof change.value !== 'number' || !Number.isFinite(change.value)
      || change.value <= 0 || change.value > 10000) throw new Error('Некорректный габарит исправления.');
    return { ...record, mounting: { ...record.mounting,
      [path === 'mounting.width' ? 'width' : 'height']: change.value } };
  }
  if (path === 'contacts') {
    const contacts = patchContacts(change.value);
    return { ...record, contacts, representations: record.representations.map(r =>
      r.kind === 'contact' ? { ...r, available: contacts.length > 0,
        ...(contacts.length ? { contacts } : { reason: 'Контакты не заданы' }) } : r) };
  }
  const sources = patchSources(change.value);
  return { ...record, sources };
}

/**
 * Патч обрабатывается изолированно: ошибка одного не прерывает пакет и не
 * оставляет частично изменённой записи. Явный статус каждого патча — в outcomes;
 * `pending` сохраняет прежний контракт всех неприменённых записей (REV-J-003).
 */
export function applyConfirmedPatches(index: LibraryIndex, patches: readonly LibraryPatch[]): PatchResult {
  const applied: string[] = [];
  const pending: LibraryPatch[] = [];
  const outcomes: PatchOutcome[] = [];
  const seen = new Set(index.appliedPatches);
  const byId = new Map(index.records.map(r => [r.id, r]));
  const touched = new Map<string, Set<string>>();
  let records = index.records;

  for (const patch of patches) {
    const id = patch && typeof patch.id === 'string' ? patch.id : '';
    const finish = (status: PatchStatus, reason?: string) => {
      outcomes.push({ id: id || '(без ID)', status, ...(reason ? { reason } : {}) });
      if (status !== 'applied') pending.push(patch);
    };
    if (!patch || typeof patch !== 'object' || !id
      || typeof patch.reason !== 'string' || !patch.reason
      || typeof patch.source !== 'string' || !patch.source
      || typeof patch.modelId !== 'string' || !patch.modelId
      || !Array.isArray(patch.changes) || patch.changes.length === 0) {
      finish('rejected', 'Неполная структура исправления');
      continue;
    }
    if (patch.verified !== true) { finish('pending', 'Ожидает подтверждения'); continue; }
    if (seen.has(id)) { finish('conflict', 'Исправление уже применено'); continue; }
    const recordId = normalizeId(patch.modelId);
    const target = byId.get(recordId);
    if (!target) { finish('missing', 'Запись библиотеки не найдена'); continue; }
    if (patch.expectedRevision !== undefined
      && (!Number.isInteger(patch.expectedRevision) || patch.expectedRevision !== target.revision)) {
      finish('conflict', 'Ревизия записи не совпадает');
      continue;
    }
    const paths = new Set<string>();
    if (patch.changes.some(change => change && typeof change.path === 'string'
      && touched.get(recordId)?.has(change.path))) {
      finish('conflict', 'Пересекающиеся изменения в пакете');
      continue;
    }
    let next = target;
    try {
      for (const change of patch.changes) {
        next = applyChange(next, change);
        paths.add(change.path);
      }
    } catch (error) {
      finish('invalid', error instanceof Error ? error.message : String(error));
      continue;
    }
    next = { ...next, revision: next.revision + 1 };
    // Ревизия содержимого пересчитывается: исправление меняет запись, но не
    // остальные модели. Порядковый `revision` в хеш не входит.
    const { contentRevision: _previous, ...content } = next;
    next = { ...content, contentRevision: contentRevision(content) };
    records = records.map(r => r.id === target.id ? next : r);
    byId.set(target.id, next);
    touched.set(recordId, new Set([...(touched.get(recordId) ?? []), ...paths]));
    seen.add(id);
    applied.push(id);
    finish('applied');
  }
  return {
    index: { ...index, records, appliedPatches: [...index.appliedPatches, ...applied] },
    applied, pending, outcomes,
  };
}

export const libraryContract = contract;
