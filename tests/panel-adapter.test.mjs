// Alpha 8 · пакет D: проверки рабочего PanelAdapter на реальном контракте B.
// Подменяется только мост редактора: предметная модель, история и валидация
// остаются теми же, что и в контракте. 1000+ команд подтверждают делегирование
// дедупликации владельцу транзакций.

import assert from 'node:assert/strict';
import test from 'node:test';

import { ADAPTER_CONTRACT_VERSION } from '../src/adapter/contract.ts';
import {
  commandId, createCommandLedger, documentId, documentRevision,
  generation, localId, projectId, projectRevision,
} from '../src/adapter/guards.ts';
import { createPanelAdapter } from '../src/adapter/panel-adapter.ts';

const PROJECT = projectId('shell-project');
const DOC = documentId('panel');
const GEN = generation(1);
const docRef = (gen = GEN) => ({ projectId: PROJECT, documentId: DOC, kind: 'panel', generation: gen });

function makeHandle() {
  const ledger = createCommandLedger();
  const calls = { add: 0, move: 0, remove: 0, wireAdd: 0, wireRemove: 0, undo: 0, redo: 0 };
  const past = [];
  const future = [];
  let revision = 0;
  let dirty = false;
  let project = { devices: [], wires: [] };
  return {
    calls, ledger,
    getProject: () => project,
    getInfo: () => ({
      generation: 1, title: 'Тестовый щит', dirty, revision,
      view: { zoom: 1, x: 0, y: 0 },
      selection: { kind: null, id: null, label: '' },
      status: 'готово', warnings: [], coords: 'X 0 · Y 0',
      tree: [{ id: 'project:active', label: 'Тестовый щит', kind: 'project' }],
      deviceCount: project.devices.length, wireCount: project.wires.length, mountCount: 0,
    }),
    subscribe: () => () => {},
    select: () => true,
    setView: () => {},
    canUndo: () => past.length > 0,
    canRedo: () => future.length > 0,
    undo: () => { if (!past.length) return null; calls.undo += 1; future.push(revision); revision = past.pop(); return revision; },
    redo: () => { if (!future.length) return null; calls.redo += 1; past.push(revision); revision = future.pop(); return revision; },
    commands: {
      addDevice: (modelId) => { calls.add += 1; revision += 1; dirty = true; const id = `dev-${calls.add}`; project = { ...project, devices: [...project.devices, id] }; return id; },
      moveDevices: (ids) => { calls.move += 1; revision += 1; dirty = true; return ids; },
      removeDevices: (ids) => { calls.remove += 1; revision += 1; dirty = true; return ids; },
      addWire: () => { calls.wireAdd += 1; revision += 1; dirty = true; const id = `wire-${calls.wireAdd}`; project = { ...project, wires: [...project.wires, id] }; return id; },
      removeWires: (ids) => { calls.wireRemove += 1; revision += 1; dirty = true; return ids; },
    },
    newProject: () => { project = { devices: [], wires: [] }; revision = 0; dirty = false; },
    openProject: () => {}, openDinproj: () => {}, save: () => {}, saveDinproj: () => {},
    setTitle: () => {},
    bump: () => { past.push(revision); revision += 1; dirty = true; },
  };
}

function makeHost() {
  const events = [];
  return {
    events,
    host: {
      contractVersion: ADAPTER_CONTRACT_VERSION,
      catalog: { getModel: () => null },
      registerCommands: () => () => {},
      publish: (event) => events.push(event),
    },
  };
}

async function ready(handle = makeHandle()) {
  const adapter = createPanelAdapter({ getHandle: () => handle });
  const { host, events } = makeHost();
  const attached = await adapter.attach(host, {
    projectId: PROJECT, documentId: DOC, generation: GEN,
    projectRevision: projectRevision(1), documentRevision: documentRevision(handle.getInfo().revision),
  });
  assert.equal(attached.status, 'applied');
  const activated = await adapter.activate({
    projectId: PROJECT, documentId: DOC, kind: 'panel', generation: GEN,
    projectRevision: projectRevision(1), documentRevision: documentRevision(handle.getInfo().revision),
    project: handle.getProject(),
  }, { zoom: 1, x: 0, y: 0 });
  assert.equal(activated.status, 'applied');
  return { adapter, handle, events };
}

