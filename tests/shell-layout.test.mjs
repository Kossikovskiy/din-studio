// Alpha 8 · пакет C: проверки профиля раскладки, демонстрационных данных
// и типизированных точек расширения D/E. React/DOM здесь не нужны.

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  CATALOG_SAMPLES, DEMO_PROJECTS, WORKSPACES, demoDevices,
  initialDocuments, parseDemoDocuments, serializeDemoDocuments,
} from '../src/shell/demo.ts';
import { createShellIntegration } from '../src/shell/integration.ts';
import {
  DEFAULT_SHELL_LAYOUT, DOCK_LIMITS, PROFILE_SCHEMA_VERSION,
  normalizeLayout, parseProfile, serializeProfile,
} from '../src/shell/profile.ts';

test('профиль имеет версию схемы и хранит только настройки интерфейса', () => {
  const raw = serializeProfile(DEFAULT_SHELL_LAYOUT);
  const parsed = JSON.parse(raw);
  assert.equal(parsed.profileSchemaVersion, PROFILE_SCHEMA_VERSION);
  assert.deepEqual(Object.keys(parsed.layout).sort(), Object.keys(DEFAULT_SHELL_LAYOUT).sort());
  assert.equal('project' in parsed, false);
  assert.equal('devices' in parsed, false);
});

test('нормализация раскладки ограничивает ширину доков и высоту отчётов', () => {
  const wide = normalizeLayout({ leftDockWidth: 9999, rightDockWidth: -5, problemsHeight: 9999 });
  assert.equal(wide.leftDockWidth, DOCK_LIMITS.left.max);
  assert.equal(wide.rightDockWidth, DOCK_LIMITS.right.min);
  assert.equal(wide.problemsHeight, DOCK_LIMITS.problems.max);

  const defaults = normalizeLayout({ leftDockWidth: '264', rightDockWidth: null, compactNav: 'yes' });
  assert.equal(defaults.leftDockWidth, DEFAULT_SHELL_LAYOUT.leftDockWidth);
  assert.equal(defaults.rightDockWidth, DEFAULT_SHELL_LAYOUT.rightDockWidth);
  assert.equal(defaults.compactNav, false);
});

test('устаревший или повреждённый профиль не применяется', () => {
  assert.equal(parseProfile(null), null);
  assert.equal(parseProfile('{'), null);
  assert.equal(parseProfile(JSON.stringify({ profileSchemaVersion: 0, layout: DEFAULT_SHELL_LAYOUT })), null);
  const restored = parseProfile(serializeProfile({ ...DEFAULT_SHELL_LAYOUT, compactNav: true, leftDockWidth: 210 }));
  assert.equal(restored.compactNav, true);
  assert.equal(restored.leftDockWidth, 210);
});

test('демонстрационные данные отделены от профиля и изолированы в модуле', () => {
  const docs = initialDocuments();
  assert.equal(docs.length, 5);
  assert.equal(docs.every((d) => d.id.startsWith('demo-')), true);
  assert.deepEqual(DEMO_PROJECTS.map((p) => p.name), ['Дом · учебный', 'Мастерская · демо']);
  assert.equal(CATALOG_SAMPLES.length > 0, true);
  assert.equal(parseDemoDocuments('{'), null);
  assert.equal(parseDemoDocuments(JSON.stringify([])), null);
  assert.equal(parseDemoDocuments(serializeDemoDocuments(docs)).length, docs.length);
});

test('демонстрационные устройства стабильны и не зависят от порядка вызовов', () => {
  const doc = initialDocuments()[0];
  assert.deepEqual(demoDevices(doc), demoDevices(doc));
  assert.equal(demoDevices(doc).length, doc.deviceCount);
  assert.equal(new Set(demoDevices(doc).map((d) => d.id)).size, doc.deviceCount);
});

test('модули с объяснением недоступности не дублируются в верхней панели', () => {
  const unavailable = WORKSPACES.filter((w) => !w.available);
  assert.equal(unavailable.length > 0, true);
  assert.equal(unavailable.every((w) => typeof w.reason === 'string' && w.reason.length > 0), true);
  assert.equal(WORKSPACES.filter((w) => w.available).length, 3);
});

test('точка подключения E: команда Register/Request и снятие обработчика', () => {
  const shell = createShellIntegration();
  let calls = 0;
  const unregister = shell.commands.register([{ id: 'command.palette', title: 'Поиск и команды' }]);
  const unsubscribe = shell.commands.onRequest((id) => { if (id === 'command.palette') calls += 1; return true; });
  assert.equal(shell.commands.request('command.palette'), true);
  assert.equal(calls, 1);
  assert.equal(shell.commands.request('unknown'), false);
  unsubscribe();
  assert.equal(shell.commands.request('command.palette'), false);
  unregister();
  assert.equal(shell.commands.request('command.palette'), false);
});

test('точка подключения D: адаптер монтируется и снимается без вызовов', () => {
  const shell = createShellIntegration();
  const adapter = { contractVersion: 1 };
  assert.equal(shell.panelAdapter.current(), null);
  const unmount = shell.panelAdapter.mount(adapter);
  assert.equal(shell.panelAdapter.current(), adapter);
  unmount();
  assert.equal(shell.panelAdapter.current(), null);
});
