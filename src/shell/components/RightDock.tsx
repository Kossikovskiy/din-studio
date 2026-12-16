import { X } from 'lucide-react';
import { DOCK_LIMITS } from '../profile.ts';
import { ResizeHandle } from './ResizeHandle.tsx';

interface RightDockProps {
  readonly width: number;
  readonly hidden?: boolean;
  readonly title: string;
  readonly selection: string;
  readonly inspectorSlot: (node: HTMLDivElement | null) => void;
  readonly onResize: (width: number) => void;
  readonly onHide: () => void;
}

export function RightDock({ width, hidden, title, selection, inspectorSlot, onResize, onHide }: RightDockProps) {
  return (
    <aside className="shell-right" style={{ width, flexBasis: width }} aria-label="Инспектор" hidden={hidden}>
      <ResizeHandle orientation="vertical" label="Ширина правого дока" value={width} min={DOCK_LIMITS.right.min} max={DOCK_LIMITS.right.max} onResize={onResize} />
      <div className="dock-tabs">
        <strong className="dock-title">Свойства</strong>
        <button type="button" className="dock-close" aria-label="Скрыть инспектор" onClick={onHide}><X size={16} /></button>
      </div>
      <div className="dock-inspector-meta">
        <span>{title || 'Без названия'}</span>
        <span>{selection || 'Выбор отсутствует'}</span>
      </div>
      <div className="dock-content dock-inspector">
        <div className="panel-inspector-slot" ref={inspectorSlot} />
      </div>
    </aside>
  );
}
