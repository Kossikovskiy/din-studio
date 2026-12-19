// Исследование совместимости с контейнером DINPROJ (ветка deepseek/dinproj-format).
// Реальный контейнер — ZIP (manifest.json + project.json + каталоги-заглушки).
// Здесь мы НЕ трогаем тот код и не сериализуем ZIP, а показываем, как
// электротехнический JSON ложится в предусмотренный каталог `electrical/` и
// описываем это в manifest. Функции работают с «распакованным» представлением
// (карта путь→объект), чтобы легко тестировать без JSZip.

import { importElectricalData, ELECTRICAL_FORMAT, ELECTRICAL_VERSION } from './electrical.mjs';

export const DINPROJ_FORMAT = 'din-studio-dinproj';
export const DINPROJ_VERSION = 1;
export const DINPROJ_ELECTRICAL_PATH = 'electrical/electrical.json';
export const DINPROJ_MANIFEST_PATH = 'manifest.json';

// Упаковать электротехнические данные как содержимое контейнера DINPROJ.
// project.json здесь не создаётся (это ответственность редактора Щитовой);
// возвращается карта записей и manifest с секцией electrical.
export function packElectricalAsDinprojEntries(electricalData) {
  // валидируем через штатный импорт (заодно нормируем формат)
  importElectricalData(electricalData);
  const manifest = {
    format: DINPROJ_FORMAT,
    version: DINPROJ_VERSION,
    projectVersion: null,
    createdAt: electricalData.meta?.createdAt || null,
    generator: 'din-ifc-viewer-poc/dinproj-compat',
    electrical: {
      file: DINPROJ_ELECTRICAL_PATH,
      format: ELECTRICAL_FORMAT,
      version: ELECTRICAL_VERSION,
      units: 'mm',
    },
  };
  return {
    [DINPROJ_MANIFEST_PATH]: manifest,
    [DINPROJ_ELECTRICAL_PATH]: electricalData,
  };
}

// Извлечь электротехнические данные из «распакованного» контейнера.
export function readElectricalFromDinprojEntries(entries) {
  if (!entries || !entries[DINPROJ_MANIFEST_PATH]) throw new Error('Нет manifest.json');
  const manifest = entries[DINPROJ_MANIFEST_PATH];
  if (manifest.format !== DINPROJ_FORMAT) throw new Error('Не DINPROJ-контейнер');
  const file = manifest.electrical?.file || DINPROJ_ELECTRICAL_PATH;
  const data = entries[file];
  if (!data) throw new Error('Нет ' + file);
  return importElectricalData(data);
}
