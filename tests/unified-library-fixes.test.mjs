// ALPHA8-J1-FIX · регрессионные тесты по замечаниям REV-J-001…REV-J-008.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';

const root = new URL('../src/', import.meta.url);
const read = name => fs.readFileSync(new URL(name, root), 'utf8');
const equipment = read('equipment-library.json');
const terminals = read('terminal-catalog.json');
const asData = source => 'data:text/javascript;base64,'
  + Buffer.from(stripTypeScriptTypes(source, { mode: 'strip' })).toString('base64');
const typesUrl = asData(read('library/types.ts'));
const canonicalUrl = asData(read('shared/canonical.ts'));
const modelUrl = asData(read('model.ts')
  .replace("import equipmentLibrary from './equipment-library.json';", `const equipmentLibrary = ${equipment};`)
  .replace("import terminalCatalogData from './terminal-catalog.json';", `const terminalCatalogData = ${terminals};`));
const libraryUrl = asData(read('library/unified-library.ts')
  .replace("import equipmentLibrary from '../equipment-library.json';", `const equipmentLibrary = ${equipment};`)
  .replace("import * as editor from '../model';", `import * as editor from '${modelUrl}';`)
  .replace("from '../shared/canonical'", `from '${canonicalUrl}'`)
  .replaceAll("from './types'", `from '${typesUrl}'`));

const editor = await import(modelUrl);
const lib = await import(libraryUrl);
const raw = JSON.parse(equipment);
const device = (overrides = {}) => ({ id: 'd-1', model: 'visio-1-808', x: 10, y: 20,
  label: 'QF1', notes: '', ...overrides });
const confirmed = (id, modelId, changes, extra = {}) => ({
  id, reason: 'проверка механизма', source: 'внутренний тест',
  modelId, verified: true, changes, ...extra,
});
const figure = (id, svg, attributes) => editor.validateFigure({
  id, name: 'Тестовая фигура ' + id, brand: 'Тест', series: 'Серия',
  category: 'Прочее', code: 'TEST-' + id, prefix: 'X',
  width: 10, height: 10, svg, source: 'внутренний тест', license: 'тестовая',
  contacts: [], snapPoints: [], snapLines: [], variants: [],
  ...(attributes ? { attributes } : {}),
});
const svgA = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect x="1" y="1" width="8" height="8"/></svg>';
const svgB = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>';
const resetFigures = () => {
  editor.registerEmbeddedFigures(editor.exportFigureLibrary([]));
  editor.setCustomFigures([]);
};

test('REV-J-001: двусторонняя изоляция вложенных структур экземпляра', () => {
  const source = device({
    layerId: 'base', mountId: 'rail-1',
    frame: { width: 100, height: 200, rails: [{ id: 'r1', y: 30, height: 9 }] },
    terminalExtras: [{ brand: 'EKF', code: 'JXB-ST-MARK', count: 2 }],
    terminalPorts: { source: 'manual', ports: [{ id: 'p1', x: 1, y: 2, side: 'top' }] },
  });
  const original = structuredClone(source);
  const instance = lib.createInstance(source);
  assert.deepEqual(instance.overrides.frame, original.frame);
  assert.deepEqual(instance.overrides.terminalExtras, original.terminalExtras);

  source.frame.width = 999;
  source.frame.rails[0].y = 77;
  source.terminalExtras[0].count = 9;
  source.terminalPorts.ports[0].x = 8;
  source.label = 'ИЗМЕНЕНО';
  assert.equal(instance.overrides.frame.width, 100);
  assert.equal(instance.overrides.frame.rails[0].y, 30);
  assert.equal(instance.overrides.terminalExtras[0].count, 2);
  assert.equal(instance.overrides.terminalPorts.ports[0].x, 1);
  assert.equal(instance.overrides.label, 'QF1');

  const other = lib.createInstance(source);
  instance.overrides.frame.width = 555;
  instance.overrides.frame.rails[0].y = 11;
  instance.overrides.terminalExtras[0].count = 3;
  assert.equal(other.overrides.frame.width, 999);
  assert.equal(other.overrides.frame.rails[0].y, 77);
  assert.equal(other.overrides.terminalExtras[0].count, 9);
  assert.equal(source.frame.width, 999, 'изменение экземпляра не должно менять устройство');

  const serialized = lib.serializeInstance(instance);
  instance.overrides.frame.width = 777;
  assert.equal(serialized.overrides.frame.width, 555);
  const restored = lib.readInstance(structuredClone(serialized));
  serialized.overrides.frame.width = 888;
  assert.equal(restored.overrides.frame.width, 555);
  const resolved = lib.resolveInstance(restored);
  resolved.overrides.frame.width = 333;
  assert.equal(restored.overrides.frame.width, 555);
});

