// ALPHA8-J2-B · единый контейнер DINPROJ v3 для приложения Alpha 8.
//
// Панельный проект хранится в документе модуля (`documents/boards/...`) и
// открывается без интернета и каталога. Проектный уровень (`project.json`)
// содержит только привязки экземпляров, снимки используемых моделей и
// дедуплицированную графику; размещение, провода и контакты остаются в
// документе щита. Прежние JSON v1–v4 и DINPROJ v1/v2 решением владельца не
// поддерживаются (ADR-0010): неподдерживаемый файл отклоняется с кодом, а не
// открывается частично.
//
// Электроточки сохраняются в `metadata.electrical` проектного файла, IFC — во
// вложении контейнера. Ничего из этого не дублирует реестр оборудования.

import { DINPROJ_CONTAINER_VERSION, isRecord } from './types';
import type { ProjectEquipmentRegistry, ProjectFile } from './types';
import { createProjectFile, projectModules } from './document';
import { buildProjectEquipment, emptyProjectEquipment } from './equipment';
import { packProjectV3, unpackProjectV3 } from './container';
import type { ProjectAttachmentPayload, ProjectManifestV3 } from './container';
import { getLibraryIndex } from '../library/unified-library';
import {
  clearProjectEquipmentOverlay, setProjectEquipmentOverlay,
  withProjectEquipmentDocument, withProjectEquipmentOverlay,
} from '../library/project-overlay';
import type { Project } from '../model';

export const DINPROJ_FORMAT = 'din-studio-dinproj';
export const DINPROJ_FORMAT_VERSION = DINPROJ_CONTAINER_VERSION;
export const DEFAULT_IFC_NAME = 'model.ifc';
const MAX_SAFE_NAME_BYTES = 200;

export type ElectricalData = Record<string, unknown>;

/** Документ, который попадает в контейнер без потери своего `documentId`. */
export interface UnifiedPackDocument {
  readonly documentId: string;
  readonly kind: 'board' | 'building' | 'points';
  readonly name: string;
  readonly buildingId: string | null;
  readonly content: unknown;
}

export interface UnifiedPackPayload {
  electrical?: ElectricalData | null;
  ifcBytes?: Uint8Array | null;
  ifcName?: string | null;
  /**
   * Полный набор документов проекта. Если не задан, собирается один щит
   * (`board-main`) — поведение автономной HTML-сборки до появления зданий.
   * Передача списка сохраняет ID документов и привязки оборудования.
   */
  documents?: readonly UnifiedPackDocument[];
}

export interface PackedUnified {
  bytes: Uint8Array;
  manifest: ProjectManifestV3;
  /** Реестр, фактически записанный в контейнер: он же становится overlay. */
  equipment: ProjectEquipmentRegistry;
}

export interface UnpackedUnified {
  project: Project;
  manifest: ProjectManifestV3;
  /** Все документы контейнера: редактор восстанавливает здания и все щиты. */
  documents: readonly {
    readonly documentId: string;
    readonly kind: 'board' | 'building' | 'points';
    readonly content: unknown;
  }[];
  /** Имена и принадлежность документов из `project.json`. */
  modules: ProjectFile['modules'];
  electrical: ElectricalData | null;
  ifcBytes: Uint8Array | null;
  /** Original IFC file name, or `model.ifc` for containers written without it. */
  ifcName: string;
  /** Реестр оборудования открытого проекта: снимки моделей и графика. */
  equipment: ProjectEquipmentRegistry;
  attachments: readonly ProjectAttachmentPayload[];
  metadata: ProjectFile['metadata'];
  projectName: string;
  library: ProjectFile['library'];
  extensions: ProjectFile['extensions'];
  editorBoards: ReadonlyMap<string, Project>;
}

type PreservedProjectData = Pick<UnpackedUnified, 'manifest' | 'attachments' | 'metadata' | 'extensions' | 'projectName' | 'library'>;

export interface UnifiedOptions {
  parseProject: (text: string) => Project;
}

