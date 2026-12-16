// Alpha 8 · пакет B: минимальные тесты типизированного контракта адаптера
// Щитовой. Проверяют разделение идентификаторов, составные ключи, правила
// generation/documentRevision, идемпотентность commandId, делегирование
// Undo/Redo владельцу и отсутствие зависимостей от React/DOM/транспорта.
// Рабочий редактор (main.tsx/Board.tsx/model.ts) этими тестами не подменяется.

import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

import { ADAPTER_CONTRACT_VERSION, ADAPTER_KIND } from '../src/adapter/contract.ts';
import {
  canonicalArgs,
  commandId,
  createContractGuard,
  deepFreeze,
  DEFAULT_COMMAND_DEDUP_LIMIT,
  documentId,
  documentKeyKey,
  documentRevision,
  generation,
  localId,
  makeObjectRef,
  objectKey,
  objectRefInDocument,
  projectId,
  projectRevision,
  sameDocumentKey,
  snapshotIsCurrent,
} from '../src/adapter/guards.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const P1 = projectId('project-a');
const P2 = projectId('project-b');
const D1 = documentId('doc-1');
const D2 = documentId('doc-2');
const G1 = generation(1);

const rev = (n) => documentRevision(n);
const projRev = (n) => projectRevision(n);
const cmd = (s) => commandId(s);
const lid = (s) => localId(s);

function docRef(project = P1, document = D1, gen = G1) {
  return { projectId: project, documentId: document, kind: 'panel', generation: gen };
}

function emptyHistory() {
  return {
    canUndo: () => false,
    canRedo: () => false,
    undo: () => {
      throw new Error('Владелец истории не должен вызываться при пустой истории.');
    },
    redo: () => {
      throw new Error('Владелец истории не должен вызываться при пустой истории.');
    },
  };
}

function makeHistoryOwner(initialRevision, previousRevisions = []) {
  const past = [...previousRevisions];
  const future = [];
  const calls = { undo: 0, redo: 0 };
  let current = initialRevision;
  return {
    calls,
    past,
    future,
    canUndo: () => past.length > 0,
    canRedo: () => future.length > 0,
    undo: () => {
      calls.undo += 1;
      if (!past.length) return null;
      future.push(current);
      current = past.pop();
      return rev(current);
    },
    redo: () => {
      calls.redo += 1;
      if (!future.length) return null;
      past.push(current);
      current = future.pop();
      return rev(current);
    },
  };
}

function activeGuard(history = emptyHistory(), revisions = { project: 1, document: 1 }, document = D1) {
  const guard = createContractGuard({ projectId: P1, generation: G1 });
  const activated = guard.activate({
    documentId: document,
    projectRevision: projRev(revisions.project),
    documentRevision: rev(revisions.document),
    history,
  });
  assert.equal(activated.status, 'applied');
  return guard;
}

test('B-01: идентификаторы и ревизии валидируются и остаются раздельными значениями', () => {
  assert.equal(projectId('p1'), 'p1');
  assert.equal(documentId('doc-1'), 'doc-1');
  assert.equal(localId('id-abc123'), 'id-abc123');
  assert.equal(commandId('cmd-1'), 'cmd-1');
  assert.equal(generation(0), 0);
  assert.equal(projectRevision(0), 0);
  assert.equal(documentRevision(0), 0);

  for (const bad of ['', ' ', 'a b', 'a/b', 'a\\b', '-bad', 'x'.repeat(129)]) {
    assert.throws(() => projectId(bad), /projectId/);
    assert.throws(() => documentId(bad), /documentId/);
    assert.throws(() => commandId(bad), /commandId/);
  }
  assert.throws(() => localId(' "bad"'), /localId/);
  assert.throws(() => generation(-1), /generation/);
  assert.throws(() => generation(1.5), /generation/);
  assert.throws(() => projectRevision(Number.NaN), /projectRevision/);
  assert.throws(() => documentRevision('1'), /documentRevision/);

  assert.equal(ADAPTER_CONTRACT_VERSION, 1);
  assert.equal(ADAPTER_KIND, 'panel');
});

test('B-02: два проекта с одинаковыми localId не создают глобальной коллизии', () => {
  const keyA = { projectId: P1, documentId: D1 };
  const keyB = { projectId: P2, documentId: D1 };
  const refA = makeObjectRef(keyA, 'device', lid('dev-1'));
  const refB = makeObjectRef(keyB, 'device', lid('dev-1'));

  assert.notEqual(documentKeyKey(keyA), documentKeyKey(keyB));
  assert.notEqual(objectKey(refA), objectKey(refB));
  assert.equal(objectRefInDocument(refA, keyA), true);
  assert.equal(objectRefInDocument(refB, keyA), false);
  assert.equal(sameDocumentKey(keyA, keyB), false);

  // Другой документ или другой вид объекта в том же проекте — тоже другой ключ.
  const otherDoc = makeObjectRef({ projectId: P1, documentId: D2 }, 'device', lid('dev-1'));
  const otherKind = makeObjectRef(keyA, 'wire', lid('dev-1'));
  assert.notEqual(objectKey(refA), objectKey(otherDoc));
  assert.notEqual(objectKey(refA), objectKey(otherKind));
  assert.equal(objectRefInDocument(otherDoc, keyA), false);
});

