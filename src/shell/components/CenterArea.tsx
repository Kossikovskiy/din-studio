import { Lock, Maximize, Minimize, Minus, Plus } from 'lucide-react';
import type { WorkspaceInfo } from '../demo.ts';

interface CenterAreaProps {
  readonly workspace: WorkspaceInfo;
  readonly title: string;
  readonly fullscreen: boolean;
  readonly zoom: number;
  readonly onSlot: (node: HTMLDivElement | null) => void;
  readonly onToolbarSlot: (node: HTMLDivElement | null) => void;
  readonly onZoom: (delta: number) => void;
  readonly onZoomReset: () => void;
  readonly onToggleFullscreen: () => void;
}

export function CenterArea({
  workspace, title, fullscreen, zoom, onSlot, onToolbarSlot, onZoom, onZoomReset, onToggleFullscreen,
}: CenterAreaProps) {
  return (
    <section className="shell-center" aria-label="Рабочая область">
      <div className="shell-tabs" role="tablist" aria-label="Открытые документы">
        <div className="document-tab active">
          <button type="button" role="tab" aria-selected="true" title={title}>{title || 'Монтажная панель'}</button>
        </div>
      </div>
      <div className="shell-toolbar" role="toolbar" aria-label="Инструменты рабочего пространства">
        <div className="panel-toolbar-slot" ref={onToolbarSlot} />
        <span className="grow" />
        <button type="button" aria-label="Уменьшить масштаб" onClick={() => onZoom(-10)}><Minus size={16} /></button>
        <button type="button" className="zoom-value" aria-label="Сбросить масштаб до 100%" onClick={onZoomReset}>{Math.round(zoom * 100)}%</button>
        <button type="button" aria-label="Увеличить масштаб" onClick={() => onZoom(10)}><Plus size={16} /></button>
        <button type="button" aria-pressed={fullscreen} onClick={onToggleFullscreen}>
          {fullscreen ? <Minimize size={16} /> : <Maximize size={16} />}
          {fullscreen ? 'Выйти из полноэкранного' : 'Полноэкранное пространство'}
        </button>
      </div>
      <div className="workspace-container" role="main" aria-label={`Содержимое: ${workspace.title}`}>
        <div className="panel-board-slot" ref={onSlot} hidden={!workspace.available} />
        {!workspace.available && (
          <div className="state-panel" role="status">
            <Lock size={28} strokeWidth={1.5} aria-hidden="true" />
            <h2>{workspace.title} недоступен</h2>
            <p>{workspace.reason ?? 'Модуль будет подключён в последующих пакетах.'}</p>
            <p className="empty-note">Редактор Щитовая и файл проекта остаются доступными.</p>
          </div>
        )}
      </div>
    </section>
  );
}
