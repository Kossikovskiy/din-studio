// Alpha 8 · пакет I: дерево проекта из реестра документов.
//
// Чистая функция без React/DOM/транспорта: оболочка получает готовое дерево
// «проект → здания → щиты», а содержимое активного щита добавляет редактор.
// Принадлежность щита зданию приходит из связей реестра (`buildingId`), а не
// дублируется в содержимом документа.

import type { TreeNode } from '../adapter/contract.ts';

/** Описание документа реестра; совпадает с `CoreDocumentInfo` без ревизии. */
export interface ProjectDocumentInfo {
  readonly documentId: string;
  readonly kind: string;
  readonly name: string;
  readonly buildingId: string | null;
}

export interface ProjectTreeInput {
  readonly projectTitle: string;
  readonly documents: readonly ProjectDocumentInfo[];
  readonly activeDocumentId: string | null;
  /** Поддерево активного щита (оборудование, провода, слои). */
  readonly panelChildren?: readonly TreeNode[];
}

/** Узел щита: активный щит раскрывает своё содержимое. */
export function boardNode(
  document: ProjectDocumentInfo,
  activeDocumentId: string | null,
  panelChildren: readonly TreeNode[] = [],
): TreeNode {
  const active = document.documentId === activeDocumentId && panelChildren.length > 0;
  return {
    id: `board:${document.documentId}`,
    label: document.name,
    kind: 'board',
    ...(active ? { children: panelChildren } : {}),
  };
}

/**
 * Дерево проекта. Если реестр пуст (JSON/DINPROJ v1 или новый проект),
 * сохраняется прежняя структура одного документа.
 */
export function buildProjectTree(input: ProjectTreeInput): TreeNode[] {
  const boards = input.documents.filter((document) => document.kind === 'board');
  const buildings = input.documents.filter((document) => document.kind === 'building');
  const panelChildren = input.panelChildren ?? [];
  if (!boards.length && !buildings.length) {
    return [{
      id: 'project:active',
      label: input.projectTitle || 'Проект',
      kind: 'project',
      ...(panelChildren.length ? { children: panelChildren } : {}),
    }];
  }
  const assigned = new Set<string>();
  const buildingNodes: TreeNode[] = buildings.map((building) => {
    const children = boards.filter((board) => board.buildingId === building.documentId);
    for (const board of children) assigned.add(board.documentId);
    return {
      id: `building:${building.documentId}`,
      label: building.name,
      kind: 'building',
      ...(children.length
        ? { children: children.map((board) => boardNode(board, input.activeDocumentId, panelChildren)) }
        : {}),
    };
  });
  // Щиты без здания (в том числе после удаления здания) остаются в проекте.
  const loose = boards.filter((board) => !assigned.has(board.documentId));
  const children = [
    ...buildingNodes,
    ...loose.map((board) => boardNode(board, input.activeDocumentId, panelChildren)),
  ];
  return [{
    id: 'project:active',
    label: input.projectTitle || 'Проект',
    kind: 'project',
    ...(children.length ? { children } : {}),
  }];
}
