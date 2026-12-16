// ALPHA8-G: регрессии исправлений независимого ревью (G-02, G-03, R-03).
// Чистая логика без React/DOM; браузерные сценарии — в tools/alpha8-g-smoke.mjs.

import assert from 'node:assert/strict';
import test from 'node:test';

import { documentId, existingLocalId, localId, makeObjectRef, objectKey, projectId } from '../src/adapter/guards.ts';
import { routeKey } from '../src/shell/commands/hotkeys.ts';
import { isSaveCurrent } from '../src/session.ts';

const P1 = projectId('p1');
const D1 = documentId('doc-1');
const keyEvent = (over = {}) => ({
  key: 'k', code: 'KeyK', ctrlKey: false, metaKey: false,
  shiftKey: false, altKey: false, target: {}, ...over,
});

test('G-02: старые идентификаторы выбираются без перенумерации и изменения ссылок', () => {
  for (const id of ['QF 1', 'Щит 1', 'abc.def:1-2', 'x'.repeat(128)]) {
    const ref = makeObjectRef({ projectId: P1, documentId: D1 }, 'device', existingLocalId(id));
    assert.equal(ref.localId, id, 'исходная строка ID сохраняется');
    assert.equal(objectKey(ref), `p1/doc-1/device/${encodeURIComponent(id)}`);
  }
  // Новые строгие идентификаторы и составной ключ не ослаблены.
  assert.equal(localId('dev-1'), 'dev-1');
  assert.throws(() => localId('QF 1'), /localId/);
  for (const bad of ['', 'x'.repeat(129), 'a\nb', 42]) {
    assert.throws(() => existingLocalId(bad), /localId/);
  }
  const a = makeObjectRef({ projectId: P1, documentId: D1 }, 'device', existingLocalId('QF 1'));
  const b = makeObjectRef({ projectId: P1, documentId: D1 }, 'wire', existingLocalId('QF 1'));
  assert.notEqual(objectKey(a), objectKey(b), 'вид объекта по-прежнему разделяет ключи');
});

test('G-03: открытая модалка перехватывает Delete/Ctrl+Z/Y/O/S, но не Escape', () => {
  for (const over of [
    { key: 'Delete', code: 'Delete' },
    { key: 'z', code: 'KeyZ', ctrlKey: true },
    { key: 'y', code: 'KeyY', ctrlKey: true },
    { key: 'o', code: 'KeyO', ctrlKey: true },
    { key: 's', code: 'KeyS', ctrlKey: true },
    { key: 'k', code: 'KeyK', ctrlKey: true },
  ]) {
    assert.equal(routeKey(keyEvent(over), false, true), 'none', JSON.stringify(over));
  }
  assert.equal(routeKey(keyEvent({ key: 'Escape', code: 'Escape' }), false, true), 'escape');
  // Палитра оболочки сохраняет свою навигацию даже при открытом диалоге.
  assert.equal(routeKey(keyEvent({ key: 'ArrowDown', code: 'ArrowDown' }), true, true), 'down');
  assert.equal(routeKey(keyEvent({ key: 'Escape', code: 'Escape' }), true, true), 'close');
  assert.equal(routeKey(keyEvent({ ctrlKey: true }), false, false), 'shortcut');
});

test('R-03: сохранение N не сбрасывает dirty и не перепривязывает файл для ревизии N+1', () => {
  const n = { title: 'N' };
  const nPlusOne = { title: 'N+1' };
  assert.equal(isSaveCurrent(n, 5, n, 5), true);
  assert.equal(isSaveCurrent(n, 5, nPlusOne, 6), false, 'правка во время записи');
  assert.equal(isSaveCurrent(n, 5, nPlusOne, 5), false, 'замена проекта сбросила ревизию');
  assert.equal(isSaveCurrent(n, 5, n, 6), false);
});
