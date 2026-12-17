// Alpha 8 · пакет C: изолированная точка запуска оболочки.
// Основной редактор (src/main.tsx) не импортирует этот модуль.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { sharedCatalogReader, sharedLibrary } from '../library';
import './shell.css';

/**
 * ALPHA8-J2-A: читаемый мост к тому же индексу для модулей вне React-дерева
 * (IFC, электроточки). Не копирует каталог: index() возвращает ту же ссылку,
 * которую используют редактор и адаптер оболочки.
 */
export interface EquipmentLibraryBridge {
  readonly format: string;
  readonly revision: string;
  readonly recordCount: number;
  readonly getModel: (id: string) => ReturnType<ReturnType<typeof sharedCatalogReader>['getModel']>;
  readonly index: () => ReturnType<typeof sharedLibrary>;
}

declare global {
  interface Window { __dinEquipmentLibrary?: Readonly<EquipmentLibraryBridge> }
}

const library = sharedLibrary();
Object.defineProperty(window, '__dinEquipmentLibrary', {
  value: Object.freeze({
    format: library.format,
    revision: library.revision,
    recordCount: library.records.length,
    getModel: (id: string) => sharedCatalogReader().getModel(id),
    index: () => sharedLibrary(),
  } satisfies EquipmentLibraryBridge),
});

const root = document.getElementById('root');
if (!root) throw new Error('Не найден контейнер #root для оболочки DIN Studio');
createRoot(root).render(<StrictMode><App /></StrictMode>);
