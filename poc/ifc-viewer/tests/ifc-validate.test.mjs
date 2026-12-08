import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateIfcBytes } from '../src/ifc-validate.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const good = new Uint8Array(fs.readFileSync(path.resolve(here, '../fixtures/house.ifc')));
const enc = new TextEncoder();

test('валидный IFC проходит проверку', () => {
  assert.equal(validateIfcBytes(good), true);
});

test('пустой файл отклоняется', () => {
  assert.throws(() => validateIfcBytes(new Uint8Array(0)), (e) => e.code === 'EMPTY_FILE');
});

test('мусор вместо IFC отклоняется', () => {
  assert.throws(() => validateIfcBytes(enc.encode('not an ifc at all')), (e) => e.code === 'NOT_IFC');
  assert.throws(() => validateIfcBytes(enc.encode('{"json": true}')), (e) => e.code === 'NOT_IFC');
});

test('gzip/ZIP маски отклоняются с понятным сообщением', () => {
  const gz = new Uint8Array([0x1f, 0x8b, 0x08, 0x00, 0, 0, 0, 0]);
  assert.throws(() => validateIfcBytes(gz), (e) => e.code === 'NOT_IFC' && /gzip/.test(e.message));
  const zip = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0]);
  assert.throws(() => validateIfcBytes(zip), (e) => e.code === 'NOT_IFC' && /ZIP/.test(e.message));
});

test('обрезанный IFC отклоняется (нет завершения)', () => {
  const truncated = good.slice(0, Math.floor(good.length / 2));
  assert.throws(() => validateIfcBytes(truncated), (e) => e.code === 'TRUNCATED_IFC');
});

test('IFC без секции DATA отклоняется', () => {
  const noData = enc.encode('ISO-10303-21;\nHEADER;\nENDSEC;\nEND-ISO-10303-21;');
  assert.throws(() => validateIfcBytes(noData), (e) => e.code === 'TRUNCATED_IFC');
});

test('превышение лимита размера отклоняется', () => {
  assert.throws(() => validateIfcBytes(good, { maxBytes: 1000 }), (e) => e.code === 'TOO_LARGE');
});

test('BOM перед ISO-10303-21 допускается', () => {
  const withBom = new Uint8Array([0xef, 0xbb, 0xbf, ...good]);
  assert.equal(validateIfcBytes(withBom), true);
});
