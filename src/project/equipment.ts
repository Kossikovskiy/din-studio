// ALPHA8-J2-B · проектный реестр оборудования.
//
// Разделение владения (J2-B §8):
//   * типовая модель   — запись общей библиотеки и её снимок в проекте;
//   * размещение       — документ модуля (устройство: координаты, рамка, шина,
//                        кросс-модуль, порты, слой, подпись);
//   * привязка         — запись реестра проекта (instanceId + documentId + модель);
//   * графика          — общий ресурс проекта, дедуплицированный по содержимому;
//   * связи            — провода и контакты документа модуля.
// Второй копии размещения в реестре нет, поэтому синхронизировать нечего.

import { contentRevision } from '../shared/canonical';
import type { ElectricalContact, LibraryIndex, LibraryRecord } from '../library/types';
import {
  PROJECT_EQUIPMENT_SCHEMA, PROJECT_SCHEMA_VERSION, ProjectFormatError, isRecord,
} from './types';
import type {
  ProjectArtworkRef, ProjectEquipmentBinding, ProjectEquipmentRegistry,
  ProjectGraphicsAsset, ProjectModelSnapshot, ProjectResolution, ProjectSnapLine,
  ProjectSnapPoint,
} from './types';

/** Устройство документа модуля: только поля, нужные для привязки к модели. */
export interface ProjectDevice {
  readonly id: string;
  readonly model: string;
  readonly label?: string;
  readonly frame?: { width: number; height: number };
  readonly bus?: { width: number; height: number; contacts?: readonly { id: string; name: string; side: 'top' | 'bottom'; x: number; y: number }[] };
  readonly cross?: { width: number; height: number; rows?: readonly { x: number; firstX: number; pitch: number; contacts: readonly { id: string; name: string; side: 'top' | 'bottom'; x: number; y: number }[] }[] };
  readonly terminalPorts?: { ports?: readonly { id: string; x: number; y: number; side: 'top' | 'bottom' }[] };
}

export interface ProjectBoard {
  readonly documentId: string;
  readonly devices: readonly ProjectDevice[];
}

const normalizeId = (id: string): string => String(id || '').replace(/^glaydino-/, 'visio-');
const finite = (value: unknown, fallback = 0): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;
const text = (value: unknown, fallback = ''): string =>
  typeof value === 'string' ? value : fallback;

/** Хеш графического ресурса: только содержимое, без имени и модели. */
export function graphicsHash(image: string): string {
  return contentRevision(image);
}

export function graphicsAsset(image: string): ProjectGraphicsAsset {
  const mime = /^data:image\/png;base64,/i.test(image) || /\.png$/i.test(image)
    ? 'image/png' : 'image/svg+xml';
  return { hash: graphicsHash(image), mime, data: image };
}

/** Снимок записи библиотеки: типовая модель без размещения и без экземпляра. */
export function modelSnapshot(record: LibraryRecord, graphics: (image: string) => ProjectGraphicsAsset): ProjectModelSnapshot {
  const artwork = record.mounting.artwork;
  const asset = artwork?.image ? graphics(artwork.image) : undefined;
  const artworkRef: ProjectArtworkRef | undefined = artwork && asset ? {
    x: finite(artwork.x), y: finite(artwork.y),
    width: finite(artwork.width), height: finite(artwork.height),
    graphicsHash: asset.hash,
  } : undefined;
  const snapping = (record.technical.extra ?? {}) as Record<string, unknown>;
  const points = Array.isArray(snapping.snapPoints)
    ? (snapping.snapPoints as ProjectSnapPoint[]).map(point => ({ ...point })) : undefined;
  const lines = Array.isArray(snapping.snapLines)
    ? (snapping.snapLines as ProjectSnapLine[]).map(line => ({ ...line })) : undefined;
  return {
    modelId: record.id,
    revision: record.contentRevision,
    libraryVersion: 3,
    status: record.status,
    name: record.name,
    code: record.code,
    category: record.category.name,
    manufacturer: record.manufacturer.name,
    series: record.series.name,
    type: record.type.name,
    width: finite(record.mounting.width),
    height: finite(record.mounting.height),
    prefix: text(record.mounting.prefix, 'X'),
    graphic: record.mounting.graphic === true,
    din: record.mounting.din === true,
    contacts: record.contacts.map(contact => ({ ...contact })),
    ...(artworkRef ? { artwork: artworkRef } : {}),
    ...(record.technical.attributes ? { attributes: { ...record.technical.attributes } } : {}),
    ...(record.technical.parameters ? { parameters: record.technical.parameters } : {}),
    ...(record.sources[0]?.title ? { source: record.sources[0].title } : {}),
    ...(points?.length ? { snapPoints: points } : {}),
    ...(lines?.length ? { snapLines: lines } : {}),
  };
}

