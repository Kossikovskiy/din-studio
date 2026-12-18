// Alpha 8 · пакет E: типы единого реестра команд.
// Описание команды не зависит от React, DOM и предметной модели —
// это проекция для палитры, а не второй источник данных документа.

export type CommandCategory =
  | 'file' | 'tools' | 'objects' | 'navigate'
  | 'panels' | 'equipment' | 'document';

export const CATEGORY_LABELS: Readonly<Record<CommandCategory, string>> = {
  file: 'Файловые операции',
  tools: 'Инструменты редактора',
  objects: 'Действия над объектами',
  navigate: 'Навигация',
  panels: 'Управление панелями',
  equipment: 'Оборудование',
  document: 'Объекты активного документа',
};

export const CATEGORY_ORDER: readonly CommandCategory[] = [
  'file', 'tools', 'objects', 'navigate', 'panels', 'equipment', 'document',
];

/** Типизированный результат обработчика команды. */
export type CommandOutcome<T = undefined> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly reason: string };

/**
 * Одна запись реестра. `run` — ссылка на существующий обработчик редактора
 * или оболочки; реестр не дублирует предметную логику.
 */
export interface CommandDefinition<T = undefined> {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly category: CommandCategory;
  /** Русские и английские имена, артикул, маркировка, синонимы. */
  readonly keywords: readonly string[];
  readonly shortcut?: string;
  readonly enabled: boolean;
  readonly reason?: string;
  readonly preview?: { readonly kind: 'device' | 'wire' | 'mount' | 'equipment'; readonly id: string };
  readonly run: () => CommandOutcome<T>;
}

export interface ObjectCandidate {
  readonly kind: 'device' | 'wire' | 'mount';
  readonly id: string;
  readonly label: string;
  readonly keywords: readonly string[];
}

export interface EquipmentCandidate {
  readonly modelId: string;
  readonly name: string;
  readonly keywords: readonly string[];
}
