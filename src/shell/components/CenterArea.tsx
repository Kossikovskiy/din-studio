import { Focus, Maximize, Minimize, Minus, Plus } from 'lucide-react';

interface CenterAreaProps {
  readonly title: string;
  readonly fullscreen: boolean;
  readonly zoom: number;
  readonly onSlot: (node: HTMLDivElement | null) => void;
  readonly onToolbarSlot: (node: HTMLDivElement | null) => void;
  readonly onZoom: (delta: number) => void;
  readonly onZoomReset: () => void;
  readonly onFit: () => void;
  readonly onToggleFullscreen: () => void;
}

export function CenterArea({
  title, fullscreen, zoom, onSlot, onToolbarSlot, onZoom, onZoomReset, onFit, onToggleFullscreen,
}: CenterAreaProps) {
  return (
    <section className="shell-center" aria-label="Рабочая область">
      <div className="shell-toolbar" role="toolbar" aria-label="Инструменты рабочего пространства">
        <div className="workspace-title" title={title}>Щитовая</div>
        <div className="panel-toolbar-slot" ref={onToolbarSlot} />
        <div className="workspace-zoom" role="group" aria-label="Масштаб">
          <button type="button" aria-label="Уменьшить масштаб" title="Уменьшить масштаб" onClick={() => onZoom(-10)}><Minus size={16} /></button>
          <button type="button" className="zoom-value" aria-label="Сбросить масштаб до 100%" title="Сбросить до 100%" onClick={onZoomReset}>{Math.round(zoom * 100)}%</button>
          <button type="button" aria-label="Увеличить масштаб" title="Увеличить масштаб" onClick={() => onZoom(10)}><Plus size={16} /></button>
          <button type="button" aria-label="Вписать щит" title="Вписать щит" onClick={onFit}><Focus size={16} /></button>
        </div>
        <button type="button" className="workspace-focus" aria-label={fullscreen ? 'Выйти из режима фокуса' : 'Полноэкранное пространство'} aria-pressed={fullscreen} title={fullscreen ? 'Выйти из режима фокуса (Esc)' : 'Режим фокуса'} onClick={onToggleFullscreen}>
          {fullscreen ? <Minimize size={16} /> : <Maximize size={16} />}
          <span>{fullscreen ? 'Выйти из фокуса' : 'Фокус'}</span>
        </button>
      </div>
      <div className="workspace-container" aria-label="Полотно щита">
        <div className="panel-board-slot" ref={onSlot} />
      </div>
    </section>
  );
}
