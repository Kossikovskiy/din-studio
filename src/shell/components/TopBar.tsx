import { FilePlus2, FolderOpen, HardDriveDownload, PanelLeft, PanelRight, RotateCcw, Save, Search } from 'lucide-react';

interface TopBarProps {
  readonly title: string;
  readonly dirty: boolean;
  readonly leftVisible: boolean;
  readonly rightVisible: boolean;
  readonly onNew: () => void;
  readonly onOpen: () => void;
  readonly onOpenDinproj: () => void;
  readonly onSave: () => void;
  readonly onSaveCopy: () => void;
  readonly onSaveDinproj: () => void;
  readonly onSaveV2: () => void;
  readonly onSearch: () => void;
  readonly onToggleLeft: () => void;
  readonly onToggleRight: () => void;
  readonly onResetLayout: () => void;
}

export function TopBar({
  title, dirty, leftVisible, rightVisible,
  onNew, onOpen, onOpenDinproj, onSave, onSaveCopy, onSaveDinproj, onSaveV2, onSearch,
  onToggleLeft, onToggleRight, onResetLayout,
}: TopBarProps) {
  return (
    <header className="shell-topbar">
      <details className="file-menu">
        <summary>Файл</summary>
        <div className="file-menu-items" role="menu">
          <button type="button" role="menuitem" onClick={onNew}><FilePlus2 size={16} /> Новый проект</button>
          <button type="button" role="menuitem" onClick={onOpen}><FolderOpen size={16} /> Открыть проект</button>
          <button type="button" role="menuitem" onClick={onOpenDinproj}><FolderOpen size={16} /> Открыть DINPROJ</button>
          <button type="button" role="menuitem" onClick={onSaveCopy}><Save size={16} /> Сохранить копию</button>
          <button type="button" role="menuitem" onClick={onSaveDinproj}><HardDriveDownload size={16} /> Сохранить DINPROJ</button>
          <button type="button" role="menuitem" onClick={onSaveV2}><HardDriveDownload size={16} /> Сохранить копию в DINPROJ v2</button>
          <button type="button" role="menuitem" onClick={onResetLayout}><RotateCcw size={16} /> Восстановить раскладку</button>
        </div>
      </details>
      <span className="brand"><strong>DIN</strong> Studio</span>
      <span className="project-name" title={title}>{title || 'Без названия'}</span>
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
