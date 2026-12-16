import type { ReactNode } from 'react';
import { ChevronRight, Search, X } from 'lucide-react';
import type { ObjectKind, TreeNode } from '../../adapter/contract.ts';
import { DOCK_LIMITS } from '../profile.ts';
import { ResizeHandle } from './ResizeHandle.tsx';

export type LeftDockTab = 'tree' | 'catalog';

interface LeftDockProps {
  readonly tab: LeftDockTab;
  readonly width: number;
  readonly hidden?: boolean;
  readonly tree: readonly TreeNode[];
  readonly selectedId: string | null;
  readonly expanded: Readonly<Record<string, boolean>>;
  readonly search: string;
  readonly catalogSlot: (node: HTMLDivElement | null) => void;
  readonly onTabChange: (tab: LeftDockTab) => void;
  readonly onSearchChange: (value: string) => void;
  readonly onToggleExpanded: (key: string, open: boolean) => void;
  readonly onSelect: (kind: ObjectKind, localId: string) => void;
  readonly onResize: (width: number) => void;
  readonly onHide: () => void;
}

function matches(node: TreeNode, query: string): boolean {
  if (!query) return true;
  if (node.label.toLowerCase().includes(query)) return true;
  return (node.children ?? []).some((child) => matches(child, query));
}

export function LeftDock({
  tab, width, hidden, tree, selectedId, expanded, search, catalogSlot,
  onTabChange, onSearchChange, onToggleExpanded, onSelect, onResize, onHide,
}: LeftDockProps) {
  const query = search.trim().toLowerCase();
  const renderNode = (node: TreeNode): ReactNode => {
    if (!matches(node, query)) return null;
    const key = node.id;
    const children = (node.children ?? []).map(renderNode).filter(Boolean);
    const selectable = node.kind === 'device' || node.kind === 'wire' || node.kind === 'mount';
    return (
      <details key={key} className="tree-node" open={expanded[key] ?? node.kind === 'project'} onToggle={(e) => onToggleExpanded(key, e.currentTarget.open)}>
        <summary>
          <ChevronRight size={14} aria-hidden="true" />
          {selectable ? (
            <button
              type="button"
              className={`tree-item leaf${node.id.endsWith(`:${selectedId}`) ? ' selected' : ''}`}
              onClick={() => onSelect(node.kind as ObjectKind, node.id.slice(node.id.indexOf(':') + 1))}
            >{node.label}</button>
          ) : <span className="tree-item">{node.label}</span>}
        </summary>
        {children.length > 0 && <div className="tree-children">{children}</div>}
      </details>
    );
  };

  return (
    <aside className="shell-left" style={{ width, flexBasis: width }} aria-label="Левый док" hidden={hidden}>
      <div className="dock-tabs" role="tablist" aria-label="Разделы дока">
        <button type="button" role="tab" aria-selected={tab === 'tree'} className={tab === 'tree' ? 'active' : ''} onClick={() => onTabChange('tree')}>Структура</button>
        <button type="button" role="tab" aria-selected={tab === 'catalog'} className={tab === 'catalog' ? 'active' : ''} onClick={() => onTabChange('catalog')}>Каталог</button>
        <button type="button" className="dock-close" aria-label="Скрыть структуру" onClick={onHide}><X size={16} /></button>
      </div>
      <div className="dock-search">
        <Search size={16} aria-hidden="true" />
        <input type="search" aria-label="Поиск в структуре" placeholder="Поиск" value={search} onChange={(e) => onSearchChange(e.target.value)} />
      </div>
      <div className="dock-content" role="tabpanel" hidden={tab !== 'tree'}>
        <h3>Структура активного документа</h3>
        {tree.length ? tree.map(renderNode) : <p className="empty-note">Документ ещё не открыт.</p>}
      </div>
      <div className="dock-content dock-catalog" role="tabpanel" hidden={tab !== 'catalog'}>
        <div className="panel-catalog-slot" ref={catalogSlot} />
      </div>
      <ResizeHandle orientation="vertical" label="Ширина левого дока" value={width} min={DOCK_LIMITS.left.min} max={DOCK_LIMITS.left.max} onResize={onResize} />
    </aside>
  );
}