test('B-03: execute применяет команду один раз; повтор commandId не дублирует транзакцию', () => {
  const guard = activeGuard(emptyHistory(), { project: 1, document: 5 });
  const request = {
    commandId: cmd('cmd-1'),
    name: 'device.add',
    args: { modelId: 'ekf-model-1' },
    document: docRef(),
    expectedRevision: rev(5),
  };
  let calls = 0;
  const apply = (_request, current) => {
    calls += 1;
    assert.equal(current.documentRevision, 5);
    return {
      status: 'applied',
      value: { id: lid('dev-1') },
      documentRevision: rev(6),
      historyRecorded: true,
    };
  };

  const first = guard.execute(request, apply);
  assert.equal(first.status, 'applied');
  assert.equal(first.commandId, request.commandId);
  assert.deepEqual(first.value, { id: lid('dev-1') });
  assert.equal(first.documentRevision, 6);
  assert.equal(guard.document.documentRevision, 6);

  // Повтор того же commandId приходит с прежней expectedRevision — это retry,
  // а не конфликт: возвращается сохранённый результат, apply не вызывается.
  const second = guard.execute(request, apply);
  assert.equal(second.status, 'applied');
  assert.equal(second.documentRevision, 6);
  assert.deepEqual(second.value, { id: lid('dev-1') });
  assert.equal(calls, 1);
  assert.equal(guard.document.documentRevision, 6);
});

test('B-04: устаревшая documentRevision даёт conflict с текущей ревизией без изменения документа', () => {
  const guard = activeGuard(emptyHistory(), { project: 1, document: 5 });
  let calls = 0;
  const apply = () => {
    calls += 1;
    return {
      status: 'applied',
      value: { id: lid('dev-1') },
      documentRevision: rev(6),
      historyRecorded: true,
    };
  };

  const stale = guard.execute(
    {
      commandId: cmd('cmd-2'),
      name: 'device.add',
      args: { modelId: 'ekf-model-1' },
      document: docRef(),
      expectedRevision: rev(4),
    },
    apply,
  );
  assert.equal(stale.status, 'conflict');
  assert.equal(stale.error.code, 'stale-revision');
  assert.equal(stale.error.retryable, true);
  assert.equal(stale.currentRevision, 5);
  assert.equal(calls, 0);
  assert.equal(guard.document.documentRevision, 5);

  // Конфликт не «сжигает» commandId: исправленная ревизия применяется.
  const retried = guard.execute(
    {
      commandId: cmd('cmd-2'),
      name: 'device.add',
      args: { modelId: 'ekf-model-1' },
      document: docRef(),
      expectedRevision: rev(5),
    },
    apply,
  );
  assert.equal(retried.status, 'applied');
  assert.equal(calls, 1);
  assert.equal(retried.documentRevision, 6);
});

test('B-05: commandId нельзя переиспользовать для другой команды', () => {
  const guard = activeGuard(emptyHistory(), { project: 1, document: 1 });
  const add = {
    commandId: cmd('cmd-1'),
    name: 'device.add',
    args: { modelId: 'ekf-model-1' },
    document: docRef(),
    expectedRevision: rev(1),
  };
  const applied = guard.execute(add, () => ({
    status: 'applied',
    value: { id: lid('dev-1') },
    documentRevision: rev(2),
    historyRecorded: true,
  }));
  assert.equal(applied.status, 'applied');

  const reuse = guard.execute(
    {
      commandId: cmd('cmd-1'),
      name: 'device.remove',
      args: { ids: [lid('dev-1')] },
      document: docRef(),
      expectedRevision: rev(2),
    },
    () => {
      throw new Error('Другая команда не должна выполняться под тем же commandId.');
    },
  );
  assert.equal(reuse.status, 'conflict');
  assert.equal(reuse.error.code, 'command-id-reused');
  assert.equal(reuse.currentRevision, 2);
});

