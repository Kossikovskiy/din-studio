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
  createSnapshotCopy,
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
  // Пакет D подключает адаптер к оболочке; сам контракт и guards остаются
  // свободными от зависимостей от React/DOM и рабочего редактора.
  const shellSource = readFileSync(resolve(root, 'src/shell/App.tsx'), 'utf8');
  assert.match(shellSource, /from\s+['"]\.\.\/adapter\/panel-adapter\.ts['"]/);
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

test('B-16 (R3): окно commandId ограничено по размеру, не вытесняется и очищается при dispose', () => {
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
  const apply = () => {
    calls += 1;
    return {
      status: 'applied',
      value: { id: lid(`dev-${calls}`) },
      documentRevision: rev(calls),
      historyRecorded: true,
    };
  };
  for (let i = 0; i < 3; i += 1) {
    const result = guard.execute(
      {
        commandId: cmd(`cmd-window-${i}`),
        name: 'device.add',
        args: { modelId: `m-${i}` },
        document: docRef(),
        expectedRevision: rev(i),
      },
      apply,
    );
    assert.equal(result.status, 'applied');
    assert.equal(result.documentRevision, i + 1);
  }
  assert.equal(calls, 3);
  assert.equal(guard.cachedCommands, 3);
  assert.equal(guard.document.documentRevision, 3);

  const overflow = guard.execute(
    {
      commandId: cmd('cmd-window-new'),
      name: 'device.add',
      args: { modelId: 'm-new' },
      document: docRef(),
      expectedRevision: rev(3),
    },
    apply,
  );
  assert.equal(overflow.status, 'unavailable');
  assert.equal(overflow.error.code, 'dedup-window-exhausted');
  assert.equal(overflow.error.retryable, false);
  assert.equal(calls, 3);
  assert.equal(guard.cachedCommands, 3);
  assert.equal(guard.document.documentRevision, 3);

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

test('B-19 (R8/M2): createSnapshotCopy создаёт независимую глубоко неизменяемую копию', () => {
  const project = {
    name: 'p',
    devices: [{ id: 'd1', terminals: [{ n: 1 }] }],
    wires: [],
    meta: { nested: { flag: true } },
    undef: undefined,
    nul: null,
  };
  const snapshot = createSnapshotCopy(project);
  assert.notEqual(snapshot, project);
  assert.notEqual(snapshot.devices, project.devices);
  assert.notEqual(snapshot.devices[0], project.devices[0]);
  assert.notEqual(snapshot.devices[0].terminals, project.devices[0].terminals);
  assert.notEqual(snapshot.devices[0].terminals[0], project.devices[0].terminals[0]);

  // Исходная модель не замораживается и остаётся изменяемой.
  assert.equal(Object.isFrozen(project), false);
  assert.equal(Object.isFrozen(project.devices), false);
  assert.equal(Object.isFrozen(project.devices[0]), false);
  assert.equal(Object.isFrozen(project.meta), false);

  // Снимок рекурсивно заморожен.
  assert.equal(Object.isFrozen(snapshot), true);
  assert.equal(Object.isFrozen(snapshot.devices), true);
  assert.equal(Object.isFrozen(snapshot.devices[0]), true);
  assert.equal(Object.isFrozen(snapshot.devices[0].terminals), true);
  assert.equal(Object.isFrozen(snapshot.devices[0].terminals[0]), true);
  assert.equal(Object.isFrozen(snapshot.meta), true);
  assert.equal(Object.isFrozen(snapshot.meta.nested), true);
  assert.equal(snapshot.undef, undefined);
  assert.equal(snapshot.nul, null);
  assert.throws(() => {
    snapshot.devices.push({});
  }, TypeError);
  assert.throws(() => {
    snapshot.devices[0].terminals[0].n = 2;
  }, TypeError);
  assert.throws(() => {
    snapshot.meta.nested.flag = false;
  }, TypeError);

  // Изменение исходного объекта не влияет на ранее созданный снимок.
  project.name = 'changed';
  project.devices.push({ id: 'd2', terminals: [] });
  project.devices[0].terminals[0].n = 99;
  project.meta.nested.flag = false;
  assert.equal(snapshot.name, 'p');
  assert.equal(snapshot.devices.length, 1);
  assert.equal(snapshot.devices[0].terminals[0].n, 1);
  assert.equal(snapshot.meta.nested.flag, true);

  // Поддерживается plain-объект с null-прототипом.
  const nullProto = Object.create(null);
  nullProto.x = 1;
  const nullProtoSnapshot = createSnapshotCopy(nullProto);
  assert.equal(nullProtoSnapshot.x, 1);
  assert.equal(Object.isFrozen(nullProtoSnapshot), true);
  assert.equal(Object.getPrototypeOf(nullProtoSnapshot), null);

  // Неподдерживаемые типы и некорректные данные отклоняются без побочных эффектов.
  const cyclic = {};
  cyclic.self = cyclic;
  let getterCalls = 0;
  const accessor = {};
  Object.defineProperty(accessor, 'x', {
    enumerable: true,
    get() {
      getterCalls += 1;
      return 1;
    },
  });
  const sparse = [];
  sparse[2] = 1;
  class Custom {
    constructor() {
      this.id = 'x';
    }
  }
  const unsupported = [
    Number.NaN,
    Number.POSITIVE_INFINITY,
    1n,
    Symbol('s'),
    () => 1,
    new Date(),
    new Map(),
    new Set(),
    cyclic,
    accessor,
    sparse,
    new Custom(),
  ];
  for (const value of unsupported) {
    assert.throws(() => createSnapshotCopy(value), TypeError);
  }
  assert.equal(getterCalls, 0);
});

test('B-20 (R5): запросы выбора/ресайза и события несут generation/документ', () => {
  const contractSource = readFileSync(resolve(root, 'src/adapter/contract.ts'), 'utf8').replace(/\r\n?/g, '\n');
  assert.match(contractSource, /interface SelectionRequest \{[\s\S]*?readonly document: DocumentRef;[\s\S]*?\}/);
  assert.match(contractSource, /interface ResizeRequest \{[\s\S]*?readonly document: DocumentRef;[\s\S]*?\}/);
  assert.match(contractSource, /interface ResizedEvent \{[\s\S]*?readonly generation: Generation;[\s\S]*?\}/);
  assert.match(contractSource, /interface DisposedEvent \{[\s\S]*?readonly generation: Generation \| null;[\s\S]*?\}/);
  assert.match(contractSource, /select\(request: SelectionRequest\): OperationResult<PanelSelection>/);
});

test('B-21 (M1): недопустимые аргументы дают forbidden/invalid-arguments без побочных эффектов', () => {
  const guard = activeGuard(emptyHistory(), { project: 1, document: 1 });
  let calls = 0;
  const apply = () => {
    calls += 1;
    return {
      status: 'applied',
      value: { id: lid('dev-1') },
      documentRevision: rev(2),
      historyRecorded: true,
    };
  };

  const cyclic = {};
  cyclic.self = cyclic;
  let getterCalls = 0;
  const accessor = {};
  Object.defineProperty(accessor, 'modelId', {
    enumerable: true,
    get() {
      getterCalls += 1;
      return 'm';
    },
  });
  class Custom {
    constructor() {
      this.id = 'x';
    }
  }
  const invalidArgs = [
    ['NaN', { modelId: 'm', position: { x: Number.NaN, y: 0 } }],
    ['Infinity', { modelId: 'm', position: { x: Number.POSITIVE_INFINITY, y: 0 } }],
    ['cycle', cyclic],
    ['function', { modelId: () => 'm' }],
    ['symbol', { modelId: Symbol('m') }],
    ['bigint', { modelId: 1n }],
    ['Date', { modelId: 'm', position: new Date() }],
    ['Map', { modelId: 'm', position: new Map() }],
    ['Set', { modelId: 'm', position: new Set() }],
    ['class instance', { modelId: 'm', position: new Custom() }],
    ['accessor', accessor],
    ['sparse array', { ids: new Array(2) }],
    ['array extra prop', Object.assign([1], { extra: true })],
  ];

  for (const [label, args] of invalidArgs) {
    const result = guard.execute(
      {
        commandId: cmd('cmd-invalid'),
        name: 'device.add',
        args,
        document: docRef(),
        expectedRevision: rev(1),
      },
      apply,
    );
    assert.equal(result.status, 'forbidden', label);
    assert.equal(result.commandId, cmd('cmd-invalid'), label);
    assert.equal(result.error.code, 'invalid-arguments', label);
    assert.equal(result.error.retryable, false, label);
  }
  assert.equal(getterCalls, 0);
  assert.equal(calls, 0);
  assert.equal(guard.cachedCommands, 0);
  assert.equal(guard.document.documentRevision, 1);

  // Неуспешная валидация не израсходовала commandId: корректный запрос проходит.
  const valid = guard.execute(
    {
      commandId: cmd('cmd-invalid'),
      name: 'device.add',
      args: { modelId: 'm' },
      document: docRef(),
      expectedRevision: rev(1),
    },
    apply,
  );
  assert.equal(valid.status, 'applied');
  assert.equal(valid.documentRevision, 2);
  assert.equal(calls, 1);
  assert.equal(guard.cachedCommands, 1);

  // Исключение после фактического изменения доменного обработчика не маскируется.
  const throwGuard = activeGuard(emptyHistory(), { project: 1, document: 1 });
  assert.throws(
    () =>
      throwGuard.execute(
        {
          commandId: cmd('cmd-domain-throw'),
          name: 'device.add',
          args: { modelId: 'm' },
          document: docRef(),
          expectedRevision: rev(1),
        },
        () => {
          throw new Error('domain-write-failed');
        },
      ),
    /domain-write-failed/,
  );
  assert.equal(throwGuard.cachedCommands, 0);
  assert.equal(throwGuard.document.documentRevision, 1);
});

test('B-22 (I1): исчерпание окна commandId — безопасный отказ и никакого повторного применения', () => {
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
  const appliedRevisions = [];
  const apply = () => {
    calls += 1;
    appliedRevisions.push(calls);
    return {
      status: 'applied',
      value: { id: lid(`dev-${calls}`) },
      documentRevision: rev(calls),
      historyRecorded: true,
    };
  };
  const request = (id, args, expected) => ({
    commandId: cmd(id),
    name: 'device.add',
    args,
    document: docRef(),
    expectedRevision: rev(expected),
  });

  for (let i = 1; i <= 3; i += 1) {
    const result = guard.execute(request(`cmd-i1-${i}`, { modelId: `m-${i}` }, i - 1), apply);
    assert.equal(result.status, 'applied');
    assert.equal(result.documentRevision, i);
  }
  assert.equal(calls, 3);
  assert.equal(guard.cachedCommands, 3);
  assert.equal(guard.document.documentRevision, 3);

  // 1. Точный повтор исходной команды (прежняя expectedRevision) — из окна, без apply.
  const exactRepeat = guard.execute(request('cmd-i1-3', { modelId: 'm-3' }, 2), apply);
  assert.equal(exactRepeat.status, 'applied');
  assert.equal(exactRepeat.documentRevision, 3);
  assert.deepEqual(exactRepeat.value, { id: lid('dev-3') });
  assert.equal(calls, 3);

  // 2. Повтор commandId с изменённой expectedRevision — та же команда, не новая транзакция.
  const changedExpected = guard.execute(request('cmd-i1-3', { modelId: 'm-3' }, 3), apply);
  assert.equal(changedExpected.status, 'applied');
  assert.equal(changedExpected.documentRevision, 3);
  assert.equal(calls, 3);

  // 3. Повтор commandId с изменёнными аргументами — типизированный конфликт.
  const changedArgs = guard.execute(request('cmd-i1-3', { modelId: 'm-changed' }, 3), apply);
  assert.equal(changedArgs.status, 'conflict');
  assert.equal(changedArgs.error.code, 'command-id-reused');
  assert.equal(changedArgs.currentRevision, 3);
  assert.equal(calls, 3);

  // Старая команда c1 остаётся в окне: повтор при актуальной ревизии — конфликт, не apply.
  const staleOldRepeat = guard.execute(request('cmd-i1-1', { modelId: 'm-1' }, 3), apply);
  assert.equal(staleOldRepeat.status, 'conflict');
  assert.equal(staleOldRepeat.error.code, 'stale-revision');
  assert.equal(staleOldRepeat.currentRevision, 3);
  assert.equal(calls, 3);

  // 4. Новая самостоятельная команда при полном окне — безопасный отказ.
  const newCommand = guard.execute(request('cmd-i1-4', { modelId: 'm-4' }, 3), apply);
  assert.equal(newCommand.status, 'unavailable');
  assert.equal(newCommand.error.code, 'dedup-window-exhausted');
  assert.equal(newCommand.error.retryable, false);
  assert.equal(calls, 3);
  assert.equal(guard.cachedCommands, 3);
  assert.equal(guard.document.documentRevision, 3);

  // Повторная активация документа не сбрасывает окно и не открывает повторное применение.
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
  const stillFull = guard.execute(request('cmd-i1-4', { modelId: 'm-4' }, 3), apply);
  assert.equal(stillFull.status, 'unavailable');
  assert.equal(stillFull.error.code, 'dedup-window-exhausted');
  const cachedAfterReactivate = guard.execute(request('cmd-i1-3', { modelId: 'm-3' }, 2), apply);
  assert.equal(cachedAfterReactivate.status, 'applied');
  assert.equal(cachedAfterReactivate.documentRevision, 3);
  assert.equal(calls, 3);

  // Смена поколения очищает окно и начинает новую область дедупликации.
  assert.equal(guard.switchGeneration(generation(2)), 2);
  assert.equal(guard.cachedCommands, 0);
  assert.equal(
    guard.activate({
      documentId: D1,
      projectRevision: projRev(1),
      documentRevision: rev(3),
      history: emptyHistory(),
    }).status,
    'applied',
  );
  const inNewGeneration = guard.execute(
    {
      commandId: cmd('cmd-i1-4'),
      name: 'device.add',
      args: { modelId: 'm-4' },
      document: docRef(P1, D1, generation(2)),
      expectedRevision: rev(3),
    },
    apply,
  );
  assert.equal(inNewGeneration.status, 'applied');
  assert.equal(inNewGeneration.documentRevision, 4);
  assert.equal(calls, 4);
  assert.deepEqual(appliedRevisions, [1, 2, 3, 4]);
});

test('B-23 (I1): Undo/Redo и повторная активация при малом окне сохраняют монотонность и не дублируют операции', () => {
  const owner = makeHistoryOwner(3, [1, 2]);
  const guard = createContractGuard({ projectId: P1, generation: G1, commandCacheLimit: 2 });
  assert.equal(
    guard.activate({
      documentId: D1,
      projectRevision: projRev(1),
      documentRevision: rev(3),
      history: owner,
    }).status,
    'applied',
  );

  const undo = guard.undo({
    commandId: cmd('undo-i1-1'),
    document: docRef(),
    expectedRevision: rev(3),
  });
  assert.equal(undo.status, 'applied');
  assert.equal(undo.documentRevision, 2);
  assert.equal(owner.calls.undo, 1);
  assert.equal(guard.cachedCommands, 1);

  const redo = guard.redo({
    commandId: cmd('redo-i1-1'),
    document: docRef(),
    expectedRevision: rev(2),
  });
  assert.equal(redo.status, 'applied');
  assert.equal(redo.documentRevision, 3);
  assert.equal(owner.calls.redo, 1);
  assert.equal(guard.cachedCommands, 2);

  // Точный повтор redo с прежней expectedRevision — из окна, владелец не вызывается.
  const redoAgain = guard.redo({
    commandId: cmd('redo-i1-1'),
    document: docRef(),
    expectedRevision: rev(2),
  });
  assert.equal(redoAgain.status, 'applied');
  assert.equal(redoAgain.documentRevision, 3);
  assert.equal(owner.calls.redo, 1);

  // Новая команда истории при полном окне отклоняется до обращения к владельцу.
  const blockedUndo = guard.undo({
    commandId: cmd('undo-i1-2'),
    document: docRef(),
    expectedRevision: rev(3),
  });
  assert.equal(blockedUndo.status, 'unavailable');
  assert.equal(blockedUndo.error.code, 'dedup-window-exhausted');
  assert.equal(owner.calls.undo, 1);
  assert.equal(guard.document.documentRevision, 3);

  // Повторная активация с совпадающей ревизией отдаёт кэш, с иной — конфликт без вызова владельца.
  guard.deactivate();
  assert.equal(
    guard.activate({
      documentId: D1,
      projectRevision: projRev(1),
      documentRevision: rev(3),
      history: owner,
    }).status,
    'applied',
  );
  const redoOnSameRevision = guard.redo({
    commandId: cmd('redo-i1-1'),
    document: docRef(),
    expectedRevision: rev(2),
  });
  assert.equal(redoOnSameRevision.status, 'applied');
  assert.equal(redoOnSameRevision.documentRevision, 3);
  assert.equal(owner.calls.redo, 1);

  guard.deactivate();
  assert.equal(
    guard.activate({
      documentId: D1,
      projectRevision: projRev(1),
      documentRevision: rev(2),
      history: owner,
    }).status,
    'applied',
  );
  const redoOnOtherRevision = guard.redo({
    commandId: cmd('redo-i1-1'),
    document: docRef(),
    expectedRevision: rev(2),
  });
  assert.equal(redoOnOtherRevision.status, 'conflict');
  assert.equal(redoOnOtherRevision.error.code, 'stale-revision');
  assert.equal(redoOnOtherRevision.currentRevision, 2);
  assert.equal(owner.calls.redo, 1);
  assert.equal(guard.document.documentRevision, 2);
});
