import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LIMITS, escapeHtml, safeText, isCoordMm, isHeightMm, isValidId, isValidIfcGuid,
  isValidElementRef, ImportError, describeImportError, assertByteLimit,
} from '../src/sanitize.mjs';

test('escapeHtml экранирует опасные символы', () => {
  assert.equal(escapeHtml('<img src=x onerror=alert(1)>'), '&lt;img src&#61;x onerror&#61;alert(1)&gt;');
  assert.equal(escapeHtml('a"b\'c&d'), 'a&quot;b&#39;c&amp;d');
  assert.equal(escapeHtml(null), '');
});

test('safeText обрезает длину и убирает управляющие символы', () => {
  assert.equal(safeText('  hello  '), 'hello');
  assert.equal(safeText('a\u0000b\u001fc'), 'abc');
  const long = 'x'.repeat(5000);
  assert.equal(safeText(long, 10).length, 10);
  // HTML-теги НЕ вырезаются (это не задача safeText) — их безопасно выводит UI.
  assert.equal(safeText('<b>x</b>'), '<b>x</b>');
});

test('координаты и высоты проверяются на конечность и диапазон', () => {
  assert.ok(isCoordMm(0));
  assert.ok(isCoordMm(-9000));
  assert.ok(!isCoordMm(Infinity));
  assert.ok(!isCoordMm(NaN));
  assert.ok(!isCoordMm('100'));
  assert.ok(!isCoordMm(1e12));
  assert.ok(isHeightMm(300));
  assert.ok(!isHeightMm(1e9));
});

test('ID электроточек: строгий формат', () => {
  for (const ok of ['SOCK-0001', 'SW-1', 'CBL-000123', 'PNL-0001', 'JB-0002']) {
    assert.ok(isValidId(ok), 'должен быть валиден: ' + ok);
  }
  for (const bad of ['sock-1', '<script>-1', 'SOCK-', '-1', 'SOCK-1;drop', 'SOCK 1', 'A'.repeat(80) + '-1', '']) {
    assert.ok(!isValidId(bad), 'должен быть невалиден: ' + JSON.stringify(bad));
  }
});

test('IFC GUID: 22 символа допустимого алфавита', () => {
  assert.ok(isValidIfcGuid('3g46_woBL6sugXeY5_WP6n'));
  assert.ok(isValidIfcGuid('0000000000000000000000'));
  assert.ok(!isValidIfcGuid('short'));
  assert.ok(!isValidIfcGuid('<script>alert(1)</script>'));
  assert.ok(!isValidIfcGuid(null));
});

test('ссылки на элементы: только положительные целые', () => {
  assert.ok(isValidElementRef(1));
  assert.ok(isValidElementRef(null));
  assert.ok(!isValidElementRef(0));
  assert.ok(!isValidElementRef(-5));
  assert.ok(!isValidElementRef(1.5));
  assert.ok(!isValidElementRef('70'));
});

test('assertByteLimit: пустой и слишком большой файл', () => {
  assert.equal(assertByteLimit(new Uint8Array(10), 100, 'IFC'), 10);
  assert.throws(() => assertByteLimit(new Uint8Array(0), 100, 'IFC'), (e) => e.code === 'EMPTY_FILE');
  assert.throws(() => assertByteLimit(new Uint8Array(200), 100, 'IFC'), (e) => e.code === 'TOO_LARGE');
});

test('describeImportError не раскрывает внутренние детали', () => {
  const e = new ImportError('NOT_IFC', 'Это не текстовый IFC-файл');
  assert.equal(describeImportError(e), 'Это не текстовый IFC-файл');
  assert.match(describeImportError(new Error('internal x')), /Не удалось прочитать файл/);
  assert.equal(describeImportError(null), 'Не удалось прочитать файл');
});

test('лимиты заданы и положительны', () => {
  for (const [k, v] of Object.entries(LIMITS)) {
    assert.ok(typeof v === 'number' && v > 0, `лимит ${k} должен быть > 0`);
  }
});
