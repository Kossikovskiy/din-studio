// Alpha 8 · пакет E: реестр команд, поиск, клавиши и доступность.
// Проверяется чистая логика без React/DOM: точка расширения пакета C
// подменяется той же реализацией register/request/onRequest.

import assert from 'node:assert/strict';
import test from 'node:test';

import { buildDefinitions } from '../src/shell/commands/definitions.ts';
import {
  SHORTCUT_COMMANDS, commandIdForShortcut, isEditableTarget, routeKey, shortcutOf,
} from '../src/shell/commands/hotkeys.ts';
import { createCommandRegistry } from '../src/shell/commands/registry.ts';
import { groupHits, searchCommands } from '../src/shell/commands/search.ts';

const CAPS = {
  hasDocument: true, canUndo: true, canRedo: true, hasSelection: true,
  multipleSelection: true, hasClipboard: true, canGroup: true,
  canUngroup: true, canAddEquipment: true,
};

function createPoint() {
  const commands = new Map();
  const handlers = new Set();
  return {
    register(list) {
      for (const command of list) commands.set(command.id, command);
      return () => { for (const command of list) commands.delete(command.id); };
    },
    request(id) {
      if (!commands.has(id)) return false;
      for (const handler of handlers) if (handler(id)) return true;
      return false;
    },
    onRequest(handler) {
      handlers.add(handler);
      return () => { handlers.delete(handler); };
    },
    has: (id) => commands.has(id),
  };
}

function stubActions(calls) {
  const hit = (name) => () => { calls.push(name); return true; };
  return {
    file: {
      newProject: hit('new'), open: hit('open'), openDinproj: hit('openDinproj'),
      save: hit('save'), saveCopy: hit('saveCopy'), saveDinproj: hit('saveDinproj'), saveV2: hit('saveV2'),
    },
    history: { undo: hit('undo'), redo: hit('redo') },
    editor: {
      run: (action) => { calls.push(action); return true; },
    },
    equipment: { add: (id) => { calls.push(`equipment:${id}`); return true; } },
    selection: { focus: (kind, id) => { calls.push(`focus:${kind}:${id}`); return true; } },
    view: { zoomIn: hit('zoomIn'), zoomOut: hit('zoomOut'), reset: hit('reset'), fit: hit('fit') },
    panels: {
      toggleLeft: hit('toggleLeft'), toggleRight: hit('toggleRight'),
      toggleFullscreen: hit('fullscreen'), toggleProblems: hit('problems'), reset: hit('layout'),
    },
    palette: { open: hit('palette') },
  };
}

function fixture(capabilities = CAPS, calls = []) {
  return buildDefinitions({
    actions: stubActions(calls),
    capabilities,
    equipment: [{
      modelId: 'dkc-qf5', name: 'Автомат QF5 16A',
      keywords: ['QF5', 'DKC', 'Автоматические выключатели', 'QF5'],
    }],
    objects: [{
      kind: 'device', id: 'dev-1', label: 'QF1',
      keywords: ['QF1', 'Шнейдер', 'iC60N'],
    }, {
      kind: 'mount', id: 'mount-1', label: 'DIN-рейка 1',
      keywords: ['rail', 'рейка'],
    }, {
      kind: 'wire', id: 'wire-1', label: 'Провод 3', keywords: ['провод', 'wire'],
    }],
  });
}

test('E-01 реестр использует register/request/onRequest пакета C и вызывает обработчик один раз', () => {
  const point = createPoint();
  const registry = createCommandRegistry(point);
  const calls = [];
  registry.replace(fixture(CAPS, calls));
  const disconnect = registry.connect();

  assert.equal(point.has('file.save'), true);
  assert.equal(registry.request('file.save'), true);
  assert.equal(registry.request('no.such.command'), false, 'неизвестная команда не обрабатывается');
  assert.deepEqual(calls, ['save']);

  registry.replace(fixture(CAPS, calls));
  assert.equal(registry.request('file.save'), true);
  assert.deepEqual(calls, ['save', 'save'], 'замена набора не оставляет старых записей');
  disconnect();
  assert.equal(registry.request('file.save'), false);
});

test('E-02 недоступная команда не исполняется, но поглощает клавишу', () => {
  const point = createPoint();
  const registry = createCommandRegistry(point);
  const calls = [];
  registry.replace(fixture({ ...CAPS, hasSelection: false, canUndo: false }, calls));
  registry.connect();

  assert.equal(registry.has('object.delete'), true);
  assert.equal(registry.request('object.delete'), true);
  assert.equal(registry.request('history.undo'), true);
  assert.deepEqual(calls, [], 'недоступные обработчики не вызывались');
  assert.match(registry.all().find((command) => command.id === 'object.delete').reason, /выберите/i);
  assert.equal(registry.all().find((command) => command.id === 'history.undo').enabled, false);
});

