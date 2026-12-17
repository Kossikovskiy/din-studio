// ALPHA8-J2-A-FIX · регрессия жизненного цикла индекса и защиты внутренних данных.
// Каждое изменяемое поле проверяется отдельным тестом, чтобы одно изменение не
// маскировало дефект другого (REV-J2A-001). Сценарии проектов, щитов и
// пользовательского оборудования — по списку замечаний ревью.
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
const projectOverlayUrl = asData(read('library/project-overlay.ts'));
const integrationUrl = asData(read('library/app-integration.ts')
  .replace("import * as editor from '../model';", `import * as editor from '${modelUrl}';`)
  .replace("from './unified-library'", `from '${libraryUrl}'`)
  .replace("from './project-overlay'", `from '${projectOverlayUrl}'`));

const editor = await import(modelUrl);
const lib = await import(libraryUrl);
const app = await import(integrationUrl);

const svgA = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect x="1" y="1" width="8" height="8"/></svg>';
// Совпадает по длине с svgA, отличается содержимым (REV-J2A-001).
const svgB = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect x="2" y="2" width="7" height="7"/></svg>';
assert.equal(svgA.length, svgB.length);

const base = overrides => ({
  id: 'lifecycle-fig', name: 'Фигура жизненного цикла', brand: '', series: '',
  category: 'Прочее', code: 'LC-1', prefix: 'X', width: 10, height: 10,
  svg: svgA, source: 'источник-A', license: 'тестовая',
  contacts: [], snapPoints: [], snapLines: [], variants: [],
  ...overrides,
});
const figure = overrides => editor.validateFigure(base(overrides));
const resetFigures = () => {
  editor.registerEmbeddedFigures(editor.exportFigureLibrary([]));
  editor.setCustomFigures([]);
};
const record = id => lib.getLibraryRecord(id, lib.getLibraryIndex());

test('REV-J2A-001 · изменение только source перестраивает индекс', () => {
  resetFigures();
  try {
    editor.setCustomFigures([figure({ source: 'источник-АА' })]);
    const first = lib.getLibraryIndex();
    assert.equal(record('lifecycle-fig').sources[0].title, 'источник-АА');

    editor.setCustomFigures([figure({ source: 'источник-ББ' })]);
    const second = lib.getLibraryIndex();
    assert.notStrictEqual(second, first, 'смена только source должна перестроить индекс');
    assert.equal(record('lifecycle-fig').sources[0].title, 'источник-ББ');
    assert.equal(record('lifecycle-fig').name, 'Фигура жизненного цикла');
  } finally {
    resetFigures();
  }
});

test('REV-J2A-001 · изменение только snapPoints перестраивает индекс', () => {
  resetFigures();
  try {
    editor.setCustomFigures([figure({ snapPoints: [{ id: 'p1', name: '1', x: 1, y: 1 }] })]);
    const first = lib.getLibraryIndex();
    assert.equal(editor.getModel('lifecycle-fig').snapPoints[0].x, 1);

    editor.setCustomFigures([figure({ snapPoints: [{ id: 'p1', name: '1', x: 2, y: 2 }] })]);
    const second = lib.getLibraryIndex();
    assert.notStrictEqual(second, first, 'смена только snapPoints должна перестроить индекс');
    assert.equal(editor.getModel('lifecycle-fig').snapPoints[0].x, 2);
    assert.equal(record('lifecycle-fig').mounting.width, 10);
  } finally {
    resetFigures();
  }
});

test('REV-J2A-001 · изменение только snapLines перестраивает индекс', () => {
  resetFigures();
  try {
    const line = (to) => [{ id: 'l1', name: 'L', axis: 'x', position: 1, from: 0, to }];
    editor.setCustomFigures([figure({ snapLines: line(5) })]);
    const first = lib.getLibraryIndex();
    assert.equal(editor.getModel('lifecycle-fig').snapLines[0].to, 5);

    editor.setCustomFigures([figure({ snapLines: line(6) })]);
    const second = lib.getLibraryIndex();
    assert.notStrictEqual(second, first, 'смена только snapLines должна перестроить индекс');
    assert.equal(editor.getModel('lifecycle-fig').snapLines[0].to, 6);
  } finally {
    resetFigures();
  }
});

