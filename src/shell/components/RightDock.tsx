import { ChevronLeft, ChevronRight, List } from 'lucide-react';
import type { CSSProperties } from 'react';
import { DOCK_LIMITS } from '../profile.ts';
import { ResizeHandle } from './ResizeHandle.tsx';

interface RightDockProps {
  readonly width: number;
  readonly swapped: boolean;
  readonly hidden?: boolean;
  readonly title: string;
  readonly selection: string;
  readonly inspectorSlot: (node: HTMLDivElement | null) => void;
  readonly onResize: (width: number) => void;
  readonly onHide: () => void;
  readonly onSpecification: () => void;
}

export function RightDock({ width, swapped, hidden, inspectorSlot, onResize, onHide, onSpecification }: RightDockProps) {
  return (
    <aside className="shell-right" style={{ '--dock-width': `${width}px` } as CSSProperties} aria-label="Инспектор" hidden={hidden} inert={hidden}>
      <ResizeHandle orientation="vertical" label="Ширина правого дока" value={width} min={DOCK_LIMITS.right.min} max={DOCK_LIMITS.right.max} onResize={onResize} reverse={!swapped} />
      <button type="button" className="dock-inspector-close" aria-label="Скрыть инспектор" onClick={onHide}>
        {swapped ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
      </button>
      <div className="dock-content dock-inspector">
        <div className="panel-inspector-slot" ref={inspectorSlot} />
      </div>
      <div className="inspector-footer">
        <button type="button" onClick={onSpecification}><List size={15} /> Спецификация</button>
      </div>
    </aside>
  );
}
