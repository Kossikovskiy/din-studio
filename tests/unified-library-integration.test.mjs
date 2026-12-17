// ALPHA8-J2-A · интеграционные тесты: единая библиотека используется приложением.
// Исходники загружаются так же, как в остальных тестах, без сборки React.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { stripTypeScriptTypes } from 'node:module';

const rootUrl = new URL('../src/', import.meta.url);
const repoRoot = fileURLToPath(new URL('../', import.meta.url));
const read = name => fs.readFileSync(new URL(name, rootUrl), 'utf8');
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
const raw = JSON.parse(equipment);
const figureSvg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect x="1" y="1" width="8" height="8"/></svg>';
const testFigure = id => editor.validateFigure({
  id, name: 'Интеграционная фигура ' + id, brand: 'Тест', series: 'Серия',
  category: 'Прочее', code: 'INT-' + id, prefix: 'X',
  width: 10, height: 10, svg: figureSvg, source: 'внутренний тест', license: 'тестовая',
  contacts: [], snapPoints: [], snapLines: [], variants: [],
});
const resetFigures = () => {
  editor.registerEmbeddedFigures(editor.exportFigureLibrary([]));
  editor.setCustomFigures([]);
};

test('единый доступ: приложение и адаптер получают один индекс и один CatalogReader', () => {
  const index = app.sharedLibrary();
  assert.strictEqual(app.sharedLibrary(), index, 'индекс не должен пересоздаваться');
  const reader = app.sharedCatalogReader();
  assert.strictEqual(app.sharedCatalogReader(), reader, 'CatalogReader один на приложение');
  assert.equal(Object.hasOwn(reader, 'catalog'), false, 'reader не хранит копию каталога');
  assert.equal(Object.hasOwn(reader, 'records'), false, 'reader не хранит копию записей');
  const view = reader.getModel('visio-1-808');
  const record = lib.getLibraryRecord('visio-1-808', index);
  assert.deepEqual(view, {
    id: record.id, name: record.name,
    width: record.mounting.width, height: record.mounting.height,
    prefix: record.mounting.prefix,
  });
  assert.equal(reader.getModel('нет-такой-модели'), null);
});

test('два щита получают одну модель с разными параметрами проекта', () => {
  const sample = JSON.parse(fs.readFileSync(
    fileURLToPath(new URL('../docs/fixtures/unified-library/instances.sample.json', import.meta.url)), 'utf8'));
  const index = app.sharedLibrary();
  const boardA = lib.resolveInstance(lib.readInstance(sample.instances[0]), { index });
  const boardB = lib.resolveInstance(lib.readInstance(sample.instances[1]), { index });
  assert.equal(boardA.kind, 'resolved');
  assert.equal(boardB.kind, 'resolved');
  assert.strictEqual(boardA.record, boardB.record, 'модель общая для всех щитов');
  assert.notStrictEqual(boardA.overrides, boardB.overrides);
  assert.equal(boardA.overrides.label, 'QF1');
  assert.equal(boardB.overrides.label, 'QF2');
  assert.equal(boardA.overrides.x, 20);
  assert.equal(boardB.overrides.x, 60);
  assert.equal('artwork' in boardA.snapshot, false, 'полная графика в проект не копируется');
});

test('старые идентификаторы разрешаются и в библиотеке, и в редакторе', () => {
  const index = app.sharedLibrary();
  assert.equal(lib.getLibraryRecord('glaydino-1-808', index).id, 'visio-1-808');
  assert.equal(app.sharedCatalogReader().getModel('glaydino-1-808').id, 'visio-1-808');
  const entry = app.resolveCatalogEntry('glaydino-1-808');
  assert.equal(entry.record.id, 'visio-1-808');
  assert.equal(entry.model.id, 'visio-1-808');
  assert.equal(app.resolveCatalogEntry('нет-такой-модели'), null);
});

test('фильтры панели оборудования сохранены при чтении из библиотеки', () => {
  const expected = editor.catalog.filter(editor.preferredCatalogModel).map(m => m.id);
  const candidates = app.libraryEquipmentCandidates();
  assert.deepEqual(candidates.map(c => c.modelId), expected);
  assert.equal(candidates.length, 410, 'состав панели не изменился');
  const first = candidates[0];
  const model = editor.getModel(first.modelId);
  assert.equal(first.keywords[0], model.code ?? '');
  assert.equal(first.keywords[1], model.brand ?? '');
  assert.equal(first.keywords[2], model.series ?? '');
  assert.equal(first.keywords[3], model.category ?? '');
  assert.equal(first.keywords[4], model.prefix ?? '');
  assert.equal(first.keywords[5], first.modelId);
  assert.ok(first.keywords.includes('sku'));
  assert.ok(first.keywords.includes('артикул'));
});

test('REV-J2A-005: ключевые слова палитры совпадают с прежней формулой', () => {
  // Формула палитры до ALPHA8-J2-A (src/shell/App.tsx): пустые brand/series
  // остаются пустыми строками, raw-поля не заменяются подписями по умолчанию.
  const expected = editor.catalog.filter(editor.preferredCatalogModel).map(m => [
    m.code ?? '', m.brand ?? '', m.series ?? '', m.category ?? '',
    m.prefix ?? '', m.id, 'sku', 'артикул']);
  const candidates = app.libraryEquipmentCandidates();
  assert.equal(candidates.length, expected.length);
  for (let i = 0; i < candidates.length; i += 1) {
    assert.equal(candidates[i].modelId, expected[i][5]);
    assert.deepEqual([...candidates[i].keywords], expected[i], candidates[i].modelId);
  }
});

