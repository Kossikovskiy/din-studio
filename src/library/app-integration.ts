// ALPHA8-J2-A · подключение единой библиотеки к приложению Alpha 8.
// Тонкий слой поверх существующих контрактов CatalogReader и LibraryIndex:
// не копирует каталог, не создаёт второй источник данных и не знает о React.

import type { CatalogModelView, CatalogReader } from '../adapter/contract';
import * as editor from '../model';
import type { LibraryIndex, LibraryRecord } from './types';
import { getLibraryIndex, getLibraryRecord, invalidateLibraryIndex } from './unified-library';
import { projectCatalogView } from './project-overlay';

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
      // Проектный снимок приоритетен; при его отсутствии — общий каталог.
      const pinned = projectCatalogView(id);
      if (pinned) return pinned;
      const record = getLibraryRecord(id, getLibraryIndex());
      if (!record) return null;
      // Возвращается новая проекция: живая запись индекса не публикуется.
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
 *
 * Совместимость поиска (REV-J2A-005): ключевые слова повторяют прежнюю формулу
 * палитры. Пустые `brand`/`series` остаются пустыми строками, а не подписями
 * «Без производителя»/«Без серии»; это сохраняет прежние результаты поиска по
 * производителю, серии и регистру. Записи библиотеки при этом остаются
 * источником ID и названий, а состав и порядок — из `preferredCatalogModel`.
 */
export function libraryEquipmentCandidates(): readonly LibraryCandidate[] {
  const index = getLibraryIndex();
  const preferred = new Set(editor.catalog.filter(editor.preferredCatalogModel).map(m => m.id));
  return index.records.filter(record => preferred.has(record.id)).map(record => {
    const model = editor.getModel(record.id);
    return {
      modelId: record.id,
      name: record.name,
      keywords: [
        model?.code ?? record.code ?? '',
        model?.brand ?? '',
        model?.series ?? '',
        model?.category ?? '',
        model?.prefix ?? '',
        record.id, 'sku', 'артикул',
      ],
    };
  });
}

/** Инвалидация только при фактическом изменении исходного каталога вне resetCatalog. */
export function invalidateSharedLibrary(): void {
  invalidateLibraryIndex();
}