/** ID проекта текущей сессии. Контейнер однодокументный: это метаданные, не модель. */
let activeProjectId: string | null = null;
/** Последняя сохранённая или открытая ревизия проекта: повторное сохранение повышает её. */
let activeProjectRevision: number | null = null;
/** Реестр открытого проекта: сохранённые снимки не переезжают на новую ревизию. */
let activeEquipment: ProjectEquipmentRegistry | null = null;
let activePreservedData: PreservedProjectData | null = null;
const DOCUMENT_ID = 'board-main';

function generatedProjectId(): string {
  return 'proj-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
}

/** После открытия DINPROJ overlay и ID проекта принадлежат открытому файлу. */
export function adoptUnifiedProject(
  equipment: ProjectEquipmentRegistry,
  projectId: string,
  projectRevision: number,
  preserved?: PreservedProjectData,
): void {
  if (preserved || activeProjectId !== projectId) activePreservedData = preserved ?? null;
  activeProjectId = projectId;
  activeProjectRevision = projectRevision;
  activeEquipment = equipment;
  setProjectEquipmentOverlay(equipment, projectId);
}

/** Реестр текущего проекта: сохранение и повторное открытие закрепляют ревизии. */
export function currentUnifiedEquipment(): ProjectEquipmentRegistry | null {
  return activeEquipment;
}

/** Новый JSON-проект или незаполненный редактор: чужое оборудование не наследуется. */
export function resetUnifiedProject(): void {
  activeProjectId = null;
  activeProjectRevision = null;
  activeEquipment = null;
  activePreservedData = null;
  clearProjectEquipmentOverlay();
}

/** Basename safe to store as the IFC entry's companion text file. */
export function normalizeIfcName(name: string | null | undefined): string {
  if (typeof name !== 'string') return DEFAULT_IFC_NAME;
  const base = name.split(/[\\/]/).filter(Boolean).pop() ?? '';
  let safe = base.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '_').trim().replace(/[. ]+$/, '');
  if (!safe) return DEFAULT_IFC_NAME;
  while (new TextEncoder().encode(safe).length > MAX_SAFE_NAME_BYTES) safe = safe.slice(0, -1);
  safe = safe.replace(/[. ]+$/, '');
  return safe || DEFAULT_IFC_NAME;
}

function devicesOf(panel: Project): readonly { id: string; model: string }[] {
  return Array.isArray(panel.devices) ? panel.devices : [];
}

function electricalOf(project: ProjectFile): ElectricalData | null {
  const value = project.metadata.electrical;
  return isRecord(value) ? value : null;
}

/**
 * Упаковать панельный проект в DINPROJ v3. Привязки и снимки строятся из
 * общего индекса библиотеки; характеристики библиотеки при этом не меняются.
 */