test('REV-J-002: snapshot учитывает frame, bus, cross, контакты и отсутствие записи', () => {
  const base = lib.getLibraryRecord('visio-1-808');
  assert.ok(base);

  const withFrame = lib.createInstance(device({ model: base.id,
    frame: { width: 100, height: 200, rails: [] } })).snapshot;
  assert.equal(withFrame.width, 100);
  assert.equal(withFrame.height, 200);
  assert.equal(withFrame.code, base.code);
  assert.equal(withFrame.graphic, true);

  const bus = { kind: 'comb', role: 'generic', width: 72, height: 9, pitch: 18,
    firstX: 0, contactY: 4, side: 'top', poles: 4,
    contacts: [{ id: 'c1', name: '1' }, { id: 'c2', name: '2' }] };
  const withBus = lib.createInstance(device({ model: base.id, bus })).snapshot;
  assert.equal(withBus.width, 72);
  assert.equal(withBus.height, 9);
  assert.match(withBus.name, /Гребёнка/);
  assert.equal(withBus.code, '');
  assert.equal(withBus.contacts.length, 2);
  assert.equal(withBus.contacts[0].x, 0);
  assert.equal(withBus.contacts[1].x, 18);

  const cross = { width: 60, height: 40, holderWidth: 6, cover: true, rows: [{
    id: 'row1', label: '1', role: 'L1', x: 0, y: 10, width: 60, height: 20,
    pitch: 18, firstX: 5,
    contacts: [{ id: 'x1', name: '1', side: 'top' }, { id: 'x2', name: '2', side: 'bottom' }],
  }] };
  const withCross = lib.createInstance(device({ model: base.id, cross })).snapshot;
  assert.equal(withCross.width, 60);
  assert.equal(withCross.height, 40);
  assert.match(withCross.name, /Кросс-модуль/);
  assert.equal(withCross.contacts.length, 2);
  assert.equal(withCross.contacts[1].y, 10);
  assert.equal(withCross.graphic, true);

  const terminalModel = lib.getLibraryIndex().records.find(r => r.contacts.length > 0 && r.code);
  const terminalDevice = device({ model: terminalModel.id,
    terminalPorts: { source: 'manual', ports: terminalModel.contacts.map((c, i) => ({
      id: c.id, x: i + 1, y: i + 2, side: c.side })) } });
  const withPorts = lib.createInstance(terminalDevice).snapshot;
  assert.equal(withPorts.contacts.length, terminalModel.contacts.length);
  assert.equal(withPorts.contacts[0].x, 1);
  assert.equal(withPorts.contacts[0].y, 2);

  const overridden = lib.createInstance(device({ model: base.id, label: 'МОЯ МЕТКА', notes: 'примечание' }));
  assert.equal(overridden.snapshot.name, base.name, 'метка проекта — не имя модели');
  assert.equal(overridden.overrides.label, 'МОЯ МЕТКА');

  const missing = lib.createInstance(device({ model: 'visio-удалённая', label: 'УДАЛЁННАЯ' }));
  assert.equal(missing.snapshot.name, 'УДАЛЁННАЯ');
  assert.equal(missing.snapshot.code, '');
  const placeholder = lib.resolveInstance(missing).record;
  assert.equal(placeholder.name, 'УДАЛЁННАЯ');
  assert.equal(lib.createInstance(device({ model: 'visio-1-808', frame: { width: 150, height: 250, rails: [] } })).snapshot.width, 150);
  assert.equal(lib.resolveInstance(missing, { index: lib.getLibraryIndex() }).kind, 'missing');
});

