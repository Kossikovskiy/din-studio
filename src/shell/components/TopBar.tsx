import { AlertTriangle, Check, ChevronDown, Circle, FilePlus2, Folder, FolderOpen, RotateCcw, Save, Search, PanelLeft, PanelRight } from 'lucide-react';
import { useEffect, useRef } from 'react';

interface TopBarProps {
  readonly title: string;
  readonly dirty: boolean;
  readonly leftVisible: boolean;
  readonly rightVisible: boolean;
  readonly warningCount: number;
  readonly warningsVisible: boolean;
  readonly onToggleWarnings: () => void;
  readonly onNew: () => void;
  readonly onOpen: () => void;
  readonly onSave: () => void;
  readonly onSaveCopy: () => void;
  readonly onSearch: () => void;
  readonly onToggleLeft: () => void;
  readonly onToggleRight: () => void;
  readonly onResetLayout: () => void;
}

export function TopBar({
  title, dirty, leftVisible, rightVisible, warningCount, warningsVisible, onToggleWarnings,
  onNew, onOpen, onSave, onSaveCopy, onSearch,
  onToggleLeft, onToggleRight, onResetLayout,
}: TopBarProps) {
  const projectMenu = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !projectMenu.current?.contains(event.target)) {
        projectMenu.current?.removeAttribute('open');
      }
    }
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, []);

  function projectAction(action: () => void) {
    projectMenu.current?.removeAttribute('open');
    action();
  }

  return (
    <header className="shell-topbar">
      <span className="brand pp-brand" aria-label="Точно — DIN Studio">
        <span className="pp-brand-mark" aria-hidden="true">T<span>6</span></span>
        <span className="pp-brand-wordmark">Точно</span>
      </span>
      <details className="file-menu" ref={projectMenu} onKeyDown={(event) => {
        const menu = projectMenu.current;
        if (!menu) return;
        if (event.key === 'Escape' && menu.open) {
          event.preventDefault();
          event.stopPropagation();
          menu.open = false;
          menu.querySelector('summary')?.focus();
          return;
        }
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
        const items = Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
        if (!items.length) return;
        event.preventDefault();
        menu.open = true;
        const index = items.findIndex((item) => item === document.activeElement);
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
          : event.key === 'ArrowDown' ? (index + 1) % items.length
          : (Math.max(0, index) - 1 + items.length) % items.length;
        items[next].focus();
      }}>
        <summary aria-label="Файл" aria-haspopup="menu" title={title || 'Проект'}>
          <Folder size={16} /><span className="project-name">{title || 'Без названия'}</span><ChevronDown size={14} />
        </summary>
        <div className="file-menu-items" role="menu">
          <button type="button" role="menuitem" onClick={() => projectAction(onNew)}><FilePlus2 size={16} /> Новый проект</button>
          <button type="button" role="menuitem" onClick={() => projectAction(onOpen)}><FolderOpen size={16} /> Открыть проект</button>
          <button type="button" role="menuitem" onClick={() => projectAction(onSaveCopy)}><Save size={16} /> Сохранить как</button>
          <button type="button" role="menuitem" onClick={() => projectAction(onResetLayout)}><RotateCcw size={16} /> Восстановить раскладку</button>
        </div>
      </details>
      <button type="button" id="shell-search" onClick={onSearch} aria-label="Поиск и команды">
        <Search size={16} /><span>Поиск по проекту и каталогу</span><kbd>Ctrl K</kbd>
      </button>
      <div className="topbar-actions">
        <span className={`dirty-indicator${dirty ? ' dirty' : ''}`} aria-live="polite" title={dirty ? 'Есть несохранённые изменения' : 'Сохранено'}>
          {dirty ? <Circle size={7} fill="currentColor" /> : <Check size={14} />}
          <span>{dirty ? 'Изменён' : 'Сохранено'}</span>
        </span>
        <button type="button" className="save-project" aria-label="Сохранить" title="Сохранить (Ctrl+S)" onClick={onSave}><Save size={16} /></button>
        <button type="button" className={warningCount ? 'has-warnings' : undefined} aria-label={warningsVisible ? 'Скрыть проблемы' : 'Показать проблемы'} aria-expanded={warningsVisible} title="Замечания" onClick={onToggleWarnings}>
          <AlertTriangle size={16} /><span className="warning-count">{warningCount}</span>
        </button>
        <div className="topbar-docks">
          <button type="button" id="shell-toggle-left" aria-label="Структура" title="Панель проекта" aria-pressed={leftVisible} onClick={onToggleLeft}><PanelLeft size={16} /></button>
          <button type="button" id="shell-toggle-right" aria-label="Свойства" title="Панель свойств" aria-pressed={rightVisible} onClick={onToggleRight}><PanelRight size={16} /></button>
        </div>
      </div>
    </header>
  );
}
