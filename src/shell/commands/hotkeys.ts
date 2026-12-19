// Alpha 8 · пакет E: чистые правила приоритета клавиш.
// Порядок: модальная палитра → поле ввода → активный документ → глобальные
// команды. Инструменты Alpha 7 (V/W/H, Ctrl+G/C/X/V/D/A) остаются у документа
// и сюда не попадают.

export interface KeyLike {
  readonly key: string;
  readonly code: string;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
}

export type HotkeyEvent = KeyLike & { readonly target: unknown };

export type KeyRoute =
  | 'up' | 'down' | 'accept' | 'close'
  | 'escape' | 'editable' | 'shortcut' | 'none';

/** Команды, имеющие глобальное сочетание. Один идентификатор на сочетание. */
export const SHORTCUT_COMMANDS: Readonly<Record<string, string>> = {
  'Ctrl+K': 'command.palette',
  'Ctrl+O': 'file.open',
  'Ctrl+S': 'file.save',
  'Ctrl+Shift+S': 'file.saveCopy',
  'Ctrl+Z': 'history.undo',
  'Ctrl+Shift+Z': 'history.redo',
  'Ctrl+Y': 'history.redo',
  Delete: 'object.delete',
};

export function isEditableTarget(target: unknown): boolean {
  if (!target || typeof target !== 'object') return false;
  const element = target as {
    readonly isContentEditable?: boolean;
    closest?: (selector: string) => unknown;
  };
  if (element.isContentEditable) return true;
  return typeof element.closest === 'function'
    ? Boolean(element.closest('input,textarea,select,[contenteditable="true"]'))
    : false;
}

export function shortcutOf(event: KeyLike): string | null {
  const modifier = event.ctrlKey || event.metaKey;
  if (modifier && !event.altKey) {
    if (event.code === 'KeyK') return 'Ctrl+K';
    if (event.code === 'KeyO') return 'Ctrl+O';
    if (event.code === 'KeyS') return event.shiftKey ? 'Ctrl+Shift+S' : 'Ctrl+S';
    if (event.code === 'KeyZ') return event.shiftKey ? 'Ctrl+Shift+Z' : 'Ctrl+Z';
    if (event.code === 'KeyY') return 'Ctrl+Y';
    return null;
  }
  if (!modifier && !event.altKey && event.key === 'Delete') return 'Delete';
  return null;
}

export function commandIdForShortcut(shortcut: string): string | null {
  return SHORTCUT_COMMANDS[shortcut] ?? null;
}

export function routeKey(event: HotkeyEvent, paletteOpen: boolean, modalOpen = false): KeyRoute {
  if (paletteOpen) {
    if (event.key === 'ArrowUp') return 'up';
    if (event.key === 'ArrowDown') return 'down';
    if (event.key === 'Enter') return 'accept';
    if (event.key === 'Escape') return 'close';
    return 'none';
  }
  // Модальный диалог редактора имеет приоритет: только Escape доходит до него,
  // фоновые команды (Delete, Ctrl+Z/Y/O/S) при открытом диалоге не маршрутизируются.
  if (modalOpen) return event.key === 'Escape' ? 'escape' : 'none';
  if (isEditableTarget(event.target)) return 'editable';
  if (event.key === 'Escape') return 'escape';
  return shortcutOf(event) ? 'shortcut' : 'none';
}