test('REV-J-003: устойчивость пакета исправлений и явные статусы', () => {
  const index = lib.getLibraryIndex();
  const a = index.records.find(r => r.status === 'current');
  const b = index.records.find(r => r.status === 'current' && r.id !== a.id);
  const patchGood = confirmed('FIX-GOOD-1', a.id,
    [{ path: 'technical.attributes.Замечание аудита', value: 'проверено' }]);
  const patchNegative = confirmed('FIX-BAD-WIDTH', a.id,
    [{ path: 'mounting.width', value: -5 }]);
  const patchUnknownPath = confirmed('FIX-BAD-PATH', a.id,
    [{ path: 'mounting.prefix', value: 'X' }]);
  const patchMissing = confirmed('FIX-MISSING', 'нет-такой-записи',
    [{ path: 'name', value: 'x' }]);
  const patchPending = { ...confirmed('FIX-UNVERIFIED', b.id, [{ path: 'name', value: 'x' }]), verified: false };
  const patchDuplicate = { ...patchGood };
  const patchSecond = confirmed('FIX-GOOD-2', b.id,
    [{ path: 'category', value: 'Проверенная категория' }]);
  const result = lib.applyConfirmedPatches(index, [patchGood, patchNegative, patchUnknownPath,
    patchMissing, patchPending, patchDuplicate, patchSecond]);

  assert.deepEqual(result.applied, ['FIX-GOOD-1', 'FIX-GOOD-2']);
  assert.equal(result.pending.length, 5);
  const statuses = Object.fromEntries(result.outcomes.map(o => [o.id, o.status]));
  assert.equal(result.outcomes.filter(o => o.status === 'applied').length, 2);
  assert.equal(result.outcomes.find(o => o.id === 'FIX-BAD-WIDTH').status, 'invalid');
  assert.ok(result.outcomes.find(o => o.id === 'FIX-BAD-WIDTH').reason);
  assert.equal(result.outcomes.find(o => o.id === 'FIX-MISSING').status, 'missing');
  assert.equal(result.outcomes.find(o => o.id === 'FIX-UNVERIFIED').status, 'pending');
  assert.equal(lib.getLibraryRecord(a.id, result.index).technical.attributes['Замечание аудита'], 'проверено');
  assert.equal(lib.getLibraryRecord(b.id, result.index).category.name, 'Проверенная категория');
  assert.equal(lib.getLibraryRecord(a.id, index).revision, a.revision, 'исходный индекс не мутирует');
  assert.equal(lib.getLibraryRecord(a.id, index).technical.attributes['Замечание аудита'], undefined);

  const atomic = lib.applyConfirmedPatches(index, [confirmed('FIX-ATOMIC', b.id, [
    { path: 'name', value: 'Частично применено' },
    { path: 'mounting.height', value: 'не число' },
  ])]);
  assert.deepEqual(atomic.applied, []);
  assert.equal(atomic.outcomes[0].status, 'invalid');
  assert.equal(lib.getLibraryRecord(b.id, atomic.index).name, b.name);
  assert.equal(lib.getLibraryRecord(b.id, atomic.index).revision, b.revision);

  for (const value of [5, null, { x: 1 }, 'x', [{}]]) {
    const r = lib.applyConfirmedPatches(index, [confirmed('FIX-TYPE-' + String(value), a.id,
      [{ path: 'contacts', value }])]);
    assert.equal(r.outcomes[0].status, 'invalid', 'contacts=' + String(value));
  }
  const wrongSources = lib.applyConfirmedPatches(index, [confirmed('FIX-SOURCES', a.id,
    [{ path: 'sources', value: { kind: 'catalog' } }])]);
  assert.equal(wrongSources.outcomes[0].status, 'invalid');

  const stale = lib.applyConfirmedPatches(index, [confirmed('FIX-STALE', a.id,
    [{ path: 'name', value: 'x' }], { expectedRevision: a.revision + 1 })]);
  assert.equal(stale.outcomes[0].status, 'conflict');
  const current = lib.applyConfirmedPatches(index, [confirmed('FIX-CURRENT', a.id,
    [{ path: 'name', value: 'x' }], { expectedRevision: a.revision })]);
  assert.equal(current.outcomes[0].status, 'applied');

  const overlapping = lib.applyConfirmedPatches(index, [
    confirmed('FIX-OVERLAP-1', a.id, [{ path: 'code', value: 'A' }]),
    confirmed('FIX-OVERLAP-2', a.id, [{ path: 'code', value: 'B' }]),
  ]);
  assert.equal(overlapping.outcomes[0].status, 'applied');
  assert.equal(overlapping.outcomes[1].status, 'conflict');

  const repeated = lib.applyConfirmedPatches(result.index, [patchGood]);
  assert.equal(repeated.outcomes[0].status, 'conflict');
  assert.equal(lib.getLibraryRecord(a.id, repeated.index).revision,
    lib.getLibraryRecord(a.id, result.index).revision);

  const rejected = lib.applyConfirmedPatches(index, [{ id: '', verified: true }]);
  assert.equal(rejected.outcomes[0].status, 'rejected');
});