/**
 * Реестр оборудования проекта. Одинаковые модели и графика хранятся один раз.
 * Уже сохранённые привязки не переезжают на новую ревизию библиотеки: обновление
 * возможно только явным решением пользователя (J2-B §10).
 */
export function buildProjectEquipment(input: {
  readonly boards: readonly ProjectBoard[];
  readonly index: LibraryIndex;
  readonly previous?: ProjectEquipmentRegistry | null;
}): ProjectEquipmentRegistry {
  const graphics = new Map<string, ProjectGraphicsAsset>();
  const models = new Map<string, ProjectModelSnapshot>();
  const instances: ProjectEquipmentBinding[] = [];
  const seen = new Set<string>();
  const addGraphics = (image: string): ProjectGraphicsAsset => {
    const asset = graphicsAsset(image);
    if (!graphics.has(asset.hash)) graphics.set(asset.hash, asset);
    return asset;
  };
  const previousModels = new Map<string, ProjectModelSnapshot>();
  const previousBindings = new Map<string, ProjectEquipmentBinding>();
  if (input.previous) {
    for (const model of input.previous.models) previousModels.set(model.modelId + '@' + model.revision, { ...model });
    for (const binding of input.previous.instances) previousBindings.set(binding.documentId + '/' + binding.instanceId, { ...binding });
    for (const asset of input.previous.graphics) if (!graphics.has(asset.hash)) graphics.set(asset.hash, { ...asset });
  }
  for (const board of input.boards) {
    for (const device of board.devices) {
      const modelId = normalizeId(device.model);
      const key = board.documentId + '/' + device.id;
      if (seen.has(key)) {
        throw new ProjectFormatError('DUPLICATE_INSTANCE_ID',
          'Повтор ID экземпляра в документе ' + board.documentId + ': ' + device.id + '.');
      }
      seen.add(key);
      const record = input.index.records.find(item => item.id === modelId);
      const previous = previousBindings.get(key);
      // Сохранённая привязка остаётся на своей ревизии, если модель та же.
      const pinned = previous && previous.modelId === modelId ? previous : undefined;
      const revision = pinned ? pinned.modelRevision : record?.contentRevision ?? '';
      let snapshot = previousModels.get(modelId + '@' + revision);
      if (!snapshot && record) snapshot = modelSnapshot(record, addGraphics);
      if (snapshot && !models.has(snapshot.modelId + '@' + snapshot.revision)) {
        models.set(snapshot.modelId + '@' + snapshot.revision, snapshot);
      }
      instances.push({
        instanceId: device.id,
        documentId: board.documentId,
        modelId,
        // Ревизия привязки всегда совпадает с ревизией сохранённого снимка:
        // ссылка без снимка запрещена валидацией, поэтому «висячая» привязка
        // не создаётся. Сохранённая привязка при этом не переезжает сама.
        modelRevision: snapshot?.revision ?? revision,
        libraryVersion: 3,
      });
    }
  }
  // Неиспользуемые ресурсы не переезжают в новый реестр: графика остаётся
  // только для снимков, которые на нее ссылаются (общие модели и общая
  // графика не дублируются).
  const referenced = new Set<string>();
  for (const snapshot of models.values()) {
    if (snapshot.artwork?.graphicsHash) referenced.add(snapshot.artwork.graphicsHash);
  }
  return {
    schema: PROJECT_EQUIPMENT_SCHEMA,
    schemaVersion: PROJECT_SCHEMA_VERSION,
    models: [...models.values()],
    graphics: [...graphics.values()].filter(asset => referenced.has(asset.hash)),
    instances,
  };
}

/** Пустой реестр: проект без оборудования не получает фиктивных моделей. */
export function emptyProjectEquipment(): ProjectEquipmentRegistry {
  return { schema: PROJECT_EQUIPMENT_SCHEMA, schemaVersion: PROJECT_SCHEMA_VERSION,
    models: [], graphics: [], instances: [] };
}

/**
 * Состояние каждого экземпляра относительно установленной библиотеки.
 * Характеристики всегда берутся из снимка проекта; библиотека лишь сообщает,
 * что модель изменилась, отсутствует, архивирована или неоднозначна.
 */