test('B-06: generation и ключ документа проверяются до применения', () => {
  const guard = activeGuard(emptyHistory(), { project: 1, document: 3 });
  const never = () => {
    throw new Error('apply не должен вызываться при неверной адресации.');
  };

  const staleGeneration = guard.execute(
    {
      commandId: cmd('cmd-gen'),
      name: 'device.remove',
      args: { ids: [] },
      document: docRef(P1, D1, generation(0)),
      expectedRevision: rev(3),
    },
    never,
  );
  assert.equal(staleGeneration.status, 'unavailable');
  assert.equal(staleGeneration.error.code, 'stale-generation');

  const staleGenerationActive = guard.execute(
    {
      commandId: cmd('cmd-gen-2'),
      name: 'device.remove',
      args: { ids: [] },
      document: docRef(P1, D1, G1),
      expectedRevision: rev(3),
    },
    (request) => {
      assert.equal(request.document.projectId, P1);
      return { status: 'applied', value: { ids: [] }, historyRecorded: true };
    },
  );
  // Активная generation ещё текущая — команда применяется; ревизия не меняется.
  assert.equal(staleGenerationActive.status, 'applied');
  assert.equal(staleGenerationActive.documentRevision, 3);

  const wrongDocumentId = guard.execute(
    {
      commandId: cmd('cmd-doc'),
      name: 'device.remove',
      args: { ids: [] },
      document: docRef(P1, D2, G1),
      expectedRevision: rev(3),
    },
    never,
  );
  assert.equal(wrongDocumentId.status, 'forbidden');
  assert.equal(wrongDocumentId.error.code, 'wrong-document');

  const wrongProject = guard.execute(
    {
      commandId: cmd('cmd-proj'),
      name: 'device.remove',
      args: { ids: [] },
      document: docRef(P2, D1, G1),
      expectedRevision: rev(3),
    },
    never,
  );
  assert.equal(wrongProject.status, 'forbidden');
  assert.equal(wrongProject.error.code, 'wrong-document');

  assert.equal(guard.isCurrentGeneration(G1), true);
  assert.equal(guard.isCurrentGeneration(generation(2)), false);
  const next = guard.switchGeneration(generation(2));
  assert.equal(next, 2);
  assert.equal(guard.isCurrentGeneration(G1), false);
  assert.equal(guard.isCurrentGeneration(generation(2)), true);
  assert.equal(guard.document, null);
  assert.equal(guard.lifecycle, 'attached');

  const afterSwitch = guard.execute(
    {
      commandId: cmd('cmd-old'),
      name: 'device.remove',
      args: { ids: [] },
      document: docRef(P1, D1, G1),
      expectedRevision: rev(3),
    },
    never,
  );
  assert.equal(afterSwitch.status, 'unavailable');
  assert.equal(afterSwitch.error.code, 'stale-generation');
});

test('B-07: жизненный цикл — до активации, после деактивации и после dispose', () => {
  const guard = createContractGuard({ projectId: P1, generation: G1 });
  assert.equal(guard.lifecycle, 'attached');
  assert.equal(guard.document, null);

  const beforeActivate = guard.execute(
    {
      commandId: cmd('cmd-before'),
      name: 'device.remove',
      args: { ids: [] },
      document: docRef(),
      expectedRevision: rev(1),
    },
    () => {
      throw new Error('Документ не активирован.');
    },
  );
  assert.equal(beforeActivate.status, 'unavailable');
  assert.equal(beforeActivate.error.code, 'not-active');

  const history = emptyHistory();
  const activated = guard.activate({
    documentId: D1,
    projectRevision: projRev(1),
    documentRevision: rev(1),
    history,
  });
  assert.equal(activated.status, 'applied');
  assert.equal(guard.lifecycle, 'active');
  assert.equal(guard.document.documentId, D1);
  assert.equal(guard.document.kind, 'panel');
  assert.equal(guard.document.generation, G1);
  assert.equal(guard.document.projectId, P1);
  assert.equal(Object.isFrozen(guard.document), true);

  guard.deactivate();
  assert.equal(guard.lifecycle, 'attached');
  assert.equal(guard.document, null);

  const afterDeactivate = guard.execute(
    {
      commandId: cmd('cmd-after-deactivate'),
      name: 'device.remove',
      args: { ids: [] },
      document: docRef(),
      expectedRevision: rev(1),
    },
    () => {
      throw new Error('Документ деактивирован.');
    },
  );
  assert.equal(afterDeactivate.status, 'unavailable');
  assert.equal(afterDeactivate.error.code, 'not-active');

  guard.dispose();
  guard.dispose();
  assert.equal(guard.lifecycle, 'disposed');
  assert.equal(guard.document, null);

  const afterDispose = guard.execute(
    {
      commandId: cmd('cmd-after-dispose'),
      name: 'device.remove',
      args: { ids: [] },
      document: docRef(),
      expectedRevision: rev(1),
    },
    () => {
      throw new Error('Адаптер освобождён.');
    },
  );
  assert.equal(afterDispose.status, 'unavailable');
  assert.equal(afterDispose.error.code, 'disposed');

  const activateAfterDispose = guard.activate({
    documentId: D1,
    projectRevision: projRev(1),
    documentRevision: rev(1),
    history,
  });
  assert.equal(activateAfterDispose.status, 'unavailable');
  assert.equal(activateAfterDispose.error.code, 'disposed');
});