test('REV-J-004: неоднозначность артикулов не скрывается', () => {
  const index = lib.getLibraryIndex();
  const cases = ['zb-st-2.5-0', 'plc-jxb-st-2.5-4-2', 'plc-jxb-st-2.5-nlpe'];
  for (const code of cases) {
    const upper = lib.lookupBySku(code.toUpperCase(), undefined, index);
    const lower = lib.lookupBySku(code, undefined, index);
    assert.equal(upper.ambiguous, true, code);
    assert.equal(lower.ambiguous, true, code);
    assert.equal(upper.records.length, 2, code);
    assert.deepEqual(upper.records.map(r => r.id).sort(), lower.records.map(r => r.id).sort());
    assert.equal(upper.record.id, lower.record.id);
    assert.equal(lib.findBySku(code, undefined, index).id, lower.record.id,
      'совместимая обёртка возвращает первое совпадение');
  }
  const narrowed = lib.lookupBySku('zb-st-2.5-0', 'EKF', index);
  assert.equal(narrowed.ambiguous, true);
  const none = lib.lookupBySku('нет-такого-артикула', undefined, index);
  assert.equal(none.ambiguous, false);
  assert.equal(none.record, undefined);
  assert.equal(index.records.length, 441, 'дубли не удалены');
});

test('REV-J-005: инвалидация кеша по подписи, а не по длине каталога', async t => {
  resetFigures();
  const first = lib.getLibraryIndex();
  assert.strictEqual(lib.getLibraryIndex(), first, 'повторное обращение не пересоздаёт индекс');
  const start = performance.now();
  for (let i = 0; i < 100; i++) assert.strictEqual(lib.getLibraryIndex(), first);
  t.diagnostic('100 обращений к кешу: ' + (performance.now() - start).toFixed(1) + ' мс');
  assert.ok(performance.now() - start < 5000);

  const a = figure('cache-fig-a', svgA);
  const b = figure('cache-fig-b', svgB);
  try {
    editor.setCustomFigures([a]);
    const withA = lib.getLibraryIndex();
    assert.notStrictEqual(withA, first);
    assert.ok(withA.records.some(r => r.id === 'cache-fig-a'));
    assert.strictEqual(lib.getLibraryIndex(), withA);

    editor.setCustomFigures([b]);
    const withB = lib.getLibraryIndex();
    assert.notStrictEqual(withB, withA, 'замена при той же длине каталога должна инвалидировать кеш');
    assert.ok(!withB.records.some(r => r.id === 'cache-fig-a'));
    assert.ok(withB.records.some(r => r.id === 'cache-fig-b'));

    editor.setCustomFigures([figure('cache-fig-b', svgB, { 'Замечание': 'изменено' })]);
    const changed = lib.getLibraryIndex();
    assert.notStrictEqual(changed, withB, 'изменение вложенных атрибутов должно инвалидировать кеш');
    assert.equal(changed.records.find(r => r.id === 'cache-fig-b').technical.attributes['Замечание'], 'изменено');
  } finally {
    resetFigures();
  }
});

test('REV-J-006: разделение статусов embedded / custom / generated', () => {
  resetFigures();
  try {
    const embedded = figure('embedded-fig', svgA);
    editor.registerEmbeddedFigures(editor.exportFigureLibrary([embedded]));
    const embeddedIndex = lib.buildLibraryIndex();
    assert.equal(lib.getLibraryRecord('embedded-fig', embeddedIndex).status, 'embedded');
    assert.equal(embeddedIndex.records.filter(r => r.status === 'generated').length, 368);

    editor.setCustomFigures([figure('custom-fig', svgB)]);
    const customIndex = lib.buildLibraryIndex();
    assert.equal(lib.getLibraryRecord('custom-fig', customIndex).status, 'custom');
    assert.equal(lib.getLibraryRecord('embedded-fig', customIndex).status, 'embedded');
    assert.equal(lib.getLibraryRecord('visio-1-808', customIndex).mounting.artwork.image,
      lib.getLibraryRecord('visio-1-808', lib.getLibraryIndex()).mounting.artwork.image,
      'монтажная графика не должна меняться');
  } finally {
    resetFigures();
  }
});

test('REV-J-007/008: legacyIds и минимальная проверка вложенных overrides', () => {
  const index = lib.getLibraryIndex();
  for (const record of index.records) {
    assert.equal(record.legacyIds.includes(record.id), false, record.id);
  }
  assert.equal(lib.getLibraryRecord('glaydino-1-808')?.id, 'visio-1-808');
  assert.equal(lib.getLibraryRecord(raw.models[0].id)?.id, raw.models[0].id);

  const valid = lib.serializeInstance(lib.createInstance(device({
    frame: { width: 10, height: 20, rails: [] } })));
  assert.doesNotThrow(() => lib.readInstance(valid));
  const bad = [
    { frame: [] }, { bus: null }, { cross: 'x' },
    { terminalExtras: 3 }, { terminalPorts: [] }, { layerId: 5 }, { x: NaN },
  ];
  for (const override of bad) {
    const broken = structuredClone(valid);
    Object.assign(broken.overrides, override);
    assert.throws(() => lib.readInstance(broken), /Некорректная ссылка/, JSON.stringify(override));
  }
  const brokenContacts = structuredClone(valid);
  brokenContacts.snapshot.contacts = [{ id: 'p1', name: '1', side: 'left', x: 0, y: 0 }];
  assert.throws(() => lib.readInstance(brokenContacts), /Некорректная ссылка/);
});

