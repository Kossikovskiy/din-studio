import {
  ArrowLeft, ArrowRight, Box, FileText, Library, Lock, MapPin, Route,
  Workflow, LayoutPanelTop, type LucideIcon,
} from 'lucide-react';
import { WORKSPACES, type WorkspaceId } from '../demo.ts';

const ICONS: Record<string, LucideIcon> = {
  panel: LayoutPanelTop,
  catalog: Library,
  points: MapPin,
  routing: Route,
  schematics: Workflow,
  documentation: FileText,
  ifc: Box,
};

interface ModuleNavProps {
  readonly activeId: WorkspaceId;
  readonly compact: boolean;
  readonly onSelect: (id: WorkspaceId) => void;
  readonly onToggleCompact: () => void;
}

export function ModuleNav({ activeId, compact, onSelect, onToggleCompact }: ModuleNavProps) {
  return (
    <nav className={`shell-nav${compact ? ' compact' : ''}`} aria-label="Модули">
      <div className="nav-modules">
        {WORKSPACES.filter((module) => module.id !== 'project').map((module) => {
          const Icon = ICONS[module.icon] ?? LayoutPanelTop;
          const unavailable = !module.available;
          const description = unavailable && module.reason ? `${module.title} · Недоступно: ${module.reason}` : module.title;
          return (
            <button
              key={module.id}
              type="button"
              className={`module-button${module.id === activeId ? ' active' : ''}${unavailable ? ' unavailable' : ''}`}
              aria-current={module.id === activeId ? 'page' : undefined}
              aria-disabled={unavailable || undefined}
              aria-label={module.title}
              data-tooltip={description}
              aria-description={unavailable ? module.reason : undefined}
              onClick={() => { if (!unavailable) onSelect(module.id); }}
            >
              <span className="module-icon"><Icon size={20} strokeWidth={1.5} aria-hidden="true" /></span>
              <span className="module-label">{module.title}</span>
              {unavailable && <Lock className="module-lock" size={12} aria-hidden="true" />}
            </button>
          );
        })}
      </div>
      <button
        type="button"
        className="nav-compact-toggle"
        aria-label={compact ? 'Обычная навигация' : 'Компактный режим навигации'}
        aria-pressed={compact}
        data-tooltip={compact ? 'Развернуть меню' : 'Свернуть меню'}
        onClick={onToggleCompact}
      >
        {compact ? <ArrowRight size={16} aria-hidden="true" /> : <ArrowLeft size={16} aria-hidden="true" />}
        <span className="module-label">{compact ? 'Развернуть меню' : 'Свернуть меню'}</span>
      </button>
    </nav>
  );
}
