import assert from 'node:assert/strict';
import test from 'node:test';
import { buildProjectTree } from '../src/shell/project-tree.ts';

const device = { id: 'device:dev-1', label: 'QF1', kind: 'device' };

test('пустой реестр сохраняет структуру одного документа', () => {
  const tree = buildProjectTree({
    projectTitle: 'Проект',
    documents: [],
    activeDocumentId: null,
    panelChildren: [device],
  });
  assert.equal(tree.length, 1);
  assert.equal(tree[0].kind, 'project');
  assert.deepEqual(tree[0].children, [device]);
});

test('два здания и щиты в них отображаются по принадлежности', () => {
  const documents = [
    { documentId: 'building-a', kind: 'building', name: 'Здание A', buildingId: null },
    { documentId: 'building-b', kind: 'building', name: 'Здание B', buildingId: null },
    { documentId: 'board-1', kind: 'board', name: 'Щит 1', buildingId: 'building-a' },
    { documentId: 'board-2', kind: 'board', name: 'Щит 2', buildingId: 'building-b' },
  ];
  const tree = buildProjectTree({ projectTitle: 'Проект', documents, activeDocumentId: 'board-2' });
  const project = tree[0];
  assert.equal(project.kind, 'project');
  const buildings = project.children ?? [];
  assert.deepEqual(buildings.map((node) => node.id), ['building:building-a', 'building:building-b']);
  assert.deepEqual((buildings[0].children ?? []).map((node) => node.id), ['board:board-1']);
  assert.deepEqual((buildings[1].children ?? []).map((node) => node.id), ['board:board-2']);
});

test('содержимое раскрывает только активный щит', () => {
  const documents = [
    { documentId: 'board-1', kind: 'board', name: 'Щит 1', buildingId: null },
    { documentId: 'board-2', kind: 'board', name: 'Щит 2', buildingId: null },
  ];
  const tree = buildProjectTree({
    projectTitle: 'Проект',
    documents,
    activeDocumentId: 'board-2',
    panelChildren: [device],
  });
  const boards = tree[0].children ?? [];
  assert.equal(boards[0].id, 'board:board-1');
  assert.equal(boards[0].children, undefined);
  assert.equal(boards[1].id, 'board:board-2');
  assert.deepEqual(boards[1].children, [device]);
});

test('щит без здания остаётся в проекте после удаления здания', () => {
  const documents = [
    { documentId: 'building-a', kind: 'building', name: 'Здание A', buildingId: null },
    { documentId: 'board-1', kind: 'board', name: 'Щит 1', buildingId: 'building-a' },
    { documentId: 'board-2', kind: 'board', name: 'Щит 2', buildingId: null },
    { documentId: 'board-3', kind: 'board', name: 'Щит 3', buildingId: 'удалённое-здание' },
  ];
  const tree = buildProjectTree({ projectTitle: 'Проект', documents, activeDocumentId: 'board-1' });
  const children = tree[0].children ?? [];
  assert.deepEqual(children.map((node) => node.id), ['building:building-a', 'board:board-2', 'board:board-3']);
  assert.deepEqual((children[0].children ?? []).map((node) => node.id), ['board:board-1']);
});

test('идентификаторы узлов стабильны и не зависят от порядка', () => {
  const first = buildProjectTree({
    projectTitle: 'Проект',
    documents: [
      { documentId: 'board-1', kind: 'board', name: 'Щит 1', buildingId: null },
      { documentId: 'board-2', kind: 'board', name: 'Щит 2', buildingId: null },
    ],
    activeDocumentId: 'board-1',
  });
  const second = buildProjectTree({
    projectTitle: 'Другое имя',
    documents: [
      { documentId: 'board-2', kind: 'board', name: 'Щит 2', buildingId: null },
      { documentId: 'board-1', kind: 'board', name: 'Щит 1', buildingId: null },
    ],
    activeDocumentId: 'board-1',
  });
  assert.deepEqual(first.map((node) => node.id), second.map((node) => node.id));
  assert.equal(first[0].children?.length, 2);
});