test('инвентаризация после исправлений: 412 / 29 / 441 / 410 и все дубли', () => {
  assert.equal(editor.catalog.length, 412);
  assert.equal(editor.catalog.filter(editor.preferredCatalogModel).length, 410);
  assert.equal(raw.legacyModels.length, 29);
  assert.equal(lib.getLibraryIndex().records.length, 441);
  const statuses = lib.getLibraryIndex().records.reduce((acc, r) =>
    (acc[r.status] = (acc[r.status] || 0) + 1, acc), {});
  assert.deepEqual(statuses, { current: 44, legacy: 29, generated: 368 });
  for (const code of ['zb-st-2.5-0', 'plc-jxb-st-2.5-4-2', 'plc-jxb-st-2.5-nlpe']) {
    assert.equal(lib.lookupBySku(code).records.length, 2, code);
  }
  assert.equal(new Set(lib.getLibraryIndex().records.map(r => r.id)).size, 441);
});

test('REV-J1F-001: несериализуемые значения дают диагностическую ошибку, не DOMException', () => {
  const broken = device({
    frame: { width: 10, height: 20, rails: [], handler: () => 1 },
  });
  let caught;
  try { lib.createInstance(broken); } catch (error) { caught = error; }
  assert.ok(caught instanceof Error);
  assert.notEqual(caught?.name, 'DataCloneError', 'нативный DOMException не выходит наружу');
  assert.match(caught?.message ?? '', /Несериализуемое значение.*frame|Несериализуемое значение.*overrides/s);
  assert.match(caught?.message ?? '', /Допустимы только данные JSON/);
  assert.doesNotThrow(() => lib.createInstance(device({ frame: { width: 10, height: 20, rails: [] } })));
});

test('REV-J1F-002: ревизия каталога инвалидирует индекс при любом изменении записей', () => {
  resetFigures();
  const before = lib.getLibraryIndex();
  const revisionBefore = editor.catalogRevision();
  const svgSameLengthA = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect x="1" y="1" width="8" height="8"/></svg>';
  const svgSameLengthB = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect x="2" y="2" width="7" height="7"/></svg>';
  assert.equal(svgSameLengthA.length, svgSameLengthB.length);
  // Имя фигуры и списки вариантов не меняются: перестроение не может быть
  // вызвано случайной сменой model.name (REV-J2A-001).
  const makeFigure = (source, svg, snapPoints) => editor.validateFigure({
    id: 'j1f-fig', name: 'Фигура', brand: 'Тест', series: 'Серия', category: 'Прочее',
    code: 'J1F', prefix: 'X', width: 10, height: 10, svg, source, license: 'тестовая',
    contacts: [], snapPoints, snapLines: [], variants: [],
  });
  try {
    editor.setCustomFigures([makeFigure('источник-A', svgSameLengthA, [{ id: 'p1', name: '1', x: 1, y: 1 }])]);
    const afterA = lib.getLibraryIndex();
    assert.notStrictEqual(afterA, before);
    assert.ok(editor.catalogRevision() > revisionBefore);
    const recordA = lib.getLibraryRecord('j1f-fig', afterA);
    assert.equal(recordA.name, 'Фигура');
    assert.equal(recordA.sources[0].title, 'источник-A');

    editor.setCustomFigures([makeFigure('источник-B', svgSameLengthB, [{ id: 'p2', name: '2', x: 2, y: 2 }])]);
    const afterB = lib.getLibraryIndex();
    assert.notStrictEqual(afterB, afterA, 'смена source/snapPoints и SVG той же длины обновляет индекс');
    const recordB = lib.getLibraryRecord('j1f-fig', afterB);
    assert.equal(recordB.name, 'Фигура');
    assert.equal(recordB.sources[0].title, 'источник-B');
    assert.notEqual(recordB.mounting.artwork.image, recordA.mounting.artwork.image);
  } finally {
    resetFigures();
  }
  assert.equal(lib.getLibraryIndex().records.length, 441);
});
