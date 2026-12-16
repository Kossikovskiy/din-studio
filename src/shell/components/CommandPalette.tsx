// Alpha 8 · пакет E: только представление палитры. Никакого поиска, регистра
// или диспетчеризации — всё приходит через props и возвращается колбэками.

import { useEffect, useRef } from 'react';
import type { ResultGroup } from '../commands/search.ts';
import '../commands/commands.css';

interface CommandPaletteProps {
  readonly query: string;
  readonly groups: readonly ResultGroup[];
  readonly activeId: string | null;
  readonly onQuery: (value: string) => void;
  readonly onMove: (id: string) => void;
  readonly onAccept: (id: string) => void;
  readonly onClose: () => void;
}

export function CommandPalette({
  query, groups, activeId, onQuery, onMove, onAccept, onClose,
}: CommandPaletteProps) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); }, []);

  const count = groups.reduce((sum, group) => sum + group.items.length, 0);
  return (
    <div className="cmd-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="cmd-dialog" role="dialog" aria-modal="true" aria-label="Палитра команд">
        <div className="cmd-search">
          <span aria-hidden="true">⌕</span>
          <input
            ref={input}
            type="search"
            aria-label="Поиск команд и объектов"
            placeholder="Команда, артикул, маркировка…"
            value={query}
            onChange={(event) => onQuery(event.target.value)}
          />
          <kbd>Esc</kbd>
        </div>
        <div className="cmd-results" role="listbox" aria-label="Результаты поиска">
          {count === 0 ? (
            <p className="cmd-empty">
              Ничего не найдено. Попробуйте название команды, артикул оборудования или маркировку объекта.
            </p>
          ) : groups.map((group) => (
            <div className="cmd-group" key={group.category}>
              <h4>{group.label}</h4>
              {group.items.map((command) => {
                const active = command.id === activeId;
                const disabled = !command.enabled;
                return (
                  <button
                    type="button"
                    role="option"
                    aria-selected={active}
                    aria-disabled={disabled}
                    data-command-id={command.id}
                    key={command.id}
                    className={`cmd-row${active ? ' active' : ''}${disabled ? ' disabled' : ''}`}
                    onMouseEnter={() => { if (!disabled) onMove(command.id); }}
                    onClick={() => { if (!disabled) onAccept(command.id); }}
                  >
                    <span className="cmd-row-main">
                      <strong>{command.title}</strong>
                      <small>{disabled ? command.reason : command.description}</small>
                    </span>
                    {command.shortcut && <kbd>{command.shortcut}</kbd>}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <footer className="cmd-footer">
          <span><kbd>↑</kbd><kbd>↓</kbd> выбор</span>
          <span><kbd>Enter</kbd> выполнить</span>
          <span><kbd>Esc</kbd> закрыть</span>
        </footer>
      </section>
    </div>
  );
}
