import { FilePlus2, PanelLeft, PanelRight, RotateCcw, Save, Search } from 'lucide-react';
import type { DemoProject } from '../demo.ts';

interface TopBarProps {
  readonly projects: readonly DemoProject[];
  readonly projectId: string;
  readonly dirty: boolean;
  readonly leftVisible: boolean;
  readonly rightVisible: boolean;
  readonly onProjectChange: (id: string) => void;
  readonly onSave: () => void;
  readonly onSearch: () => void;
  readonly onNewDocument: () => void;
  readonly onToggleLeft: () => void;
  readonly onToggleRight: () => void;
  readonly onResetLayout: () => void;
}

export function TopBar({
  projects, projectId, dirty, leftVisible, rightVisible,
  onProjectChange, onSave, onSearch, onNewDocument, onToggleLeft, onToggleRight, onResetLayout,
}: TopBarProps) {
  return (
    <header className="shell-topbar">
      <details className="file-menu">
        <summary>Файл</summary>
        <div className="file-menu-items" role="menu">
          <button type="button" role="menuitem" onClick={onNewDocument}><FilePlus2 size={16} /> Новый учебный документ</button>
          <button type="button" role="menuitem" onClick={onSave}><Save size={16} /> Сохранить</button>
          <button type="button" role="menuitem" onClick={onResetLayout}><RotateCcw size={16} /> Восстановить раскладку</button>
        </div>
      </details>
      <span className="brand"><strong>DIN</strong> Studio</span>
      <select aria-label="Проект" value={projectId} onChange={(e) => onProjectChange(e.target.value)}>
        {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      <span className={`dirty-indicator${dirty ? ' dirty' : ''}`} aria-live="polite">
        {dirty ? 'Есть несохранённые изменения' : 'Сохранено'}
      </span>
      <button type="button" className="primary" onClick={onSave}><Save size={16} /> Сохранить</button>
      <span className="grow" />
      <button type="button" id="shell-search" onClick={onSearch} title="Точка подключения реестра команд (пакет E)">
        <Search size={16} /> Поиск и команды <kbd>Ctrl+K</kbd>
      </button>
      <button type="button" aria-label="Структура" aria-pressed={leftVisible} onClick={onToggleLeft}><PanelLeft size={16} /></button>
      <button type="button" aria-label="Свойства" aria-pressed={rightVisible} onClick={onToggleRight}><PanelRight size={16} /></button>
    </header>
  );
}
