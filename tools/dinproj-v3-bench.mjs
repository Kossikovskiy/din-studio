// ALPHA8-J2-B · замеры производительности DINPROJ v3.
//
// Сценарий: несколько щитов, повторяющиеся модели каталога и уникальные
// пользовательские фигуры. Измеряются сборка реестра, сохранение (упаковка),
// открытие (распаковка + разбор), разрешение и переключение щитов, а также
// горячие пути библиотеки: getLibraryIndex, getModel и полное перестроение.
//
// Запуск: node tools/dinproj-v3-bench.mjs

import { performance } from 'node:perf_hooks';
import fs from 'node:fs';
import { loadAppV3 } from '../tests/load-app-v3.mjs';

const { editor, library, equip, projectDoc, container } = await loadAppV3();
const index = library.getLibraryIndex();
// Базовое перестроение индекса каталога — до регистрации пользовательских фигур.
const baselineRebuild = (() => {
  const start = performance.now();
  library.invalidateLibraryIndex();
  library.getLibraryIndex();
  return performance.now() - start;
})();
const catalogModels = index.records.filter(record => record.contentRevision).slice(0, 5);
if (catalogModels.length < 5) throw new Error('Недостаточно моделей каталога для замера.');

const svg = i => '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect x="' + (i % 5) +
  '" y="1" width="8" height="8"/></svg>';
const customCount = 100;
editor.registerEmbeddedFigures(editor.exportFigureLibrary(Array.from({ length: customCount }, (_, i) => ({
  id: 'bench-fig-' + i, name: 'Фигура ' + i, brand: 'Замер', series: '',
  category: 'Прочее', code: 'BENCH-' + i, prefix: 'B', width: 18, height: 60,
  svg: svg(i), source: 'замер J2-B', license: 'внутренняя',
  contacts: [], snapPoints: [], snapLines: [], variants: [],
}))));
library.invalidateLibraryIndex();
const benchIndex = library.getLibraryIndex();
const customModels = benchIndex.records.filter(record => record.id.startsWith('bench-fig-'));

const time = fn => {
  const start = performance.now();
  const value = fn();
  return { value, ms: performance.now() - start };
};

function boards(count) {
  const list = [
    { documentId: 'board-a', devices: [] },
    { documentId: 'board-b', devices: [] },
    { documentId: 'board-c', devices: [] },
  ];
  for (let i = 0; i < count; i += 1) {
    // Повторяющиеся модели каталога и каждая десятая — уникальная фигура.
    const model = i % 10 === 9
      ? customModels[Math.floor(i / 10) % customModels.length]
      : catalogModels[i % catalogModels.length];
    const board = list[i % list.length];
    board.devices.push({
      id: 'bench-' + i, model: model.id, x: 10 + (i % 20) * 20, y: 10 + Math.floor(i / 20) * 20,
      layerId: 'base', label: 'E' + i, notes: '',
    });
  }
  return list;
}

const results = [];
for (const count of [100, 500, 1000]) {
  const list = boards(count);
  const built = time(() => equip.buildProjectEquipment({ boards: list, index: benchIndex }));
  const equipment = built.value;
  const projectFile = projectDoc.createProjectFile({
    projectId: 'bench-' + count,
    name: 'Замер ' + count,
    modules: projectDoc.projectModules(list.map((board, i) => ({
      documentId: board.documentId, kind: 'board', name: 'Щит ' + (i + 1), buildingId: null,
    }))),
    library: { format: 'din-studio-library', version: 3, revision: benchIndex.revision },
    equipment,
  });
  const documents = list.map(board => ({
    documentId: board.documentId, kind: 'board',
    content: {
      schema: 'dinproj.board', schemaVersion: 1, documentId: board.documentId,
      projectId: projectFile.projectId,
      project: { ...editor.blankProject('Щит ' + board.documentId, 'free'), devices: board.devices },
      extensions: {},
    },
  }));
  const saved = await (async () => {
    const start = performance.now();
    const value = await container.packProjectV3({
      project: projectFile, documents, projectRevision: 1,
      createdAt: '2026-01-01T00:00:00.000Z', generator: 'din-studio/alpha-8-bench',
    });
    return { value, ms: performance.now() - start };
  })();
  const opened = await (async () => {
    const start = performance.now();
    const value = await container.unpackProjectV3(saved.value.bytes);
    return { value, ms: performance.now() - start };
  })();
  const resolved = time(() => equip.resolveProjectEquipment(opened.value.project.equipment, benchIndex));
  // Переключение щитов: доступ к модельному индексу и повторное разрешение.
  const switched = time(() => {
    for (const document of opened.value.documents) {
      const bound = opened.value.project.equipment.instances.filter(binding => binding.documentId === document.documentId);
      for (const binding of bound) library.getLibraryRecord(binding.modelId, benchIndex);
    }
    equip.resolveProjectEquipment(opened.value.project.equipment, benchIndex);
  });
  results.push({
    instances: count,
    boards: list.length,
    models: equipment.models.length,
    customs: customModels.length,
    graphics: equipment.graphics.length,
    bindings: equipment.instances.length,
    containerBytes: saved.value.bytes.length,
    buildMs: +built.ms.toFixed(2),
    saveMs: +saved.ms.toFixed(2),
    openMs: +opened.ms.toFixed(2),
    resolveMs: +resolved.ms.toFixed(2),
    switchMs: +switched.ms.toFixed(2),
    states: [...new Set(resolved.value.map(item => item.state))].sort(),
  });
}

// Горячие пути библиотеки: 1000 обращений к индексу и к модели.
const hotIndex = time(() => { for (let i = 0; i < 1000; i += 1) library.getLibraryIndex(); });
const hotModel = time(() => {
  for (let i = 0; i < 1000; i += 1) editor.getModel(catalogModels[i % catalogModels.length].id);
});
const rebuild = time(() => { library.invalidateLibraryIndex(); return library.getLibraryIndex(); });

const summary = {
  generatedAt: new Date().toISOString(),
  node: process.version,
  scenarios: results,
  hot: {
    getLibraryIndex1000Ms: +hotIndex.ms.toFixed(3),
    getModel1000Ms: +hotModel.ms.toFixed(3),
    rebuildLibraryIndexMs: +rebuild.ms.toFixed(2),
    catalogRebuildMs: +baselineRebuild.toFixed(2),
    records: benchIndex.records.length,
    revision: benchIndex.revision,
  },
};
const out = new URL('../docs/fixtures/dinproj-v3/performance.json', import.meta.url);
fs.writeFileSync(out, JSON.stringify(summary, null, 2) + '\n');
console.log(JSON.stringify(summary, null, 2));
