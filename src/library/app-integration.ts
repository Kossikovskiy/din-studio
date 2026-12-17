// ALPHA8-J2-A · подключение единой библиотеки к приложению Alpha 8.
// Тонкий слой поверх существующих контрактов CatalogReader и LibraryIndex:
// не копирует каталог, не создаёт второй источник данных и не знает о React.

import type { CatalogModelView, CatalogReader } from '../adapter/contract';
import * as editor from '../model';
import type { LibraryIndex, LibraryRecord } from './types';
import { getLibraryIndex, getLibraryRecord, invalidateLibraryIndex } from './unified-library';

/** Проекция записи для палитры команд: структурно совпадает с EquipmentCandidate. */
export interface LibraryCandidate {
  readonly modelId: string;
  readonly name: string;
  readonly keywords: readonly string[];
}

/**
 * Единственный индекс приложения. Все здания, щиты и модули получают одну и ту
 * же ссылку; нового экземпляра каталога не создаётся.
 */
export function sharedLibrary(): LibraryIndex {
  return getLibraryIndex();
}

/**
 * Единственный CatalogReader оболочки. Реализует предусмотренный контракт
 * AdapterHost.catalog и хранит только ссылку на общий индекс.
 */
let reader: CatalogReader | undefined;
export function sharedCatalogReader(): CatalogReader {
  if (reader) return reader;
  reader = {
    getModel(id: string): CatalogModelView | null {
      const record = getLibraryRecord(id, getLibraryIndex());
      if (!record) return null;
      return {
        id: record.id,
        name: record.name,
        width: record.mounting.width,
        height: record.mounting.height,
        prefix: record.mounting.prefix,
      };
    },
  };
  return reader;
}

/**
 * Операция редактора (добавление устройства): стабильный ID из библиотеки
 * разрешается в запись и в существующую модель редактора. Модель остаётся
 * единственной; библиотека не подменяет геометрию и поведение Щитовой.
 */
export function resolveCatalogEntry(modelId: string): { readonly record: LibraryRecord; readonly model: editor.Model } | null {
  const record = getLibraryRecord(modelId, getLibraryIndex());
  if (!record) return null;
  const model = editor.getModel(record.id);
  return model ? { record, model } : null;
}

/**
 * Кандидаты палитры команд строятся из записей библиотеки, но фильтр панели
 * оборудования (`preferredCatalogModel`) применяется к тому же каталогу
 * редактора — состав и порядок фильтрации не меняются.
 */
export function libraryEquipmentCandidates(): readonly LibraryCandidate[] {
  const index = getLibraryIndex();
  const preferred = new Set(editor.catalog.filter(editor.preferredCatalogModel).map(m => m.id));
  return index.records.filter(record => preferred.has(record.id)).map(record => ({
    modelId: record.id,
    name: record.name,
    keywords: [record.code, record.manufacturer.name, record.series.name,
      record.category.name, record.mounting.prefix, record.id, 'sku', 'артикул'],
  }));
}

/** Инвалидация только при фактическом изменении исходного каталога вне resetCatalog. */
export function invalidateSharedLibrary(): void {
  invalidateLibraryIndex();
}