test('REV-J2A-001 · изменение только SVG той же длины перестраивает индекс', () => {
  resetFigures();
  try {
    editor.setCustomFigures([figure({ svg: svgA })]);
    const first = lib.getLibraryIndex();
    const imageA = record('lifecycle-fig').mounting.artwork.image;

    editor.setCustomFigures([figure({ svg: svgB })]);
    const second = lib.getLibraryIndex();
    assert.notStrictEqual(second, first, 'смена SVG при сохранении длины должна перестроить индекс');
    const imageB = record('lifecycle-fig').mounting.artwork.image;
    assert.notEqual(imageB, imageA);
    assert.ok(imageB.includes(encodeURIComponent(svgB)));
  } finally {
    resetFigures();
  }
});

test('REV-J2A-001 · изменение только variantName перестраивает индекс', () => {
  resetFigures();
  try {
    const variants = (name) => [{ id: 'v1', name, code: 'LC-V', parameters: '' }];
    editor.setCustomFigures([figure({ variants: variants('Вариант A') })]);
    const first = lib.getLibraryIndex();
    assert.equal(record('lifecycle-fig--v1').technical.extra.variantName, 'Вариант A');

    editor.setCustomFigures([figure({ variants: variants('Вариант B') })]);
    const second = lib.getLibraryIndex();
    assert.notStrictEqual(second, first, 'смена только variantName должна перестроить индекс');
    assert.equal(record('lifecycle-fig--v1').technical.extra.variantName, 'Вариант B');
  } finally {
    resetFigures();
  }
});

test('REV-J2A-001 · изменение basic отражается в technical.extra после инвалидации', t => {
  resetFigures();
  try {
    // Во входных каталогах Alpha 8 нет моделей с basic, и фигуры проекта его не
    // задают. Проверяется преобразование записи: обогащение модели с явной
    // инвалидацией — документированный путь для осознанного внешнего изменения.
    editor.setCustomFigures([figure({})]);
    const model = editor.getModel('lifecycle-fig');
    model.basic = { poles: 3, cap: 'C16', bar: '3P' };
    lib.invalidateLibraryIndex();
    const index = lib.getLibraryIndex();
    const entry = lib.getLibraryRecord('lifecycle-fig', index);
    assert.equal(entry.technical.extra.poles, 3);
    assert.equal(entry.technical.extra.cap, 'C16');
    assert.equal(entry.technical.extra.bar, '3P');
    t.diagnostic('basic отсутствует во входных данных; проверен перенос через invalidateLibraryIndex()');
  } finally {
    resetFigures();
  }
});

const projectFigure = ({ source, svg, contactX }) => editor.validateFigure({
  id: 'project-fig', name: 'Фигура проекта', brand: 'Тест', series: 'Серия',
  category: 'Прочее', code: 'PROJ-1', prefix: 'X', width: 10, height: 10,
  svg, source, license: 'тестовая',
  contacts: [{ id: 'c1', name: '1', side: 'top', x: contactX, y: 1 }],
  snapPoints: [], snapLines: [], variants: [],
});

test('REV-J2A-001 · проекты A и B с одинаковым ID фигуры не подменяют записи', () => {
  resetFigures();
  try {
    editor.setCustomFigures([projectFigure({ source: 'источник-АА', svg: svgA, contactX: 1 })]);
    const indexA = lib.getLibraryIndex();
    const recordA = lib.getLibraryRecord('project-fig', indexA);
    assert.equal(recordA.sources[0].title, 'источник-АА');
    assert.equal(recordA.contacts[0].x, 1);
    assert.ok(recordA.mounting.artwork.image.includes(encodeURIComponent(svgA)));

    editor.setCustomFigures([projectFigure({ source: 'источник-ББ', svg: svgB, contactX: 2 })]);
    const indexB = lib.getLibraryIndex();
    assert.notStrictEqual(indexB, indexA);
    const recordB = lib.getLibraryRecord('project-fig', indexB);
    assert.equal(recordB.sources[0].title, 'источник-ББ');
    assert.equal(recordB.contacts[0].x, 2);
    assert.ok(recordB.mounting.artwork.image.includes(encodeURIComponent(svgB)));
    assert.notEqual(recordB.mounting.artwork.image, recordA.mounting.artwork.image);
  } finally {
    resetFigures();
  }
});

