// Alpha 8 · пакет C: изолированные демонстрационные данные оболочки.
// Ни один проект/документ здесь не является предметной моделью Щитовой
// и не читает пользовательские файлы.

export type WorkspaceId =
  | 'panel' | 'project' | 'catalog' | 'points' | 'routing'
  | 'schematics' | 'documentation' | 'ifc';

export interface WorkspaceInfo {
  readonly id: WorkspaceId;
  readonly title: string;
  readonly label: string;
  readonly icon: string;
  readonly available: boolean;
  readonly reason?: string;
}

export const WORKSPACES: readonly WorkspaceInfo[] = [
  { id: 'panel', title: 'Щитовая', label: 'Щитовая', icon: 'panel', available: true },
  { id: 'project', title: 'Проект', label: 'Проект', icon: 'project', available: true },
  { id: 'catalog', title: 'Библиотека', label: 'Каталог', icon: 'catalog', available: true },
  { id: 'points', title: 'Электроточки', label: 'Точки', icon: 'points', available: false, reason: 'Планируемый модуль точек (после Project Core)' },
  { id: 'routing', title: 'Трассировка', label: 'Трассы', icon: 'routing', available: false, reason: 'Пространственная трассировка не реализована' },
  { id: 'schematics', title: 'Электросхемы', label: 'Схемы', icon: 'schematics', available: false, reason: 'Схемы и расключение не реализованы' },
  { id: 'documentation', title: 'Документация', label: 'Документы', icon: 'documentation', available: false, reason: 'Выходная документация не реализована' },
  { id: 'ifc', title: '3D-модель', label: 'IFC', icon: 'ifc', available: false, reason: 'IFC-интеграция не входит в пакет C' },
];

export interface DemoProject {
  readonly id: string;
  readonly name: string;
}

export const DEMO_PROJECTS: readonly DemoProject[] = [
  { id: 'demo-house', name: 'Дом · учебный' },
  { id: 'demo-workshop', name: 'Мастерская · демо' },
];

export interface DemoDocument {
  readonly id: string;
  readonly workspaceId: WorkspaceId;
  readonly projectId: string;
  readonly name: string;
  readonly kind: string;
  readonly deviceCount: number;
}

export function initialDocuments(): DemoDocument[] {
  return [
    { id: 'demo-r1', workspaceId: 'panel', projectId: 'demo-house', name: 'ЩР-1', kind: 'Монтажная панель', deviceCount: 24 },
    { id: 'demo-r2', workspaceId: 'panel', projectId: 'demo-house', name: 'ЩР-2', kind: 'Монтажная панель', deviceCount: 16 },
    { id: 'demo-m1', workspaceId: 'panel', projectId: 'demo-workshop', name: 'ЩМ-1', kind: 'Монтажная панель', deviceCount: 8 },
    { id: 'demo-project', workspaceId: 'project', projectId: 'demo-house', name: 'Структура здания', kind: 'Обзор проекта', deviceCount: 0 },
    { id: 'demo-catalog', workspaceId: 'catalog', projectId: 'demo-house', name: 'Каталог образцов', kind: 'Справочник', deviceCount: 0 },
  ];
}

export const DEMO_STORAGE_KEY = 'din-shell.demo.v1';

export function parseDemoDocuments(raw: string | null): DemoDocument[] | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    const docs = parsed.filter((item): item is DemoDocument =>
      !!item && typeof item === 'object'
      && typeof (item as DemoDocument).id === 'string'
      && typeof (item as DemoDocument).name === 'string'
      && typeof (item as DemoDocument).workspaceId === 'string');
    return docs.length ? docs : null;
  } catch {
    return null;
  }
}

export function serializeDemoDocuments(docs: readonly DemoDocument[]): string {
  return JSON.stringify(docs);
}

export interface DemoDevice {
  readonly id: string;
  readonly ref: string;
  readonly type: string;
  readonly rail: number;
  readonly position: number;
  readonly layer: string;
}

const DEVICE_TYPES = ['Выключатель ввода', 'Автомат C16', 'Автомат B10', 'Автомат C10'];
const REFS = ['QS1', 'QF2', 'QF3', 'QF4', 'QF5', 'QF6', 'QF7', 'QF8'];

export function demoDevices(doc: DemoDocument): DemoDevice[] {
  const count = Math.max(8, Math.min(24, doc.deviceCount));
  return Array.from({ length: count }, (_, i) => ({
    id: `${doc.id}-device-${i + 1}`,
    ref: i < 8 ? REFS[i] : `QF${i + 1}`,
    type: i % 8 === 0 ? DEVICE_TYPES[0] : DEVICE_TYPES[1 + (i % 3)],
    rail: Math.floor(i / 8) + 1,
    position: (i % 8) + 1,
    layer: 'Оборудование',
  }));
}

export interface CatalogSample {
  readonly id: string;
  readonly name: string;
  readonly size: string;
}

export const CATALOG_SAMPLES: readonly CatalogSample[] = [
  { id: 'sample-1', name: 'Выключатель ввода', size: '72 × 52 мм' },
  { id: 'sample-2', name: 'Автомат C16', size: '18 × 52 мм' },
  { id: 'sample-3', name: 'Автомат B10', size: '18 × 52 мм' },
  { id: 'sample-4', name: 'Автомат C10', size: '18 × 52 мм' },
];

export interface DemoProblem {
  readonly id: string;
  readonly severity: 'warning' | 'error';
  readonly text: string;
}

export const DEMO_PROBLEMS: readonly DemoProblem[] = [
  { id: 'p1', severity: 'warning', text: 'Демо: не указан типоразмер вводного аппарата' },
  { id: 'p2', severity: 'error', text: 'Демо: проверить резервное место на рейке 2' },
];