test('D-01: полный жизненный цикл адаптера с реальным контрактом', async () => {
  const { adapter, events } = await ready();
  const described = await adapter.describe();
  assert.equal(described.status, 'applied');
  assert.equal(described.value.adapter, 'panel');
  assert.equal(described.value.contractVersion, ADAPTER_CONTRACT_VERSION);
  assert.equal(described.value.panels[0].ownsContent, true);
  assert.equal(described.value.commands.length, 5);

  const selected = adapter.select({
    document: docRef(), ref: {
      projectId: PROJECT, documentId: DOC, kind: 'device', localId: localId('dev-1'),
    }, origin: 'tree',
  });
  assert.equal(selected.status, 'applied');
  assert.equal(events.some((event) => event.type === 'selectionChanged' && event.origin === 'tree'), true);

  const resized = adapter.resize({
    document: docRef(), bounds: { width: 640, height: 480 }, scale: 1.5,
  });
  assert.equal(resized.status, 'applied');
  assert.deepEqual(resized.value, { bounds: { width: 640, height: 480 }, scale: 1.5 });

  const snapshot = await adapter.snapshot();
  assert.equal(snapshot.status, 'applied');
  assert.equal(snapshot.value.projectId, PROJECT);
  assert.equal(events.some((event) => event.type === 'snapshot'), true);

  const deactivated = await adapter.deactivate({ discardChanges: true });
  assert.equal(deactivated.status, 'applied');
  assert.equal(deactivated.value.discarded, false);
  const disposed = await adapter.dispose();
  assert.equal(disposed.status, 'applied');
  assert.equal((await adapter.dispose()).status, 'applied');
});

test('D-02: 1000+ принятых команд без блокировки окна дедупликации', async () => {
  const { adapter, handle } = await ready();
  let revision = documentRevision(0);
  const first = await adapter.execute({
    commandId: commandId('long-0'), name: 'device.add',
    args: { modelId: 'model-0' }, document: docRef(), expectedRevision: revision,
  });
  assert.equal(first.status, 'applied');
  revision = first.documentRevision;
  const immediateDuplicate = await adapter.execute({
    commandId: commandId('long-0'), name: 'device.add',
    args: { modelId: 'model-0' }, document: docRef(), expectedRevision: revision,
  });
  assert.equal(immediateDuplicate.status, 'applied');
  assert.equal(handle.calls.add, 1, 'немедленный повтор не создаёт вторую транзакцию');
  for (let index = 1; index < 1200; index += 1) {
    const result = await adapter.execute({
      commandId: commandId(`long-${index}`), name: 'device.add',
      args: { modelId: `model-${index}` }, document: docRef(), expectedRevision: revision,
    });
    assert.equal(result.status, 'applied', `команда ${index}: ${JSON.stringify(result)}`);
    revision = result.documentRevision;
  }
  assert.equal(handle.calls.add, 1200);
  assert.equal(handle.ledger.size, 1200);
  assert.equal(revision, documentRevision(1200));

  const late = await adapter.execute({
    commandId: commandId('long-0'), name: 'device.add',
    args: { modelId: 'model-0' }, document: docRef(), expectedRevision: revision,
  });
  assert.equal(late.status, 'conflict', 'старый commandId не применяется повторно');
  assert.equal(handle.calls.add, 1200, 'повторная доставка не меняет документ');
});

test('D-03: Undo/Redo остаются у владельца истории и не создают второй журнал', async () => {
  const { adapter, handle } = await ready();
  for (let index = 0; index < 3; index += 1) {
    handle.bump();
  }
  const before = documentRevision(3);
  const undo = await adapter.undo({ commandId: commandId('u1'), document: docRef(), expectedRevision: before });
  assert.equal(undo.status, 'applied');
  assert.equal(undo.value, documentRevision(2));
  assert.equal(handle.calls.undo, 1);
  const redo = await adapter.redo({ commandId: commandId('r1'), document: docRef(), expectedRevision: documentRevision(2) });
  assert.equal(redo.status, 'applied');
  assert.equal(redo.value, documentRevision(3));
  assert.equal(handle.calls.redo, 1);
});

test('D-04:Generation и ревизия синхронизируются с владельцем, а не подменяются', async () => {
  const { adapter, handle } = await ready();
  const next = generation(2);
  adapter.syncGeneration(next);
  const stale = await adapter.execute({
    commandId: commandId('g1'), name: 'device.add', args: { modelId: 'm' },
    document: docRef(), expectedRevision: documentRevision(0),
  });
  assert.equal(stale.status, 'unavailable');
  const applied = await adapter.execute({
    commandId: commandId('g1'), name: 'device.add', args: { modelId: 'm' },
    document: docRef(next), expectedRevision: documentRevision(0),
  });
  assert.equal(applied.status, 'applied');
  assert.equal(handle.calls.add, 1);
});

test('D-05: снимок — независимая копия, живая модель не замораживается', async () => {
  const handle = makeHandle();
  const { adapter } = await ready(handle);
  const snapshot = await adapter.snapshot();
  assert.equal(snapshot.status, 'applied');
  assert.equal(Object.isFrozen(snapshot.value.project), true);
  assert.equal(Object.isFrozen(handle.getProject()), false);
});