export function resolveProjectEquipment(
  registry: ProjectEquipmentRegistry,
  index: LibraryIndex,
): readonly ProjectResolution[] {
  const snapshots = new Set(registry.models.map(model => model.modelId + '@' + model.revision));
  return registry.instances.map(binding => {
    const pinned = snapshots.has(binding.modelId + '@' + binding.modelRevision);
    const record = index.records.find(item => item.id === binding.modelId);
    if (record) {
      const snapshot = registry.models.find(item => item.modelId === binding.modelId
        && item.revision === binding.modelRevision);
      const state = record.status === 'custom' ? 'custom'
        : record.status === 'legacy' ? 'archived'
        : record.contentRevision === binding.modelRevision ? 'current' : 'changed';
      const warnings: string[] = [];
      if (state === 'changed') warnings.push(
        'Модель ' + record.id + ' изменилась в библиотеке; экземпляр остаётся на сохранённой ревизии.');
      if (state === 'archived') warnings.push('Модель ' + record.id + ' переведена в архив библиотеки.');
      if (!pinned) warnings.push('Снимок модели отсутствует в проекте: характеристики могут быть неполными.');
      if (state === 'changed' && snapshot?.code && record.code && snapshot.code !== record.code) {
        warnings.push('Артикул модели отличается: в проекте ' + snapshot.code + ', в библиотеке ' + record.code + '.');
      }
      return { instanceId: binding.instanceId, documentId: binding.documentId,
        modelId: binding.modelId, state, pinned, warnings };
    }
    const snapshot = registry.models.find(item => item.modelId === binding.modelId
      && item.revision === binding.modelRevision);
    const replacement = index.records.find(item => item.legacyIds.includes(binding.modelId));
    const code = snapshot?.code ?? '';
    const skuMatches = code
      ? index.records.filter(item => item.code.toLowerCase() === code.toLowerCase())
      : [];
    const state = replacement ? 'replaced'
      : skuMatches.length > 1 ? 'ambiguous' : 'missing';
    const warnings: string[] = [];
    if (state === 'missing') warnings.push('Модель ' + binding.modelId + ' отсутствует в библиотеке; используется снимок проекта.');
    if (state === 'replaced') warnings.push('Найдена замена ' + replacement!.id + '; автоматическая замена запрещена.');
    if (state === 'ambiguous') warnings.push('Артикул ' + code + ' совпадает с несколькими записями библиотеки.');
    if (!pinned) warnings.push('Снимок модели отсутствует в проекте: характеристики могут быть неполными.');
    return { instanceId: binding.instanceId, documentId: binding.documentId,
      modelId: binding.modelId, state, pinned, warnings,
      ...(replacement ? { replacementModelId: replacement.id } : {}) };
  });
}

/**
 * Проверка реестра: уникальность привязок, целостность ссылок на модели и
 * графику, отсутствие лишних ресурсов. Вызывается при чтении и перед записью.
 */