test('REV-J2A-001 · повторное открытие проекта A возвращает записи A', () => {
  resetFigures();
  try {
    const openA = () => editor.setCustomFigures([
      projectFigure({ source: 'источник-АА', svg: svgA, contactX: 1 })]);
    openA();
    assert.equal(record('project-fig').sources[0].title, 'источник-АА');
    editor.setCustomFigures([projectFigure({ source: 'источник-ББ', svg: svgB, contactX: 2 })]);
    assert.equal(record('project-fig').sources[0].title, 'источник-ББ');

    openA();
    const reopened = lib.getLibraryIndex();
    const again = lib.getLibraryRecord('project-fig', reopened);
    assert.equal(again.sources[0].title, 'источник-АА');
    assert.equal(again.contacts[0].x, 1);
    assert.ok(again.mounting.artwork.image.includes(encodeURIComponent(svgA)));
  } finally {
    resetFigures();
  }
});

test('REV-J2A-001 · проект без embedded-фигур после проекта с ними', () => {
  resetFigures();
  try {
    editor.setCustomFigures([projectFigure({ source: 'источник-АА', svg: svgA, contactX: 1 })]);
    assert.equal(lib.getLibraryIndex().records.length, 442);

    editor.setCustomFigures([]);
    const clean = lib.getLibraryIndex();
    assert.equal(clean.records.length, 441);
    assert.equal(lib.getLibraryRecord('project-fig', clean), undefined);
    assert.equal(lib.getLibraryRecord('visio-1-808', clean).id, 'visio-1-808');
  } finally {
    resetFigures();
  }
});

test('REV-J2A-001 · переключение щитов внутри проекта не меняет общий индекс', () => {
  resetFigures();
  const index = lib.getLibraryIndex();
  const revision = editor.catalogRevision();
  const board = (x, label) => ({ id: 'd-' + label, model: 'visio-1-808',
    x, y: 20, label, notes: '', frame: { width: 100, height: 200, rails: [] } });
  const boardA = lib.createInstance(board(10, 'QF1'), undefined, index);
  const boardB = lib.createInstance(board(300, 'QF2'), undefined, index);
  assert.notStrictEqual(boardA.overrides, boardB.overrides);
  assert.equal(boardA.overrides.x, 10);
  assert.equal(boardB.overrides.x, 300);
  assert.equal(boardA.overrides.label, 'QF1');
  assert.equal(boardB.overrides.label, 'QF2');
  assert.strictEqual(lib.getLibraryIndex(), index, 'переключение щитов не меняет каталог');
  assert.equal(editor.catalogRevision(), revision);
  assert.equal(app.sharedCatalogReader().getModel('visio-1-808').id, 'visio-1-808');
});

test('REV-J2A-001 · добавление и удаление пользовательского оборудования', () => {
  resetFigures();
  const before = lib.getLibraryIndex();
  try {
    editor.setCustomFigures([figure({ id: 'added-fig' })]);
    const added = lib.getLibraryIndex();
    assert.notStrictEqual(added, before);
    assert.equal(added.records.length, 442);
    assert.ok(lib.getLibraryRecord('added-fig', added));

    editor.setCustomFigures([]);
    const removed = lib.getLibraryIndex();
    assert.notStrictEqual(removed, added);
    assert.equal(removed.records.length, 441);
    assert.equal(lib.getLibraryRecord('added-fig', removed), undefined);
  } finally {
    resetFigures();
  }
});

