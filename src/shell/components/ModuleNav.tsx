import {
  Box, FileText, FolderTree, Library, ListTree, Lock, MapPin, Route,
  Workflow, LayoutPanelTop, type LucideIcon,
} from 'lucide-react';
import { WORKSPACES, type WorkspaceId } from '../demo.ts';

const ICONS: Record<string, LucideIcon> = {
  panel: LayoutPanelTop,
  project: FolderTree,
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
        {WORKSPACES.map((module) => {
          const Icon = ICONS[module.icon] ?? LayoutPanelTop;
          const unavailable = !module.available;
          const description = unavailable && module.reason ? `Недоступно: ${module.reason}` : module.title;
          return (
            <button
              key={module.id}
              type="button"
              className={`module-button${module.id === activeId ? ' active' : ''}${unavailable ? ' unavailable' : ''}`}
              aria-current={module.id === activeId ? 'page' : undefined}
              data-unavailable={unavailable || undefined}
              title={description}
              onClick={() => onSelect(module.id)}
            >
              <span className="module-icon"><Icon size={20} strokeWidth={1.5} aria-hidden="true" /></span>
              <span className="module-label">{module.label}</span>
              {unavailable && <Lock className="module-lock" size={12} aria-hidden="true" />}
              <span className="sr-only">{description}</span>
            </button>
          );
        })}
      </div>
      <button
        type="button"
        className="nav-compact-toggle"
        aria-label={compact ? 'Обычная навигация' : 'Компактный режим навигации'}
        aria-pressed={compact}
        title={compact ? 'Обычная навигация (72 px)' : 'Компактный режим (48 px)'}
        onClick={onToggleCompact}
      >
        <ListTree size={20} strokeWidth={1.5} aria-hidden="true" />
      </button>
    </nav>
  );
}
