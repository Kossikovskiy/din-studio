// ALPHA8-J2-B · проектный overlay оборудования.
//
// Снимок модели проекта приоритетен над обновлённой библиотекой: открытый
// проект показывает характеристики, сохранённые в `project.json`, а не
// подменяет их новыми данными каталога. Overlay — только представление
// открытого проекта; глобальный каталог (`editor.catalog`) не изменяется,
// второй модели состояния редактора не создаётся. Закрытие/открытие другого
// проекта заменяет overlay целиком, поэтому экземпляры с одинаковыми ID в
// разных проектах не пересекаются.

import type { CatalogModelView } from '../adapter/contract';
import type { Model } from '../model';
import type { ProjectEquipmentRegistry, ProjectModelSnapshot } from '../project/types';

interface Overlay {
  readonly projectId: string;
  /** Снимки по паре `modelId@revision`: две ревизии одной модели не сливаются. */
  readonly models: Map<string, ProjectModelSnapshot>;
  /** Ревизия, закреплённая экземпляром (`instanceId`): редактор разрешает модель по экземпляру. */
  readonly instanceRevisions: Map<string, string>;
  readonly documentRevisions: Map<string, Map<string, string>>;
  /** Ревизия по умолчанию для запросов без экземпляра (меню, каталог). */
  readonly pinned: Map<string, string>;
  readonly images: Map<string, string>;
}

let overlay: Overlay | null = null;
let documentId: string | null = null;

const normalize = (id: string): string => String(id || '').replace(/^glaydino-/, 'visio-');
const snapshotKey = (modelId: string, revision: string): string => normalize(modelId) + '@' + revision;

function imageUrl(mime: string, data: string): string {
  if (/^data:/i.test(data)) return data;
  return mime === 'image/png'
    ? 'data:image/png;base64,' + data
    : 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(data);
}

/**
 * Установить реестр открытого проекта. Снимки с одинаковым `modelId` на разных
 * ревизиях не сливаются: каждый экземпляр разрешается по своей `modelRevision`,
 * а запрос без экземпляра получает ревизию первого закреплённого экземпляра.
 */
export function setProjectEquipmentOverlay(registry: ProjectEquipmentRegistry | null, projectId = ''): void {
  if (!registry) {
    overlay = null;
    return;
  }
  const images = new Map<string, string>();
  const byHash = new Map(registry.graphics.map(asset => [asset.hash, asset]));
  const models = new Map<string, ProjectModelSnapshot>();
  const instanceRevisions = new Map<string, string>();
  const documentRevisions = new Map<string, Map<string, string>>();
  const pinned = new Map<string, string>();
  for (const binding of registry.instances) {
    instanceRevisions.set(binding.instanceId, binding.modelRevision);
    const revisions = documentRevisions.get(binding.documentId) ?? new Map<string, string>();
    revisions.set(binding.instanceId, binding.modelRevision);
    documentRevisions.set(binding.documentId, revisions);
    if (!pinned.has(binding.modelId)) pinned.set(binding.modelId, binding.modelRevision);
  }
  for (const model of registry.models) {
    models.set(snapshotKey(model.modelId, model.revision), model);
    if (model.artwork) {
      const asset = byHash.get(model.artwork.graphicsHash);
      if (asset) images.set(model.artwork.graphicsHash, imageUrl(asset.mime, asset.data));
    }
  }
  overlay = { projectId, models, instanceRevisions, documentRevisions, pinned, images };
}

/** Сбросить overlay: новый проект/JSON-файл не наследует чужое оборудование. */
export function clearProjectEquipmentOverlay(): void {
  overlay = null;
  documentId = null;
}

/** The editor's active board determines the meaning of its local instance IDs. */
export function setProjectEquipmentDocument(activeDocumentId: string | null): void {
  documentId = activeDocumentId;
}

