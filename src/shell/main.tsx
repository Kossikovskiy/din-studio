// Alpha 8 · пакет C: изолированная точка запуска оболочки.
// Основной редактор (src/main.tsx) не импортирует этот модуль.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { sharedCatalogReader, sharedLibrary } from '../library';
import { setProjectModelResolver } from '../model';
import { projectEditorModel } from '../library/project-overlay';
import '../tokens.css';
import './shell.css';

// Оболочка использует тот же проектный overlay, что и основной редактор.
setProjectModelResolver((id, instanceId) => projectEditorModel(id, instanceId));

/**
 * ALPHA8-J2-A: диагностический мост к тому же индексу для модулей вне
 * React-дерева (IFC, электроточки). Не копирует каталог: index() возвращает
 * ту же глубоко замороженную ссылку, которую используют редактор и адаптер.
 * Публичная поверхность ограничена диагностикой; потребителей в коде
 * приложения нет. `recordCount`/`revision` — геттеры текущего индекса,
 * чтобы сведения не устаревали после открытия проекта (REV-J2A-004).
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
    get revision() { return sharedLibrary().revision; },
    get recordCount() { return sharedLibrary().records.length; },
    getModel: (id: string) => sharedCatalogReader().getModel(id),
    index: () => sharedLibrary(),
  } satisfies EquipmentLibraryBridge),
});

const root = document.getElementById('root');
if (!root) throw new Error('Не найден контейнер #root для оболочки DIN Studio');
createRoot(root).render(<StrictMode><App /></StrictMode>);
