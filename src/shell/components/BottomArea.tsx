import { AlertTriangle, ChevronDown, ChevronUp } from 'lucide-react';
import { DOCK_LIMITS } from '../profile.ts';
import { ResizeHandle } from './ResizeHandle.tsx';

interface BottomAreaProps {
  readonly visible: boolean;
  readonly height: number;
  readonly status: string;
  readonly title: string;
  readonly coords: string;
  readonly selection: string;
  readonly zoom: number;
  readonly dirty: boolean;
  readonly warnings: readonly string[];
  readonly onToggle: () => void;
  readonly onResize: (height: number) => void;
}

export function BottomArea({
  visible, height, status, title, coords, selection, zoom, dirty, warnings, onToggle, onResize,
}: BottomAreaProps) {
  return (
    <footer className="shell-footer">
      {visible && (
        <section className="problems-panel" style={{ height, flexBasis: height }} aria-label="Предупреждения редактора">
          <ResizeHandle orientation="horizontal" label="Высота панели проблем" value={height} min={DOCK_LIMITS.problems.min} max={DOCK_LIMITS.problems.max} onResize={onResize} />
          <div className="problems-head">
            <strong>Предупреждения редактора</strong>
            <button type="button" aria-label="Свернуть панель проблем" onClick={onToggle}><ChevronDown size={16} /></button>
          </div>
          <ul className="problems-list">
            {warnings.length ? warnings.map((text, index) => (
              <li key={`${index}-${text}`} className="warning"><AlertTriangle size={16} aria-hidden="true" /><span>{text}</span></li>
            )) : <li className="ok">Предупреждений нет</li>}
          </ul>
        </section>
      )}
      <div className="status-bar">
        <button type="button" onClick={onToggle} aria-expanded={visible} aria-label={visible ? 'Скрыть проблемы' : 'Показать проблемы'}>
          {visible ? <ChevronDown size={14} /> : <ChevronUp size={14} />} Проблемы{warnings.length ? ` (${warnings.length})` : ''}
        </button>
        <span className="status-message" aria-live="polite">{status}</span>
        <span className="grow" />
        <span className="tabular">{coords}</span>
        <span>{title}</span>
        <span>{selection || 'нет выбора'}</span>
        {dirty && <span className="status-dirty">изменения</span>}
        <span className="tabular">{Math.round(zoom * 100)}%</span>
      </div>
    </footer>
  );
}