test('REV-J2A-005: поиск палитры по артикулу, названию, производителю, серии и регистру', () => {
  const candidates = app.libraryEquipmentCandidates();
  const haystack = candidate => [candidate.name, ...candidate.keywords].join(' ').toLowerCase();
  const find = raw => candidates.filter(candidate => haystack(candidate).includes(raw.trim().toLowerCase()));
  const record = lib.getLibraryRecord('visio-1-808', app.sharedLibrary());
  const model = editor.getModel('visio-1-808');

  const byCode = find(record.code);
  assert.ok(byCode.some(c => c.modelId === 'visio-1-808'), 'поиск по артикулу');
  const byName = find(model.name);
  assert.ok(byName.some(c => c.modelId === 'visio-1-808'), 'поиск по названию');
  if (model.brand) {
    const byBrand = find(model.brand);
    assert.ok(byBrand.some(c => c.modelId === 'visio-1-808'), 'поиск по производителю');
  }
  if (model.series) {
    const bySeries = find(model.series);
    assert.ok(bySeries.some(c => c.modelId === 'visio-1-808'), 'поиск по серии');
  }
  assert.ok(find('sku').length >= candidates.length, 'прежние ключевые слова');
  assert.deepEqual(find('VISIO-1-808').map(c => c.modelId), find('visio-1-808').map(c => c.modelId),
    'регистронезависимый поиск');
  assert.deepEqual(find('QF'), find('qf'), 'регистронезависимый поиск по артикулу');
  // Совместимость: модели без производителя не находятся по подписи по умолчанию.
  const emptyBrand = candidates.filter(candidate => candidate.keywords[1] === '');
  assert.ok(emptyBrand.length > 0, 'в каталоге есть модели без производителя');
  assert.equal(emptyBrand.some(candidate => haystack(candidate).includes('без производителя')), false);
});

test('неоднозначный артикул не скрывается', () => {
  const lookup = lib.lookupBySku('zb-st-2.5-0', undefined, app.sharedLibrary());
  assert.equal(lookup.ambiguous, true);
  assert.equal(lookup.records.length, 2);
  assert.notEqual(lookup.records[0].id, lookup.records[1].id);
});

test('нет потерь моделей и независимых копий каталога', () => {
  const index = app.sharedLibrary();
  assert.equal(index.records.length, 441);
  for (const item of [...raw.models, ...raw.legacyModels]) {
    assert.ok(lib.getLibraryRecord(item.id, index), 'модель потеряна: ' + item.id);
  }
  assert.equal(new Set(index.records.map(r => r.id)).size, 441);
  assert.strictEqual(app.sharedLibrary(), index);
});

test('фактическое изменение каталога обновляет общий индекс, обычные операции — нет', () => {
  resetFigures();
  const before = app.sharedLibrary();
  const revisionBefore = editor.catalogRevision();
  for (let i = 0; i < 200; i++) {
    app.sharedCatalogReader().getModel('visio-1-808');
    assert.strictEqual(app.sharedLibrary(), before);
  }
  assert.equal(editor.catalogRevision(), revisionBefore, 'чтение не меняет ревизию каталога');

  try {
    editor.setCustomFigures([testFigure('j2-integration-fig')]);
    const after = app.sharedLibrary();
    assert.notStrictEqual(after, before);
    assert.ok(editor.catalogRevision() > revisionBefore);
    assert.equal(app.sharedCatalogReader().getModel('j2-integration-fig').id, 'j2-integration-fig');
    assert.equal(after.records.length, 442);
    assert.strictEqual(app.sharedLibrary(), after, 'новый индекс стабилен');
    assert.strictEqual(app.sharedCatalogReader(), app.sharedCatalogReader());
  } finally {
    resetFigures();
  }
  assert.equal(app.sharedLibrary().records.length, 441);
});

test('горячие обращения к индексу не вычисляют подпись каталога', t => {
  const index = app.sharedLibrary();
  const start = performance.now();
  for (let i = 0; i < 1000; i++) assert.strictEqual(app.sharedLibrary(), index);
  const elapsed = performance.now() - start;
  t.diagnostic('1000 обращений к общему индексу: ' + elapsed.toFixed(1) + ' мс');
  assert.ok(elapsed < 200, 'обращения должны быть дешёвыми: ' + elapsed.toFixed(1) + ' мс');
});

test('оборудование работает при переключении модулей и в старом редакторе', () => {
  const moduleA = app.sharedCatalogReader();
  const moduleB = app.sharedCatalogReader();
  assert.strictEqual(moduleA, moduleB);
  assert.equal(moduleA.getModel('visio-1-808').id, 'visio-1-808');
  const entry = app.resolveCatalogEntry('visio-1-808');
  assert.equal(entry.model.width, entry.record.mounting.width);
  const device = { id: 'd-1', model: 'visio-1-808', x: 1, y: 2, label: 'QF1', notes: '',
    frame: { width: 133, height: 222, rails: [] } };
  assert.equal(editor.deviceModel(device).width, 133, 'переопределение frame остаётся за редактором');
  assert.equal(lib.createInstance(device, undefined, app.sharedLibrary()).snapshot.width, 133);
  assert.equal(moduleB.getModel('visio-1-808').id, 'visio-1-808');
});

test('стандартный npm test детерминированно включает обязательные тесты', () => {
  const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.scripts.test, 'node --test "tests/**/*.test.mjs"');
  const matched = fs.globSync('tests/**/*.test.mjs', { cwd: repoRoot })
    .map(path => path.replace(/\\/g, '/'));
  for (const required of ['tests/unified-library.test.mjs', 'tests/unified-library-fixes.test.mjs',
    'tests/unified-library-integration.test.mjs', 'tests/unified-library-index-lifecycle.test.mjs']) {
    assert.ok(fs.existsSync(new URL('../' + required, import.meta.url)), required);
    assert.ok(matched.includes(required.replace(/\\/g, '/')), 'glob не включает ' + required);
  }
});