test('B-08: Undo/Redo делегируются владельцу документа; второй журнал не создаётся', () => {
  const owner = makeHistoryOwner(3, [1, 2]);
  const guard = activeGuard(owner, { project: 1, document: 3 });

  // У guard нет собственных стеков истории — только делегат и состояние ревизии.
  const guardKeys = Object.keys(guard);
  assert.equal(guardKeys.some((key) => /past|future|history|stack/i.test(key)), false);

  const undoRequest = {
    commandId: cmd('undo-1'),
    document: docRef(),
    expectedRevision: rev(3),
  };
  const first = guard.undo(undoRequest);
  assert.equal(first.status, 'applied');
  assert.equal(first.value, 2);
  assert.equal(first.documentRevision, 2);
  assert.equal(owner.calls.undo, 1);
  assert.equal(guard.document.documentRevision, 2);

  // Повтор commandId не откатывает документ ещё раз.
  const repeated = guard.undo(undoRequest);
  assert.equal(repeated.status, 'applied');
  assert.equal(repeated.documentRevision, 2);
  assert.equal(owner.calls.undo, 1);

  const second = guard.undo({
    commandId: cmd('undo-2'),
    document: docRef(),
    expectedRevision: rev(2),
  });
  assert.equal(second.status, 'applied');
  assert.equal(second.documentRevision, 1);
  assert.equal(owner.calls.undo, 2);

  const redo = guard.redo({
    commandId: cmd('redo-1'),
    document: docRef(),
    expectedRevision: rev(1),
  });
  assert.equal(redo.status, 'applied');
  assert.equal(redo.documentRevision, 2);
  assert.equal(owner.calls.redo, 1);

  // Устаревшая ревизия для undo — conflict, владелец не вызывается.
  const staleUndo = guard.undo({
    commandId: cmd('undo-stale'),
    document: docRef(),
    expectedRevision: rev(1),
  });
  assert.equal(staleUndo.status, 'conflict');
  assert.equal(staleUndo.error.code, 'stale-revision');
  assert.equal(staleUndo.currentRevision, 2);
  assert.equal(owner.calls.undo, 2);

  // Пустая история: unavailable/history-empty, вызов undo у владельца не происходит.
  const emptyGuard = activeGuard(emptyHistory(), { project: 1, document: 1 });
  const nothing = emptyGuard.undo({
    commandId: cmd('undo-empty'),
    document: docRef(),
    expectedRevision: rev(1),
  });
  assert.equal(nothing.status, 'unavailable');
  assert.equal(nothing.error.code, 'history-empty');
});

test('B-09: история двух документов независима и не смешивается с localId', () => {
  const ownerA = makeHistoryOwner(2, [1]);
  const ownerB = makeHistoryOwner(5, [4]);
  const guard = activeGuard(ownerA, { project: 1, document: 2 }, D1);

  const undoA = guard.undo({
    commandId: cmd('undo-a'),
    document: docRef(P1, D1, G1),
    expectedRevision: rev(2),
  });
  assert.equal(undoA.status, 'applied');
  assert.equal(undoA.documentRevision, 1);
  assert.equal(ownerA.calls.undo, 1);
  assert.equal(ownerB.calls.undo, 0);

  guard.deactivate();
  const activatedB = guard.activate({
    documentId: D2,
    projectRevision: projRev(1),
    documentRevision: rev(5),
    history: ownerB,
  });
  assert.equal(activatedB.status, 'applied');
  assert.equal(guard.document.documentId, D2);

  // Ссылка на прежний документ отклоняется: локальный ID другого документа не подходит.
  const wrongDoc = guard.undo({
    commandId: cmd('undo-a-again'),
    document: docRef(P1, D1, G1),
    expectedRevision: rev(2),
  });
  assert.equal(wrongDoc.status, 'forbidden');
  assert.equal(wrongDoc.error.code, 'wrong-document');
  assert.equal(ownerA.calls.undo, 1);

  const undoB = guard.undo({
    commandId: cmd('undo-b'),
    document: docRef(P1, D2, G1),
    expectedRevision: rev(5),
  });
  assert.equal(undoB.status, 'applied');
  assert.equal(undoB.documentRevision, 4);
  assert.equal(ownerA.calls.undo, 1);
  assert.equal(ownerB.calls.undo, 1);

  // Возврат к документу A сохраняет его отдельную историю у его владельца.
  guard.deactivate();
  const backToA = guard.activate({
    documentId: D1,
    projectRevision: projRev(1),
    documentRevision: rev(1),
    history: ownerA,
  });
  assert.equal(backToA.status, 'applied');
  const noneLeftInA = guard.undo({
    commandId: cmd('undo-a-none'),
    document: docRef(P1, D1, G1),
    expectedRevision: rev(1),
  });
  assert.equal(noneLeftInA.status, 'unavailable');
  assert.equal(noneLeftInA.error.code, 'history-empty');
  assert.equal(ownerA.calls.undo, 1);
  assert.equal(ownerB.calls.undo, 1);
});

test('B-10 (R1): снимок актуален только для того же проекта, документа, вида и ревизий', () => {
  const state = {
    projectId: P1,
    documentId: D1,
    kind: 'panel',
    generation: G1,
    projectRevision: projRev(4),
    documentRevision: rev(9),
  };
  const snap = {
    projectId: P1,
    documentId: D1,
    kind: 'panel',
    generation: G1,
    projectRevision: projRev(4),
    documentRevision: rev(9),
  };
  assert.equal(snapshotIsCurrent(snap, state), true);

  // R1: другой документ того же проекта с совпадающими номерами ревизий.
  assert.equal(snapshotIsCurrent({ ...snap, documentId: D2 }, state), false);
  // R1: другой проект с совпадающими номерами ревизий.
  assert.equal(snapshotIsCurrent({ ...snap, projectId: P2 }, state), false);
  // Другой вид документа (runtime-проверка защищает и от обхода типов).
  assert.equal(snapshotIsCurrent({ ...snap, kind: 'other' }, state), false);

  // Снимок ревизии N, тогда как документ уже на N+1.
  assert.equal(snapshotIsCurrent({ ...snap, documentRevision: rev(8) }, state), false);
  assert.equal(snapshotIsCurrent({ ...snap, generation: generation(2) }, state), false);
  assert.equal(snapshotIsCurrent({ ...snap, projectRevision: projRev(5) }, state), false);
});

