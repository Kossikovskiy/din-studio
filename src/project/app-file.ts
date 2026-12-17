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
import type { ProjectManifestV3 } from './container';
import { getLibraryIndex } from '../library/unified-library';
import {
  clearProjectEquipmentOverlay, setProjectEquipmentOverlay,
} from '../library/project-overlay';
import type { Project } from '../model';

export const DINPROJ_FORMAT = 'din-studio-dinproj';
export const DINPROJ_FORMAT_VERSION = DINPROJ_CONTAINER_VERSION;
export const DEFAULT_IFC_NAME = 'model.ifc';
const MAX_SAFE_NAME_BYTES = 200;

export type ElectricalData = Record<string, unknown>;

export interface UnifiedPackPayload {
  electrical?: ElectricalData | null;
  ifcBytes?: Uint8Array | null;
  ifcName?: string | null;
}

export interface PackedUnified {
  bytes: Uint8Array;
  manifest: ProjectManifestV3;
}

export interface UnpackedUnified {
  project: Project;
  manifest: ProjectManifestV3;
  electrical: ElectricalData | null;
  ifcBytes: Uint8Array | null;
  /** Original IFC file name, or `model.ifc` for containers written without it. */
  ifcName: string;
  /** Реестр оборудования открытого проекта: снимки моделей и графика. */
  equipment: ProjectEquipmentRegistry;
}

export interface UnifiedOptions {
  parseProject: (text: string) => Project;
}

/** ID проекта текущей сессии. Контейнер однодокументный: это метаданные, не модель. */
let activeProjectId: string | null = null;
/** Последняя сохранённая или открытая ревизия проекта: повторное сохранение повышает её. */
let activeProjectRevision: number | null = null;
/** Реестр открытого проекта: сохранённые снимки не переезжают на новую ревизию. */
let activeEquipment: ProjectEquipmentRegistry | null = null;
const DOCUMENT_ID = 'board-main';

function generatedProjectId(): string {
  return 'proj-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
}

/** После открытия DINPROJ overlay и ID проекта принадлежат открытому файлу. */
export function adoptUnifiedProject(
  equipment: ProjectEquipmentRegistry,
  projectId: string,
  projectRevision: number,
): void {
  activeProjectId = projectId;
  activeProjectRevision = projectRevision;
  activeEquipment = equipment;
  setProjectEquipmentOverlay(equipment, projectId);
}

/** Новый JSON-проект или незаполненный редактор: чужое оборудование не наследуется. */
export function resetUnifiedProject(): void {
  activeProjectId = null;
  activeProjectRevision = null;
  activeEquipment = null;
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
  // Ревизия проекта отражает изменения: первая запись — 1, повторная — +1.
  const projectRevision = activeProjectRevision === null ? 1 : activeProjectRevision + 1;
  const equipment = devicesOf(project).length
    ? buildProjectEquipment({
      boards: [{ documentId: DOCUMENT_ID, devices: devicesOf(project) }],
      index: getLibraryIndex(),
      previous: activeEquipment,
    })
    : emptyProjectEquipment();
  const projectFile = createProjectFile({
    projectId,
    name: project.title || 'Проект',
    modules: projectModules([{
      documentId: DOCUMENT_ID,
      kind: 'board',
      name: project.title || 'Щит',
      buildingId: null,
    }]),
    library: {
      format: 'din-studio-library',
      version: 3,
      revision: getLibraryIndex().revision,
    },
    equipment,
    metadata: payload.electrical ? { electrical: payload.electrical } : {},
  });
  const { bytes, manifest } = await packProjectV3({
    project: projectFile,
    documents: [{
      documentId: DOCUMENT_ID,
      kind: 'board',
      content: {
        schema: 'dinproj.board',
        schemaVersion: 1,
        documentId: DOCUMENT_ID,
        projectId,
        project,
        extensions: {},
      },
    }],
    ifcBytes: payload.ifcBytes ?? null,
    ifcName: payload.ifcBytes ? normalizeIfcName(payload.ifcName) : null,
    generator: 'din-studio/alpha-8',
    projectRevision,
  });
  activeProjectId = projectId;
  activeProjectRevision = projectRevision;
  activeEquipment = equipment;
  return { bytes, manifest };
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
  const content = board.content;
  if (!isRecord(content) || !isRecord(content.project)) {
    throw new Error('Документ щита не содержит проект: ' + board.documentId + '.');
  }
  const project = options.parseProject(JSON.stringify(content.project));
  if (content.projectId !== opened.project.projectId) {
    throw new Error('projectId документа и project.json не совпадают.');
  }
  activeProjectId = opened.project.projectId;
  activeProjectRevision = opened.manifest.projectRevision;
  return {
    project,
    manifest: opened.manifest,
    electrical: electricalOf(opened.project),
    ifcBytes: opened.ifcBytes,
    ifcName: normalizeIfcName(opened.ifcName ?? DEFAULT_IFC_NAME),
    equipment: opened.project.equipment,
  };
}