test('E-03 одна пользовательская операция — одна запись реестра', () => {
  const definitions = fixture();
  const ids = definitions.map((command) => command.id);
  assert.equal(new Set(ids).size, ids.length, 'идентификаторы команд уникальны');

  const shortcuts = definitions.filter((command) => command.shortcut).map((command) => command.shortcut);
  assert.equal(new Set(shortcuts).size, shortcuts.length, 'сочетания не конфликтуют');
  for (const [shortcut, id] of Object.entries(SHORTCUT_COMMANDS)) {
    assert.ok(ids.includes(id), `${shortcut} → ${id} должна быть зарегистрирована`);
  }
  assert.equal(commandIdForShortcut('Ctrl+K'), 'command.palette');
  assert.equal(commandIdForShortcut('Ctrl+Shift+S'), 'file.saveCopy');
});

test('E-04 приоритет клавиш: палитра → поле ввода → документ → глобальная команда', () => {
  const base = { key: 'k', code: 'KeyK', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false };
  const input = { closest: (selector) => selector.includes('input') ? {} : null };
  assert.equal(shortcutOf({ ...base, ctrlKey: true }), 'Ctrl+K');
  assert.equal(shortcutOf({ ...base, key: 'Delete', code: 'Delete' }), 'Delete');
  assert.equal(shortcutOf({ ...base, altKey: true, ctrlKey: true }), null);
  assert.equal(isEditableTarget(input), true);
  assert.equal(isEditableTarget({ tagName: 'DIV', closest: () => null }), false);

  assert.equal(routeKey({ ...base, target: input }, false), 'editable');
  assert.equal(routeKey({ ...base, key: 'Escape', code: 'Escape', target: input }, false), 'editable');
  assert.equal(routeKey({ ...base, target: {} }, false), 'none');
  assert.equal(routeKey({ ...base, ctrlKey: true, target: {} }, false), 'shortcut');
  assert.equal(routeKey({ ...base, key: 'ArrowDown', code: 'ArrowDown', target: input }, true), 'down');
  assert.equal(routeKey({ ...base, key: 'Enter', code: 'Enter', target: input }, true), 'accept');
  assert.equal(routeKey({ ...base, key: 'Escape', code: 'Escape', target: input }, true), 'close');
});

test('E-05 поиск по русским, английским именам, артикулу и маркировке', () => {
  const definitions = fixture();
  const ids = (query) => searchCommands(definitions, query).map((hit) => hit.command.id);
  assert.ok(ids('сохранить').includes('file.save'));
  assert.ok(ids('save').includes('file.save'));
  assert.ok(ids('qf5').includes('equipment.add:dkc-qf5'));
  assert.ok(ids('QF1').includes('object.focus:device:dev-1'));
  assert.ok(ids('рейка').includes('object.focus:mount:mount-1'));
  assert.ok(ids('wire').includes('object.focus:wire:wire-1'));
  assert.deepEqual(ids('несуществующий-артикул'), []);
});

test('E-06 результаты группируются по категориям в согласованном порядке', () => {
  const groups = groupHits(searchCommands(fixture(), 'qf'));
  const names = groups.map((group) => group.category);
  assert.ok(names.includes('equipment'));
  assert.ok(names.includes('document'));
  assert.ok(names.indexOf('equipment') < names.indexOf('document'), 'каталог перед объектами документа');
  assert.ok(groups.every((group) => group.items.length > 0 && group.label.length > 0));
});

test('E-07 обработчик возвращает типизированный результат', () => {
  const definitions = fixture();
  const save = definitions.find((command) => command.id === 'file.save');
  assert.deepEqual(save.run(), { ok: true, value: undefined });

  const unavailable = fixture({ ...CAPS, hasClipboard: false })
    .find((command) => command.id === 'object.paste');
  assert.equal(unavailable.enabled, false);
  assert.match(unavailable.reason, /буфер/i);

  const failed = buildDefinitions({
    actions: { ...stubActions([]), editor: { run: () => false } },
    capabilities: CAPS, equipment: [], objects: [],
  }).find((command) => command.id === 'object.paste');
  assert.deepEqual(failed.run(), { ok: false, reason: 'Операция недоступна.' });
});

test('E-08 проекция документов и каталога не мутирует исходные данные', () => {
  const objects = Object.freeze([{
    kind: 'device', id: 'dev-1', label: 'QF1', keywords: Object.freeze(['QF1']),
  }]);
  const equipment = Object.freeze([{
    modelId: 'dkc-qf5', name: 'QF5', keywords: Object.freeze(['QF5']),
  }]);
  const definitions = buildDefinitions({ actions: stubActions([]), capabilities: CAPS, objects, equipment });
  assert.equal(definitions.filter((command) => command.category === 'document').length, 1);
  assert.equal(definitions.filter((command) => command.category === 'equipment').length, 1);
  assert.equal(definitions.find((command) => command.id === 'object.focus:device:dev-1').title, 'QF1');
});