export async function packUnifiedDinproj(
  panel: unknown,
  payload: UnifiedPackPayload,
  options: UnifiedOptions,
): Promise<PackedUnified> {
  const project = options.parseProject(JSON.stringify(panel));
  const projectId = activeProjectId ?? generatedProjectId();
  const preserved = activePreservedData;
  // Ревизия проекта отражает изменения: первая запись — 1, повторная — +1.
  const projectRevision = activeProjectRevision === null ? 1 : activeProjectRevision + 1;
  // Полный список документов сохраняет ID зданий и щитов. Без него остаётся
  // совместимый однодокументный контейнер нового проекта HTML-сборки.
  const documents: readonly UnifiedPackDocument[] = payload.documents?.length
    ? payload.documents
    : [{
      documentId: DOCUMENT_ID,
      kind: 'board',
      name: project.title || 'Щит',
      buildingId: null,
      content: {
        schema: 'dinproj.board',
        schemaVersion: 1,
        documentId: DOCUMENT_ID,
        projectId,
        project,
        extensions: {},
      },
    }];
  const seenDocuments = new Set<string>();
  const boards: { documentId: string; devices: readonly { id: string; model: string }[] }[] = [];
  for (const document of documents) {
    if (!document.documentId || seenDocuments.has(document.documentId)) {
      throw new Error('Повтор документа проекта: ' + document.documentId + '.');
    }
    seenDocuments.add(document.documentId);
    if (document.kind !== 'board') continue;
    const content = isRecord(document.content) ? document.content : null;
    if (!content || !isRecord(content.project)) {
      throw new Error('Документ щита не содержит проект: ' + document.documentId + '.');
    }
    const board = withProjectEquipmentDocument(document.documentId,
      () => options.parseProject(JSON.stringify(content.project)));
    boards.push({ documentId: document.documentId, devices: devicesOf(board) });
  }
  if (!boards.length) throw new Error('В проекте нет ни одного щита.');
  const equipment = boards.some(board => board.devices.length)
    ? buildProjectEquipment({ boards, index: getLibraryIndex(), previous: activeEquipment })
    : emptyProjectEquipment();
  const metadata = { ...preserved?.metadata };
  if (payload.electrical) metadata.electrical = payload.electrical;
  else delete metadata.electrical;
  const projectFile = createProjectFile({
    projectId,
    name: preserved?.projectName ?? (project.title || 'Проект'),
    modules: projectModules(documents.map(document => ({
      documentId: document.documentId,
      kind: document.kind,
      name: document.name,
      buildingId: document.buildingId,
    }))),
    library: preserved?.library ?? {
      format: 'din-studio-library',
      version: 3,
      revision: getLibraryIndex().revision,
    },
    equipment,
    metadata,
    ...(preserved ? { extensions: preserved.extensions } : {}),
  });
  const { bytes, manifest } = await packProjectV3({
    project: projectFile,
    documents: documents.map(document => ({
      documentId: document.documentId,
      kind: document.kind,
      content: document.content,
    })),
    ifcBytes: payload.ifcBytes ?? null,
    ifcName: payload.ifcBytes ? normalizeIfcName(payload.ifcName) : null,
    generator: 'din-studio/alpha-8',
    projectRevision,
    ...(preserved ? {
      createdAt: preserved.manifest.createdAt,
      optionalFeatures: preserved.manifest.features.optional,
      preservedAttachments: preserved.attachments,
    } : {}),
  });
  return { bytes, manifest, equipment };
}

/**
 * Открыть DINPROJ v3. Проверяются manifest, проектный реестр, документы и
 * вложения; панельный проект берётся из единственного документа щита.
 */
export async function unpackUnifiedDinproj(
  bytes: Uint8Array,
  options: UnifiedOptions,
): Promise<UnpackedUnified> {
  const opened = await unpackProjectV3(bytes);
  const board = opened.documents.find(document => document.kind === 'board');
  if (!board) throw new Error('В контейнере нет документа щита.');
  const editorBoards = withProjectEquipmentOverlay(opened.project.equipment, opened.project.projectId, () => {
    const boards = new Map<string, Project>();
    for (const document of opened.documents) {
      if (document.kind !== 'board') continue;
      const content = document.content;
      if (!isRecord(content) || !isRecord(content.project)) {
        throw new Error('Документ щита не содержит проект: ' + document.documentId + '.');
      }
      boards.set(document.documentId, withProjectEquipmentDocument(document.documentId,
        () => options.parseProject(JSON.stringify(content.project))));
    }
    return boards;
  });
  const project = editorBoards.get(board.documentId)!;
  return {
    project,
    manifest: opened.manifest,
    documents: opened.documents,
    modules: opened.project.modules,
    electrical: electricalOf(opened.project),
    ifcBytes: opened.ifcBytes,
    ifcName: normalizeIfcName(opened.ifcName ?? DEFAULT_IFC_NAME),
    equipment: opened.project.equipment,
    attachments: opened.attachments,
    metadata: opened.project.metadata,
    projectName: opened.project.name,
    library: opened.project.library,
    extensions: opened.project.extensions,
    editorBoards,
  };
}
