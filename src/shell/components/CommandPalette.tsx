// Alpha 8 · пакет E: только представление палитры. Никакого поиска, регистра
// или диспетчеризации — всё приходит через props и возвращается колбэками.

import { Fragment, useEffect, useMemo, useRef, type ReactNode, type RefObject } from 'react';
import { ArrowUpRight, Search, X } from 'lucide-react';
import { normalizeQuery, type ResultGroup } from '../commands/search.ts';
import '../commands/commands.css';

interface CommandPaletteProps {
  readonly dialog: RefObject<HTMLDialogElement | null>;
  readonly query: string;
  readonly groups: readonly ResultGroup[];
  readonly activeId: string | null;
  readonly preview: ReactNode;
  readonly onQuery: (value: string) => void;
  readonly onMove: (id: string) => void;
  readonly onAccept: (id: string) => void;
  readonly onClose: () => void;
}

export function CommandPalette({
  dialog, query, groups, activeId, preview, onQuery, onMove, onAccept, onClose,
}: CommandPaletteProps) {
  const input = useRef<HTMLInputElement>(null);
  const activeOption = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    input.current?.focus();
  }, [dialog]);
  useEffect(() => {
    activeOption.current?.scrollIntoView({ block: 'nearest' });
  }, [activeId]);

  const expression = useMemo(() => {
    const tokens = normalizeQuery(query).split(' ').filter(Boolean).sort((a, b) => b.length - a.length);
    return tokens.length ? new RegExp(`(${tokens.map(token => token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi') : null;
  }, [query]);
  const highlight = (value: string | undefined) => expression && value
    ? value.split(expression).map((segment, index) => index % 2
      ? <mark key={index}>{segment}</mark>
      : <Fragment key={index}>{segment}</Fragment>)
    : value;

  const count = groups.reduce((sum, group) => sum + group.items.length, 0);
  return (
    <dialog ref={dialog} className="cmd-dialog" aria-label="Палитра команд" onCancel={(event) => {
      event.preventDefault();
      onClose();
    }} onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="cmd-surface">
        <div className="cmd-search">
          <Search size={18} strokeWidth={1.5} aria-hidden="true" />
          <input
            ref={input}
            type="search"
            aria-label="Поиск команд и объектов"
            role="combobox"
            aria-expanded="true"
            aria-controls="cmd-options"
            aria-activedescendant={activeId ? `cmd-option-${activeId}` : undefined}
            placeholder="Команда, артикул, маркировка…"
            value={query}
            onChange={(event) => onQuery(event.target.value)}
          />
          {query && <button type="button" aria-label="Очистить поиск" title="Очистить поиск" onClick={() => {
            onQuery('');
            input.current?.focus();
          }}><X size={15} strokeWidth={1.5} /></button>}
        </div>
        <div className="cmd-body" data-preview={Boolean(query && preview)}>
        <div className="cmd-results" id="cmd-options" role="listbox" aria-label="Результаты поиска">
          {count === 0 ? (
            <div className="cmd-empty" role="status">
              <Search size={21} strokeWidth={1.5} aria-hidden="true" />
              <strong>Ничего не найдено</strong>
              <span>Введите название команды, артикул или маркировку.</span>
            </div>
          ) : groups.map((group) => (
            <div className="cmd-group" key={group.category} role="group" aria-label={group.label}>
              <h4>{group.label}</h4>
              {group.items.map((command) => {
                const active = command.id === activeId;
                const disabled = !command.enabled;
                return (
                  <button
                    type="button"
                    role="option"
                    id={`cmd-option-${command.id}`}
                    ref={active ? activeOption : undefined}
                    tabIndex={-1}
                    aria-selected={active}
                    aria-disabled={disabled}
                    data-command-id={command.id}
                    key={command.id}
                    className={`cmd-row${active ? ' active' : ''}${disabled ? ' disabled' : ''}`}
                    onMouseEnter={() => { if (!disabled) onMove(command.id); }}
                    onClick={() => { if (!disabled) onAccept(command.id); }}
                  >
                    <span className="cmd-row-main">
                      <strong>{highlight(command.title)}</strong>
                      <small>{highlight(disabled ? command.reason : command.description)}</small>
                    </span>
                    {command.shortcut ? <kbd>{command.shortcut}</kbd> : active && <ArrowUpRight size={14} aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        {query && preview && <aside className="cmd-preview" aria-label="Предпросмотр результата">{preview}</aside>}
        </div>
        <footer className="cmd-footer">
          <span><kbd>↑</kbd><kbd>↓</kbd> выбор</span>
          <span><kbd>Enter</kbd> выполнить</span>
          <span><kbd>Esc</kbd> закрыть</span>
        </footer>
      </section>
    </dialog>
  );
}
