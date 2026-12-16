import { AlertCircle, AlertTriangle, ChevronDown, ChevronUp } from 'lucide-react';
import { DEMO_PROBLEMS, type DemoProblem } from '../demo.ts';
import { DOCK_LIMITS } from '../profile.ts';
import { ResizeHandle } from './ResizeHandle.tsx';

interface BottomAreaProps {
  readonly visible: boolean;
  readonly height: number;
  readonly status: string;
  readonly projectName: string;
  readonly documentName: string;
  readonly selection: string;
  readonly zoom: number;
  readonly dirty: boolean;
  readonly problems?: readonly DemoProblem[];
  readonly onToggle: () => void;
  readonly onResize: (height: number) => void;
}

export function BottomArea({
  visible, height, status, projectName, documentName, selection, zoom, dirty,
  problems = DEMO_PROBLEMS, onToggle, onResize,
}: BottomAreaProps) {
  return (
    <footer className="shell-footer">
      {visible && (
        <section className="problems-panel" style={{ height, flexBasis: height }} aria-label="Проблемы и отчёты">
          <ResizeHandle
            orientation="horizontal"
            label="Высота панели проблем"
            value={height}
            min={DOCK_LIMITS.problems.min}
            max={DOCK_LIMITS.problems.max}
            onResize={onResize}
          />
          <div className="problems-head">
            <strong>Проблемы и отчёты</strong>
            <button type="button" aria-label="Свернуть панель проблем" onClick={onToggle}><ChevronDown size={16} /></button>
          </div>
          <ul className="problems-list">
            {problems.map((problem) => (
              <li key={problem.id} className={problem.severity}>
                {problem.severity === 'error' ? <AlertCircle size={16} aria-hidden="true" /> : <AlertTriangle size={16} aria-hidden="true" />}
                <span>{problem.text}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="status-bar">
        <button type="button" onClick={onToggle} aria-expanded={visible} aria-label={visible ? 'Скрыть проблемы' : 'Показать проблемы'}>
          {visible ? <ChevronDown size={14} /> : <ChevronUp size={14} />} Проблемы
        </button>
        <span className="status-message" aria-live="polite">{status}</span>
        <span className="grow" />
        <span>{projectName} · {documentName || 'нет документа'}</span>
        <span>{selection || 'нет выбора'}</span>
        {dirty && <span className="status-dirty">изменения</span>}
        <span className="tabular">{zoom}%</span>
      </div>
    </footer>
  );
}