export function validateProjectEquipment(
  raw: unknown,
  modules: readonly { documentId: string }[],
): ProjectEquipmentRegistry {
  const registry = isRecord(raw) ? raw : undefined;
  if (!registry || registry.schema !== PROJECT_EQUIPMENT_SCHEMA
    || registry.schemaVersion !== PROJECT_SCHEMA_VERSION) {
    throw new ProjectFormatError('PROJECT_SCHEMA_INVALID', 'Некорректный реестр оборудования проекта.');
  }
  const list = (value: unknown, label: string): readonly unknown[] => {
    if (!Array.isArray(value)) {
      throw new ProjectFormatError('PROJECT_SCHEMA_INVALID', 'Некорректный список: ' + label + '.');
    }
    return value;
  };
  const modelsRaw = list(registry.models, 'models');
  const graphicsRaw = list(registry.graphics, 'graphics');
  const instancesRaw = list(registry.instances, 'instances');
  const graphics = new Map<string, ProjectGraphicsAsset>();
  for (const asset of graphicsRaw) {
    if (!isRecord(asset) || typeof asset.hash !== 'string' || !asset.hash
      || (asset.mime !== 'image/svg+xml' && asset.mime !== 'image/png')
      || typeof asset.data !== 'string' || !asset.data) {
      throw new ProjectFormatError('PROJECT_SCHEMA_INVALID', 'Некорректный графический ресурс проекта.');
    }
    if (graphicsHash(asset.data) !== asset.hash) {
      throw new ProjectFormatError('GRAPHICS_HASH_MISMATCH', 'Хеш графического ресурса не совпадает с содержимым.');
    }
    if (graphics.has(asset.hash)) {
      throw new ProjectFormatError('DUPLICATE_GRAPHICS', 'Повтор графического ресурса: ' + asset.hash + '.');
    }
    graphics.set(asset.hash, asset as unknown as ProjectGraphicsAsset);
  }
  const models = new Map<string, ProjectModelSnapshot>();
  for (const model of modelsRaw) {
    if (!isRecord(model) || typeof model.modelId !== 'string' || !model.modelId
      || typeof model.revision !== 'string' || !model.revision || typeof model.name !== 'string'
      || typeof model.code !== 'string' || typeof model.category !== 'string'
      || typeof model.width !== 'number' || !Number.isFinite(model.width)
      || typeof model.height !== 'number' || !Number.isFinite(model.height)
      || !Array.isArray(model.contacts)) {
      throw new ProjectFormatError('PROJECT_SCHEMA_INVALID', 'Некорректный снимок модели проекта.');
    }
    if (model.artwork !== undefined) {
      const art = model.artwork;
      if (!isRecord(art) || typeof art.graphicsHash !== 'string' || !graphics.has(art.graphicsHash)) {
        throw new ProjectFormatError('DANGLING_GRAPHIC_REF', 'Снимок модели ссылается на отсутствующую графику.');
      }
    }
    const key = model.modelId + '@' + model.revision;
    if (models.has(key)) throw new ProjectFormatError('DUPLICATE_MODEL_REVISION', 'Повтор снимка модели: ' + key + '.');
    models.set(key, model as unknown as ProjectModelSnapshot);
  }
  const documents = new Set(modules.map(module => module.documentId));
  const modelIds = new Set([...models.values()].map(model => model.modelId));
  const instances = new Set<string>();
  const result: ProjectEquipmentBinding[] = [];
  for (const binding of instancesRaw) {
    if (!isRecord(binding) || typeof binding.instanceId !== 'string' || !binding.instanceId
      || typeof binding.documentId !== 'string' || !binding.documentId
      || typeof binding.modelId !== 'string' || !binding.modelId
      || typeof binding.modelRevision !== 'string') {
      throw new ProjectFormatError('PROJECT_SCHEMA_INVALID', 'Некорректная привязка экземпляра.');
    }
    const key = binding.documentId + '/' + binding.instanceId;
    if (instances.has(key)) {
      throw new ProjectFormatError('DUPLICATE_INSTANCE_ID', 'Повтор экземпляра: ' + key + '.');
    }
    instances.add(key);
    if (!documents.has(binding.documentId)) {
      throw new ProjectFormatError('DANGLING_DOCUMENT_REF',
        'Экземпляр ссылается на отсутствующий документ: ' + binding.documentId + '.');
    }
    // Пустая ревизия — маркер импорта без каталога; она недопустима, если
    // снимок этой модели в проекте уже есть.
    if (binding.modelRevision) {
      if (!models.has(binding.modelId + '@' + binding.modelRevision)) {
        throw new ProjectFormatError('DANGLING_MODEL_REF',
          'Экземпляр ссылается на отсутствующий снимок модели: ' + binding.modelId + '.');
      }
    } else if (modelIds.has(binding.modelId)) {
      throw new ProjectFormatError('DANGLING_MODEL_REF',
        'Экземпляр без ревизии при наличии снимка модели: ' + binding.modelId + '.');
    }
    result.push(binding as unknown as ProjectEquipmentBinding);
  }
  const usedGraphics = new Set<string>();
  for (const model of models.values()) if (model.artwork) usedGraphics.add(model.artwork.graphicsHash);
  for (const asset of graphics.values()) {
    if (!usedGraphics.has(asset.hash)) {
      throw new ProjectFormatError('UNREFERENCED_GRAPHICS', 'Графический ресурс не используется моделями: ' + asset.hash + '.');
    }
  }
  return {
    schema: PROJECT_EQUIPMENT_SCHEMA,
    schemaVersion: PROJECT_SCHEMA_VERSION,
    models: [...models.values()],
    graphics: [...graphics.values()],
    instances: result,
  };
}

/** Графика одной модели разворачивается в data-URL для отрисовки/оверлея. */
export function artworkImage(
  artwork: ProjectArtworkRef | undefined,
  graphics: readonly ProjectGraphicsAsset[],
): string | undefined {
  if (!artwork) return undefined;
  return graphics.find(asset => asset.hash === artwork.graphicsHash)?.data;
}

export function contactCount(contacts: readonly ElectricalContact[]): number {
  return contacts.length;
}