test('B-11: контракт не зависит от React, DOM, транспорта и рабочей Щитовой', () => {
  const contractSource = readFileSync(resolve(root, 'src/adapter/contract.ts'), 'utf8').replace(/\r\n?/g, '\n');
  const guardsSource = readFileSync(resolve(root, 'src/adapter/guards.ts'), 'utf8').replace(/\r\n?/g, '\n');

  // contract.ts — только типы и константы, без runtime-импортов.
  assert.doesNotMatch(contractSource, /^\s*import\s/m);

  // guards.ts использует только type-импорт контракта (стирается Node/сборкой).
  const imports = [...guardsSource.matchAll(/^\s*import\b[^;]*;/gm)].map((match) => match[0]);
  assert.equal(imports.length, 1);
  assert.match(imports[0], /^\s*import\s+type\b/);
  assert.match(imports[0], /from\s+'\.\/contract'/);
  assert.doesNotMatch(imports[0], /model|main|Board|session|dinproj|react/i);

  // Проверяем код без комментариев: в комментариях допустимо упоминать React/DOM.
  const stripComments = (source) =>
    source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const forbidden =
    /\b(?:react|react-dom|HTMLElement|SVGElement|Window|localStorage|indexedDB|navigator|fetch|WebSocket|XMLHttpRequest|postMessage|MessageChannel|Worker)\b/;
  for (const source of [contractSource, guardsSource]) {
    assert.doesNotMatch(stripComments(source), forbidden);
  }
  // Модуль не подключён к продуктивному main.tsx (пакет B — только контракт).
  const mainSource = readFileSync(resolve(root, 'src/main.tsx'), 'utf8');
  assert.doesNotMatch(mainSource, /from\s+['"]\.\/adapter\//);
});

test('B-12 (R2): идентичность команды включает канонические аргументы, порядок ключей не важен', () => {
  // Канонизация: сортировка ключей, undefined-свойства как отсутствие, порядок массива значим.
  assert.equal(canonicalArgs({ a: 1, b: { c: 2, d: 3 } }), canonicalArgs({ b: { d: 3, c: 2 }, a: 1 }));
  assert.equal(canonicalArgs({ modelId: 'm' }), canonicalArgs({ modelId: 'm', position: undefined }));
  assert.notEqual(canonicalArgs({ a: [1, 2] }), canonicalArgs({ a: [2, 1] }));
  assert.notEqual(canonicalArgs({ a: '1' }), canonicalArgs({ a: 1 }));
  const cyclic = {};
  cyclic.self = cyclic;
  assert.throws(() => canonicalArgs(cyclic), /Циклические/);
  assert.throws(() => canonicalArgs({ position: { x: Number.NaN, y: 0 } }), /конечными/);

  const guard = activeGuard(emptyHistory(), { project: 1, document: 1 });
  let calls = 0;
  const apply = (request) => {
    calls += 1;
    return {
      status: 'applied',
      value: { id: lid(`dev-${calls}`) },
      documentRevision: rev(calls + 1),
      historyRecorded: true,
    };
  };

  const first = guard.execute(
    {
      commandId: cmd('cmd-args-1'),
      name: 'device.add',
      args: { modelId: 'm1', position: { x: 10, y: 20 } },
      document: docRef(),
      expectedRevision: rev(1),
    },
    apply,
  );
  assert.equal(first.status, 'applied');
  assert.equal(first.documentRevision, 2);
  assert.equal(calls, 1);

  // Тот же commandId, те же аргументы в другом порядке ключей — это повтор.
  const retry = guard.execute(
    {
      commandId: cmd('cmd-args-1'),
      name: 'device.add',
      args: { position: { y: 20, x: 10 }, modelId: 'm1' },
      document: docRef(),
      expectedRevision: rev(1),
    },
    apply,
  );
  assert.equal(retry.status, 'applied');
  assert.equal(retry.documentRevision, 2);
  assert.deepEqual(retry.value, first.value);
  assert.equal(calls, 1);

  // Тот же commandId с другим modelId — типизированный отказ, не результат первой операции.
  const differentModel = guard.execute(
    {
      commandId: cmd('cmd-args-1'),
      name: 'device.add',
      args: { modelId: 'm2', position: { x: 10, y: 20 } },
      document: docRef(),
      expectedRevision: rev(2),
    },
    apply,
  );
  assert.equal(differentModel.status, 'conflict');
  assert.equal(differentModel.error.code, 'command-id-reused');
  assert.equal(differentModel.currentRevision, 2);
  assert.equal(calls, 1);

  // Изменение вложенного аргумента тоже отклоняется.
  const differentPosition = guard.execute(
    {
      commandId: cmd('cmd-args-1'),
      name: 'device.add',
      args: { modelId: 'm1', position: { x: 10, y: 21 } },
      document: docRef(),
      expectedRevision: rev(2),
    },
    apply,
  );
  assert.equal(differentPosition.status, 'conflict');
  assert.equal(differentPosition.error.code, 'command-id-reused');
  assert.equal(calls, 1);

  // Разные целевые объекты в аргументах под одним commandId — отказ.
  const moveKnown = guard.execute(
    {
      commandId: cmd('cmd-args-2'),
      name: 'device.move',
      args: { ids: [lid('dev-1')], delta: { x: 1, y: 0 } },
      document: docRef(),
      expectedRevision: rev(2),
    },
    apply,
  );
  assert.equal(moveKnown.status, 'applied');
  assert.equal(calls, 2);
  const moveOtherTarget = guard.execute(
    {
      commandId: cmd('cmd-args-2'),
      name: 'device.move',
      args: { ids: [lid('dev-2')], delta: { x: 1, y: 0 } },
      document: docRef(),
      expectedRevision: rev(2),
    },
    apply,
  );
  assert.equal(moveOtherTarget.status, 'conflict');
  assert.equal(moveOtherTarget.error.code, 'command-id-reused');
  assert.equal(calls, 2);
});

test('B-13 (R3): кэш commandId переживает повторную активацию и не отдаёт устаревший результат', () => {
  const guard = activeGuard(emptyHistory(), { project: 1, document: 2 });
  let calls = 0;
  const apply = () => {
    calls += 1;
    return {
      status: 'applied',
      value: { id: lid('dev-1') },
      documentRevision: rev(3),
      historyRecorded: true,
    };
  };
  const request = {
    commandId: cmd('cmd-reactivate'),
    name: 'device.add',
    args: { modelId: 'm1' },
    document: docRef(),
    expectedRevision: rev(2),
  };
  const first = guard.execute(request, apply);
  assert.equal(first.status, 'applied');
  assert.equal(calls, 1);
  assert.equal(guard.cachedCommands, 1);

  // Деактивация не уничтожает кэш текущей generation.
  guard.deactivate();
  assert.equal(guard.cachedCommands, 1);
  const reactivated = guard.activate({
    documentId: D1,
    projectRevision: projRev(1),
    documentRevision: rev(3),
    history: emptyHistory(),
  });
  assert.equal(reactivated.status, 'applied');
  assert.equal(guard.cachedCommands, 1);

  // Replay идентичной команды после реактивации: результат из кэша, apply не вызывается.
  const replay = guard.execute(request, apply);
  assert.equal(replay.status, 'applied');
  assert.equal(replay.documentRevision, 3);
  assert.equal(guard.document.documentRevision, replay.documentRevision);
  assert.equal(calls, 1);

  // Повторная активация с другой ревизией: старый результат не отдаётся как applied.
  guard.deactivate();
  const reactivatedOtherRevision = guard.activate({
    documentId: D1,
    projectRevision: projRev(1),
    documentRevision: rev(2),
    history: emptyHistory(),
  });
  assert.equal(reactivatedOtherRevision.status, 'applied');
  const mismatch = guard.execute(request, apply);
  assert.equal(mismatch.status, 'conflict');
  assert.equal(mismatch.error.code, 'stale-revision');
  assert.equal(mismatch.currentRevision, 2);
  assert.equal(calls, 1);
  assert.equal(guard.document.documentRevision, 2);
});

test('B-14 (R3): A → B → A — кэш commandId привязан к документу и ревизии', () => {
  const guard = activeGuard(emptyHistory(), { project: 1, document: 2 }, D1);
  let callsA = 0;
  const applyA = () => {
    callsA += 1;
    return {
      status: 'applied',
      value: { id: lid('dev-a') },
      documentRevision: rev(3),
      historyRecorded: true,
    };
  };
  const requestA = {
    commandId: cmd('cmd-a'),
    name: 'device.add',
    args: { modelId: 'm-a' },
    document: docRef(P1, D1, G1),
    expectedRevision: rev(2),
  };
  assert.equal(guard.execute(requestA, applyA).status, 'applied');
  assert.equal(callsA, 1);

  guard.deactivate();
  assert.equal(
    guard.activate({
      documentId: D2,
      projectRevision: projRev(1),
      documentRevision: rev(7),
      history: emptyHistory(),
    }).status,
    'applied',
  );

  // Тот же commandId нельзя применить к другому документу.
  const crossDocument = guard.execute(
    {
      commandId: cmd('cmd-a'),
      name: 'device.add',
      args: { modelId: 'm-a' },
      document: docRef(P1, D2, G1),
      expectedRevision: rev(7),
    },
    () => {
      throw new Error('Команда не должна применяться к другому документу.');
    },
  );
  assert.equal(crossDocument.status, 'conflict');
  assert.equal(crossDocument.error.code, 'command-id-reused');
  assert.equal(crossDocument.currentRevision, 7);

  // Возврат к A с той же ревизией результата: кэш отдаёт результат без повтора.
  guard.deactivate();
  assert.equal(
    guard.activate({
      documentId: D1,
      projectRevision: projRev(1),
      documentRevision: rev(3),
      history: emptyHistory(),
    }).status,
    'applied',
  );
  const backToA = guard.execute(requestA, applyA);
  assert.equal(backToA.status, 'applied');
  assert.equal(backToA.documentRevision, 3);
  assert.equal(guard.document.documentRevision, 3);
  assert.equal(callsA, 1);

  // Возврат к A с другой ревизией — конфликт без повторного применения.
  guard.deactivate();
  assert.equal(
    guard.activate({
      documentId: D1,
      projectRevision: projRev(1),
      documentRevision: rev(2),
      history: emptyHistory(),
    }).status,
    'applied',
  );
  const mismatchedA = guard.execute(requestA, applyA);
  assert.equal(mismatchedA.status, 'conflict');
  assert.equal(mismatchedA.error.code, 'stale-revision');
  assert.equal(mismatchedA.currentRevision, 2);
  assert.equal(callsA, 1);
});

test('B-15 (R3): смена поколения (проекта) очищает кэш и не возвращает старые результаты', () => {
  const guard = activeGuard(emptyHistory(), { project: 1, document: 2 });
  let calls = 0;
  const apply = () => {
    calls += 1;
    return {
      status: 'applied',
      value: { id: lid(`dev-${calls}`) },
      documentRevision: rev(2 + calls),
      historyRecorded: true,
    };
  };
  const oldRequest = {
    commandId: cmd('cmd-generation'),
    name: 'device.add',
    args: { modelId: 'm' },
    document: docRef(P1, D1, G1),
    expectedRevision: rev(2),
  };
  assert.equal(guard.execute(oldRequest, apply).status, 'applied');
  assert.equal(calls, 1);
  assert.equal(guard.cachedCommands, 1);

  // Тот же generation: switchGeneration — no-op, кэш и активность сохраняются.
  assert.equal(guard.switchGeneration(G1), 1);
  assert.equal(guard.cachedCommands, 1);
  assert.notEqual(guard.document, null);

  // Новое поколение: кэш очищен, документ деактивирован.
  assert.equal(guard.switchGeneration(generation(2)), 2);
  assert.equal(guard.cachedCommands, 0);
  assert.equal(guard.document, null);
  assert.equal(guard.lifecycle, 'attached');

  // Запрос со старым generation отклоняется до обращения к кэшу.
  const oldGeneration = guard.execute(oldRequest, apply);
  assert.equal(oldGeneration.status, 'unavailable');
  assert.equal(oldGeneration.error.code, 'stale-generation');
  assert.equal(calls, 1);

  // В новой generation commandId относится к новой области: старый результат не возвращается.
  assert.equal(
    guard.activate({
      documentId: D1,
      projectRevision: projRev(1),
      documentRevision: rev(3),
      history: emptyHistory(),
    }).status,
    'applied',
  );
  const newGeneration = guard.execute(
    {
      commandId: cmd('cmd-generation'),
      name: 'device.add',
      args: { modelId: 'm' },
      document: docRef(P1, D1, generation(2)),
      expectedRevision: rev(3),
    },
    apply,
  );
  assert.equal(newGeneration.status, 'applied');
  assert.equal(newGeneration.documentRevision, 4);
  assert.equal(calls, 2);
  assert.equal(guard.cachedCommands, 1);
});

test('B-16 (R3): кэш commandId ограничен по размеру и очищается при dispose', () => {
  assert.ok(Number.isSafeInteger(DEFAULT_COMMAND_DEDUP_LIMIT) && DEFAULT_COMMAND_DEDUP_LIMIT > 0);
  assert.throws(
    () => createContractGuard({ projectId: P1, generation: G1, commandCacheLimit: 0 }),
    /commandCacheLimit/,
  );
  assert.throws(
    () => createContractGuard({ projectId: P1, generation: G1, commandCacheLimit: 1.5 }),
    /commandCacheLimit/,
  );

  const guard = createContractGuard({ projectId: P1, generation: G1, commandCacheLimit: 3 });
  assert.equal(
    guard.activate({
      documentId: D1,
      projectRevision: projRev(1),
      documentRevision: rev(0),
      history: emptyHistory(),
    }).status,
    'applied',
  );

  let calls = 0;
  for (let i = 0; i < 50; i += 1) {
    const result = guard.execute(
      {
        commandId: cmd(`cmd-long-${i}`),
        name: 'device.add',
        args: { modelId: `m-${i}` },
        document: docRef(),
        expectedRevision: rev(i),
      },
      () => {
        calls += 1;
        return {
          status: 'applied',
          value: { id: lid(`dev-${i}`) },
          documentRevision: rev(i + 1),
          historyRecorded: true,
        };
      },
    );
    assert.equal(result.status, 'applied');
    assert.equal(result.documentRevision, i + 1);
    assert.ok(guard.cachedCommands <= 3, `cachedCommands=${guard.cachedCommands}`);
  }
  assert.equal(calls, 50);
  assert.equal(guard.cachedCommands, 3);
  assert.equal(guard.document.documentRevision, 50);

  guard.dispose();
  assert.equal(guard.cachedCommands, 0);
  guard.dispose();
  assert.equal(guard.cachedCommands, 0);
});

test('B-17 (R4): повторная активация требует deactivate; disposed неизменяем', () => {
  const guard = activeGuard(emptyHistory(), { project: 1, document: 2 }, D1);
  const secondActivate = guard.activate({
    documentId: D2,
    projectRevision: projRev(1),
    documentRevision: rev(5),
    history: emptyHistory(),
  });
  assert.equal(secondActivate.status, 'unavailable');
  assert.equal(secondActivate.error.code, 'already-active');
  assert.equal(guard.document.documentId, D1);
  assert.equal(guard.lifecycle, 'active');

  guard.deactivate();
  guard.deactivate();
  assert.equal(guard.lifecycle, 'attached');
  assert.equal(guard.document, null);

  // Активация из attached допустима и сменяет документ только после deactivate.
  assert.equal(
    guard.activate({
      documentId: D2,
      projectRevision: projRev(1),
      documentRevision: rev(5),
      history: emptyHistory(),
    }).status,
    'applied',
  );
  assert.equal(guard.document.documentId, D2);

  guard.dispose();
  const generationBefore = guard.generation;
  assert.equal(guard.switchGeneration(generation(9)), generationBefore);
  assert.equal(guard.generation, generationBefore);
  assert.equal(guard.isCurrentGeneration(generation(9)), false);
  guard.deactivate();
  assert.equal(guard.lifecycle, 'disposed');
  const activateAfterDispose = guard.activate({
    documentId: D1,
    projectRevision: projRev(1),
    documentRevision: rev(1),
    history: emptyHistory(),
  });
  assert.equal(activateAfterDispose.status, 'unavailable');
  assert.equal(activateAfterDispose.error.code, 'disposed');
});

test('B-18 (R6): применение без отметки владельца истории отклоняется и не сжигает commandId', () => {
  const owner = emptyHistory();
  const guard = activeGuard(owner, { project: 1, document: 1 });
  let calls = 0;
  const request = {
    commandId: cmd('cmd-unrecorded'),
    name: 'device.add',
    args: { modelId: 'm' },
    document: docRef(),
    expectedRevision: rev(1),
  };
  const unrecorded = guard.execute(request, (_request, _current, history) => {
    calls += 1;
    assert.equal(history, owner);
    return {
      status: 'applied',
      value: { id: lid('dev-1') },
      documentRevision: rev(2),
    };
  });
  assert.equal(unrecorded.status, 'unavailable');
  assert.equal(unrecorded.error.code, 'history-not-recorded');
  assert.equal(guard.document.documentRevision, 1);
  assert.equal(guard.cachedCommands, 0);
  assert.equal(calls, 1);

  // Исправленный повтор с тем же commandId и historyRecorded: true применяется.
  const recorded = guard.execute(request, (_request, _current, history) => {
    calls += 1;
    assert.equal(history, owner);
    return {
      status: 'applied',
      value: { id: lid('dev-1') },
      documentRevision: rev(2),
      historyRecorded: true,
    };
  });
  assert.equal(recorded.status, 'applied');
  assert.equal(recorded.documentRevision, 2);
  assert.equal(guard.document.documentRevision, 2);
  assert.equal(guard.cachedCommands, 1);
  assert.equal(calls, 2);
});

test('B-19 (R8): deepFreeze защищает вложенные массивы и объекты снимка', () => {
  const project = {
    name: 'p',
    devices: [{ id: 'd1', terminals: [{ n: 1 }] }],
    wires: [],
    meta: { nested: { flag: true } },
  };
  const frozen = deepFreeze(project);
  assert.equal(Object.isFrozen(frozen), true);
  assert.equal(Object.isFrozen(frozen.devices), true);
  assert.equal(Object.isFrozen(frozen.devices[0]), true);
  assert.equal(Object.isFrozen(frozen.devices[0].terminals), true);
  assert.equal(Object.isFrozen(frozen.devices[0].terminals[0]), true);
  assert.equal(Object.isFrozen(frozen.meta.nested), true);
  assert.throws(() => {
    frozen.devices.push({});
  }, TypeError);
  assert.throws(() => {
    frozen.devices[0].terminals[0].n = 2;
  }, TypeError);
  assert.throws(() => {
    frozen.meta.nested.flag = false;
  }, TypeError);

  const cyclic = { name: 'c' };
  cyclic.self = cyclic;
  deepFreeze(cyclic);
  assert.equal(Object.isFrozen(cyclic), true);
});

test('B-20 (R5): запросы выбора/ресайза и события несут generation/документ', () => {
  const contractSource = readFileSync(resolve(root, 'src/adapter/contract.ts'), 'utf8').replace(/\r\n?/g, '\n');
  assert.match(contractSource, /interface SelectionRequest \{[\s\S]*?readonly document: DocumentRef;[\s\S]*?\}/);
  assert.match(contractSource, /interface ResizeRequest \{[\s\S]*?readonly document: DocumentRef;[\s\S]*?\}/);
  assert.match(contractSource, /interface ResizedEvent \{[\s\S]*?readonly generation: Generation;[\s\S]*?\}/);
  assert.match(contractSource, /interface DisposedEvent \{[\s\S]*?readonly generation: Generation \| null;[\s\S]*?\}/);
  assert.match(contractSource, /select\(request: SelectionRequest\): OperationResult<PanelSelection>/);
});