test('REV-J2A-002 · индекс и вложенные структуры защищены от внешней мутации', () => {
  resetFigures();
  const index = lib.getLibraryIndex();
  const target = index.records.find(item => item.id === 'visio-1-808');
  const withContact = index.records.find(item => item.contacts.length > 0);
  const name = target.name;
  assert.equal(Object.isFrozen(index), true);
  assert.equal(Object.isFrozen(index.records), true);
  assert.equal(Object.isFrozen(target), true);
  assert.equal(Object.isFrozen(target.technical), true);
  assert.equal(Object.isFrozen(target.technical.attributes), true);
  assert.equal(Object.isFrozen(target.technical.extra), true);
  assert.equal(Object.isFrozen(target.mounting), true);
  if (target.mounting.artwork) assert.equal(Object.isFrozen(target.mounting.artwork), true);
  assert.equal(Object.isFrozen(target.contacts), true);
  assert.equal(Object.isFrozen(withContact.contacts), true);
  assert.equal(Object.isFrozen(withContact.contacts[0]), true);
  assert.equal(Object.isFrozen(target.representations), true);
  assert.equal(Object.isFrozen(target.legacyIds), true);
  assert.equal(Object.isFrozen(target.bom.compatibleSku), true);
  assert.equal(Object.isFrozen(target.sources), true);
  assert.equal(Object.isFrozen(target.variants), true);

  assert.throws(() => { target.name = 'HACKED'; }, TypeError);
  assert.throws(() => { target.technical.attributes['Подмена'] = 'x'; }, TypeError);
  assert.throws(() => { target.mounting.width = 999; }, TypeError);
  if (target.mounting.artwork) {
    assert.throws(() => { target.mounting.artwork.image = 'data:,'; }, TypeError);
  }
  assert.throws(() => { withContact.contacts.push({}); }, TypeError);
  assert.throws(() => { withContact.contacts[0].x = 999; }, TypeError);
  assert.throws(() => { target.legacyIds.push('hacked'); }, TypeError);
  assert.throws(() => { target.representations.reverse(); }, TypeError);
  assert.throws(() => { target.bom.compatibleSku.push('HACKED'); }, TypeError);
  assert.throws(() => { target.sources[0].title = 'HACKED'; }, TypeError);
  assert.throws(() => { target.variants.push('hacked'); }, TypeError);
  assert.throws(() => { index.records.splice(0, 1); }, TypeError);
  assert.throws(() => { index.appliedPatches.push('HACKED'); }, TypeError);
  assert.equal(target.name, name);
  assert.equal(lib.getLibraryRecord('visio-1-808').name, name);

  // Внутренние Map/Set не публикуются: мост и индекс содержат только данные.
  const seen = new Set();
  const walk = (value) => {
    if (value === null || typeof value !== 'object' || seen.has(value)) return;
    seen.add(value);
    assert.equal(value instanceof Map || value instanceof Set, false, 'Map/Set не выходят из библиотеки');
    for (const key of Object.keys(value)) walk(value[key]);
  };
  walk(index);
});

test('REV-J2A-002 · результаты поиска не мутируют общий индекс', () => {
  const index = lib.getLibraryIndex();
  const lookup = lib.lookupBySku('zb-st-2.5-0', undefined, index);
  assert.equal(lookup.ambiguous, true);
  assert.equal(Object.isFrozen(lookup.records), false, 'массив результата — копия');
  lookup.records.reverse();
  lookup.records.pop();
  assert.equal(lib.getLibraryIndex(), index);
  assert.equal(lib.lookupBySku('zb-st-2.5-0', undefined, index).records.length, 2);
  assert.throws(() => { lookup.records[0].name = 'HACKED'; }, TypeError);
  assert.equal(lib.getLibraryIndex().records.filter(r => r.code === 'zb-st-2.5-0').length, 2);
});

test('REV-J2A-002 · CatalogReader и проекции возвращают копии, не живые записи', () => {
  const index = lib.getLibraryIndex();
  const view = app.sharedCatalogReader().getModel('visio-1-808');
  const sourceName = view.name;
  assert.equal(Object.isFrozen(view), false, 'проекция CatalogReader — новый объект');
  view.name = 'HACKED';
  assert.equal(app.sharedCatalogReader().getModel('visio-1-808').name, sourceName);
  assert.equal(lib.getLibraryRecord('visio-1-808', index).name, sourceName);
  const entry = app.resolveCatalogEntry('visio-1-808');
  assert.equal(entry.record.name, sourceName);
  assert.equal(Object.isFrozen(entry.record), true);
});