/** Validate an inactive document without changing the current editor selection. */
export function withProjectEquipmentDocument<T>(activeDocumentId: string, read: () => T): T {
  const previous = documentId;
  documentId = activeDocumentId;
  try {
    return read();
  } finally {
    documentId = previous;
  }
}

/** Validate an incoming project using its own pinned models before adoption. */
export function withProjectEquipmentOverlay<T>(
  registry: ProjectEquipmentRegistry | null, projectId: string, read: () => T,
): T {
  const previous = overlay;
  setProjectEquipmentOverlay(registry, projectId);
  try {
    return read();
  } finally {
    overlay = previous;
  }
}

/** ID открытого проекта — только метаданные контейнера, не модель редактора. */
export function projectEquipmentId(): string | null {
  return overlay ? overlay.projectId : null;
}

/**
 * Снимок модели проекта для стабильного ID. `instanceId` выбирает ревизию,
 * закреплённую экземпляром; без него — ревизию первого экземпляра модели.
 */
export function projectSnapshot(modelId: string, instanceId?: string): ProjectModelSnapshot | undefined {
  if (!overlay) return undefined;
  const id = normalize(modelId);
  if (instanceId !== undefined && documentId !== null) {
    const revision = overlay.documentRevisions.get(documentId)?.get(instanceId);
    return revision ? overlay.models.get(snapshotKey(id, revision)) : undefined;
  }
  const revision = instanceId !== undefined ? overlay.instanceRevisions.get(instanceId) : overlay.pinned.get(id);
  if (revision !== undefined) return overlay.models.get(snapshotKey(id, revision));
  // Проект без привязки к экземпляру: первая доступная ревизия модели.
  for (const [key, model] of overlay.models) {
    if (key.startsWith(id + '@')) return model;
  }
  return undefined;
}

/** Проекция для оболочки: те же поля, что у общего каталога. */
export function projectCatalogView(modelId: string, instanceId?: string): CatalogModelView | null {
  const snapshot = projectSnapshot(modelId, instanceId);
  if (!snapshot) return null;
  return {
    id: snapshot.modelId,
    name: snapshot.name,
    width: snapshot.width,
    height: snapshot.height,
    prefix: snapshot.prefix,
  };
}

/** Проекция снимка в модель редактора для отрисовки без обращения к каталогу. */
export function projectEditorModel(modelId: string, instanceId?: string): Model | null {
  const snapshot = projectSnapshot(modelId, instanceId);
  if (!snapshot) return null;
  const artwork = snapshot.artwork ? {
    x: snapshot.artwork.x,
    y: snapshot.artwork.y,
    width: snapshot.artwork.width,
    height: snapshot.artwork.height,
    image: overlay?.images.get(snapshot.artwork.graphicsHash) ?? '',
  } : undefined;
  return {
    id: snapshot.modelId,
    name: snapshot.name,
    category: snapshot.category,
    code: snapshot.code,
    width: snapshot.width,
    height: snapshot.height,
    prefix: snapshot.prefix,
    contacts: snapshot.contacts.map(contact => ({ ...contact })),
    graphic: snapshot.graphic,
    din: snapshot.din,
    brand: snapshot.manufacturer,
    series: snapshot.series,
    ...(snapshot.status === 'custom' ? { customId: snapshot.modelId } : {}),
    ...(snapshot.type ? { variantName: snapshot.type } : {}),
    ...(snapshot.attributes ? { attributes: { ...snapshot.attributes } } : {}),
    ...(snapshot.parameters ? { parameters: snapshot.parameters } : {}),
    ...(snapshot.source ? { source: snapshot.source } : {}),
    ...(snapshot.snapPoints ? { snapPoints: snapshot.snapPoints.map(point => ({ ...point })) } : {}),
    ...(snapshot.snapLines ? { snapLines: snapshot.snapLines.map(line => ({ ...line })) } : {}),
    ...(artwork ? { artwork } : {}),
  };
}
