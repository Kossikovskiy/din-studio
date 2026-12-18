// Alpha 8 · пакет D: узкий мост между действующим редактором и адаптером.
// Модуль не содержит предметной модели: только типы, реестр активного
// редактора и реестр применённых commandId владельца транзакций.
// Реализацию даёт main.tsx, используя существующие обработчики и commit().

import type { AppliedCommandLedger } from '../adapter/guards.ts';
import type { ObjectKind, TreeNode } from '../adapter/contract.ts';
import type { Project } from '../model.ts';
import type { View } from '../Board.tsx';

/**
 * Контейнеры оболочки, в которые редактор помещает свои рабочие панели через
 * React portals. Редактор остаётся владельцем содержимого; оболочка задаёт
 * только место и размер.
 */
export interface PanelEditorSlots {
  readonly catalog: HTMLElement | null;
  readonly toolbar: HTMLElement | null;
  readonly board: HTMLElement | null;
  readonly inspector: HTMLElement | null;
  readonly status: HTMLElement | null;
  readonly swapDocks?: () => void;
  readonly docksSwapped?: boolean;
}

export interface EditorSelectionInfo {
  readonly kind: ObjectKind | null;
  readonly id: string | null;
  readonly label: string;
}

export interface PanelEditorInfo {
  /** Поколение сессии редактора (src/session.ts), растёт при смене проекта. */
  readonly generation: number;
  readonly title: string;
  readonly dirty: boolean;
  readonly revision: number;
  readonly view: View;
  readonly selection: EditorSelectionInfo;
  readonly status: string;
  readonly warnings: readonly string[];
  readonly coords: string;
  readonly tree: readonly TreeNode[];
  /** Активный щит открытой v2-сессии (null — одиночный проект или нет щита). */
  readonly activeDocumentId: string | null;
  /** Доступна ли структура проекта: реестр зданий и щитов. */
  readonly structureEnabled: boolean;
  readonly capabilities: EditorCapabilities;
  readonly deviceCount: number;
  readonly wireCount: number;
  readonly mountCount: number;
}

/** Действия оболочки, которые делегируются существующим обработчикам редактора. */
export type EditorAction =
  | 'delete' | 'duplicate' | 'group' | 'ungroup'
  | 'copy' | 'cut' | 'paste' | 'selectAll' | 'fit'
  | 'tool.select' | 'tool.wire' | 'tool.pan' | 'reveal' | 'specification';

export interface EditorTarget {
  readonly kind: ObjectKind;
  readonly id: string;
}

/** Доступность действий сообщает редактор — второй авторитетный store не нужен. */
export interface EditorCapabilities {
  readonly hasDocument: boolean;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly hasSelection: boolean;
  readonly multipleSelection: boolean;
  readonly hasClipboard: boolean;
  readonly canGroup: boolean;
  readonly canUngroup: boolean;
  readonly canAddEquipment: boolean;
}

export interface PanelEditorCommands {
  /** Возвращает ID созданного устройства или null при отказе. */
  addDevice(modelId: string, position?: { x: number; y: number }): string | null;
  moveDevices(ids: readonly string[], delta: { x: number; y: number }): string[] | null;
  removeDevices(ids: readonly string[]): string[] | null;
  addWire(from: { device: string; side: 'top' | 'bottom'; pole: number; contactId?: string }, to: { device: string; side: 'top' | 'bottom'; pole: number; contactId?: string }): string | null;
  removeWires(ids: readonly string[]): string[] | null;
}

/**
 * Единственный владелец предметных данных остаётся в редакторе. Мост только
 * передаёт запросы и читает согласованное представление для оболочки.
 */
export interface PanelEditorHandle {
  readonly commands: PanelEditorCommands;
  readonly ledger: AppliedCommandLedger;
  getInfo(): PanelEditorInfo;
  getProject(): Project;
  subscribe(listener: () => void): () => void;
  select(kind: ObjectKind | null, id: string | null): boolean;
  /** Один вызов существующего обработчика редактора; без копирования логики. */
  runAction(action: EditorAction, target?: EditorTarget): boolean;
  setView(view: View): void;
  canUndo(): boolean;
  canRedo(): boolean;
  undo(): number | null;
  redo(): number | null;
  newProject(): void;
  openProject(): void;
  /** Структура проекта: выбор щита и операции над реестром документов. */
  selectDocument(documentId: string): void;
  createBuilding(): void;
  createBoard(buildingId: string | null): void;
  renameDocument(documentId: string, title: string): void;
  deleteDocument(documentId: string): void;
  /** Единое сохранение: v2 — ревизией, JSON/DINPROJ v1 — на месте; «как» — копия v2. */
  save(saveAs?: boolean): void;
  setTitle(title: string): void;
}

let active: PanelEditorHandle | null = null;
const listeners = new Set<() => void>();

/** Регистрирует текущий экземпляр редактора; повторная регистрация заменяет прежний. */
export function setEditorHandle(handle: PanelEditorHandle | null): void {
  active = handle;
  for (const listener of listeners) listener();
}

export function getEditorHandle(): PanelEditorHandle | null {
  return active;
}

export function subscribeEditor(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
