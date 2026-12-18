import { useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Building2, Cable, ChevronLeft, ChevronRight, CircuitBoard, Folder, Grid2X2, Layers, PanelTop, Pencil, Plus, Search, SquareStack, Trash2, type LucideIcon } from 'lucide-react';
import type { ObjectKind, TreeNode } from '../../adapter/contract.ts';
import { DOCK_LIMITS } from '../profile.ts';
import { ResizeHandle } from './ResizeHandle.tsx';

export type LeftDockTab = 'tree' | 'catalog';

const TREE_ICONS: Partial<Record<TreeNode['kind'], LucideIcon>> = {
  project: Folder, building: Building2, board: PanelTop, mount: SquareStack,
  device: CircuitBoard, wire: Cable, document: Layers,
};

interface LeftDockProps {
  readonly tab: LeftDockTab;
  readonly width: number;
  readonly swapped: boolean;
  readonly hidden?: boolean;
  readonly tree: readonly TreeNode[];
  readonly selectedId: string | null;
  /** Активный документ (щит) открытой v2-сессии. */
  readonly activeDocumentId?: string | null;
  /** Доступна ли структура проекта: здания и щиты реестра. */
  readonly structureEnabled?: boolean;
  readonly expanded: Readonly<Record<string, boolean>>;
  readonly search: string;
  readonly catalogSlot: (node: HTMLDivElement | null) => void;
  readonly onTabChange: (tab: LeftDockTab) => void;
  readonly onSearchChange: (value: string) => void;
  readonly onToggleExpanded: (key: string, open: boolean) => void;
  readonly onSelect: (kind: ObjectKind, localId: string) => void;
  readonly onSelectDocument?: (documentId: string) => void;
  readonly onCreateBuilding?: () => void;
  readonly onCreateBoard?: (buildingId: string | null) => void;
  readonly onRenameDocument?: (documentId: string, title: string) => void;
  readonly onDeleteDocument?: (documentId: string) => void;
  readonly onResize: (width: number) => void;
  readonly onHide: () => void;
}

function matches(node: TreeNode, query: string): boolean {
  if (!query) return true;
  if (node.label.toLowerCase().includes(query)) return true;
  return (node.children ?? []).some((child) => matches(child, query));
}

function countBoards(nodes: readonly TreeNode[]): number {
  return nodes.reduce(
    (total, node) => total + (node.kind === 'board' ? 1 : 0) + countBoards(node.children ?? []),
    0,
  );
}

export function LeftDock({
  tab, width, swapped, hidden, tree, selectedId, activeDocumentId, structureEnabled, expanded, search, catalogSlot,
  onTabChange, onSearchChange, onToggleExpanded, onSelect, onSelectDocument,
  onCreateBuilding, onCreateBoard, onRenameDocument, onDeleteDocument, onResize, onHide,
}: LeftDockProps) {
  const query = search.trim().toLowerCase();
  const [renaming, setRenaming] = useState<{ id: string; value: string } | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const skipRename = useRef(false);
  // Проект Щитовой не может остаться без щита: удаление единственного щита
  // запрещено в UI, Core отклоняет такую операцию.
  const boardTotal = countBoards(tree);

  const commitRename = (node: TreeNode, documentId: string) => {
    if (skipRename.current) { skipRename.current = false; return; }
    const value = renaming?.id === node.id ? renaming.value.trim() : '';
    setRenaming(null);
    if (value) onRenameDocument?.(documentId, value);
  };

  const renderNode = (node: TreeNode): ReactNode => {
    if (!matches(node, query)) return null;
    const key = node.id;
    const children = (node.children ?? []).map((child) => renderNode(child)).filter(Boolean);
    const documentId = node.id.slice(node.id.indexOf(':') + 1);
    const isBoard = node.kind === 'board';
    const isBuilding = node.kind === 'building';
    const documentNode = isBoard || isBuilding;
    const selectable = node.kind === 'device' || node.kind === 'wire' || node.kind === 'mount' || isBoard;
    const lastBoard = isBoard && boardTotal <= 1;
    const selected = selectable && (selectedId
      ? node.id.endsWith(`:${selectedId}`)
      : isBoard && activeDocumentId === documentId);
    const open = Boolean(query) || (expanded[key] ?? (
      node.kind === 'project' || isBuilding || (isBoard && activeDocumentId === documentId)
    ));
    const Icon = TREE_ICONS[node.kind] ?? Layers;
    const label = renaming?.id === node.id ? (
      <input
        className="tree-rename"
        autoFocus
        value={renaming.value}
        aria-label="Новое имя"
        onChange={(event) => setRenaming({ id: node.id, value: event.target.value })}
        onBlur={() => commitRename(node, documentId)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); }
          else if (event.key === 'Escape') {
            event.preventDefault();
            skipRename.current = true;
            event.currentTarget.blur();
            setRenaming(null);
          }
        }}
      />
    ) : selectable ? (
      <button
        type="button"
        className={`tree-item leaf${selected ? ' selected' : ''}`}
        onClick={() => (isBoard && onSelectDocument ? onSelectDocument(documentId) : onSelect(node.kind as ObjectKind, documentId))}
        title={node.label}
        aria-current={selected || undefined}
      ><Icon size={14} aria-hidden="true" /><span>{node.label}</span></button>
    ) : <span className="tree-item" title={node.label}><Icon size={14} aria-hidden="true" /><span>{node.label}</span></span>;

    return (
      <div key={key} className="tree-node" data-kind={node.kind}>
        <div className={`tree-row${selected ? ' tree-row-selected' : ''}`}>
          {children.length > 0 && !query ? (
            <button type="button" className="tree-expander" aria-label={`${open ? 'Свернуть' : 'Развернуть'}: ${node.label}`} aria-expanded={open} onClick={() => onToggleExpanded(key, !open)}>
              <ChevronRight size={13} aria-hidden="true" />
            </button>
          ) : <span className="tree-expander" />}
          {label}
          {structureEnabled && documentNode && (
            <span className="tree-actions">
              {isBuilding && onCreateBoard && (
                <button type="button" title="Создать щит в здании" onClick={(event) => { event.preventDefault(); onCreateBoard(documentId); }}><Plus size={12} /></button>
              )}
              <button type="button" title="Переименовать" onClick={(event) => { event.preventDefault(); setConfirming(null); setRenaming({ id: node.id, value: node.label }); }}><Pencil size={12} /></button>
              <button
                type="button"
                title={lastBoard ? 'Нельзя удалить последний щит' : isBuilding ? 'Удалить здание (щиты останутся)' : 'Удалить щит'}
                disabled={lastBoard}
                onClick={(event) => { event.preventDefault(); setConfirming(node.id); }}
              ><Trash2 size={12} /></button>
            </span>
          )}
          {confirming === node.id && (
            <span className="tree-confirm" role="group" aria-label="Подтверждение удаления">
              <span>Удалить?</span>
              <button type="button" onClick={(event) => { event.preventDefault(); setConfirming(null); onDeleteDocument?.(documentId); }}>Да</button>
              <button type="button" onClick={(event) => { event.preventDefault(); setConfirming(null); }}>Нет</button>
            </span>
          )}
        </div>
        {open && children.length > 0 && <div className="tree-children">{children}</div>}
      </div>
    );
  };

  return (
    <aside className="shell-left" style={{ '--dock-width': `${width}px` } as CSSProperties} aria-label="Левый док" hidden={hidden} inert={hidden}>
      <div className="dock-tabs" role="tablist" aria-label="Разделы дока">
        <button type="button" role="tab" aria-selected={tab === 'tree'} className={tab === 'tree' ? 'active' : ''} onClick={() => onTabChange('tree')}><Folder size={15} /> Проект</button>
        <button type="button" role="tab" aria-selected={tab === 'catalog'} className={tab === 'catalog' ? 'active' : ''} onClick={() => onTabChange('catalog')}><Grid2X2 size={15} /> Каталог</button>
        <button type="button" className="dock-close" aria-label="Скрыть структуру" title="Свернуть панель проекта" onClick={onHide}>{swapped ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}</button>
      </div>
      <div className="tree-panel" role="tabpanel" hidden={tab !== 'tree'}>
        <div className="dock-search">
          <Search size={15} aria-hidden="true" />
          <input type="search" aria-label="Поиск в структуре" placeholder="Поиск в проекте" value={search} onChange={(e) => onSearchChange(e.target.value)} />
        </div>
        <div className="dock-content">
          <h3>Структура проекта</h3>
          {tree.map(renderNode)}
          {!tree.length && <p className="empty-note">Документ ещё не открыт.</p>}
          {query && tree.length > 0 && !tree.some((node) => matches(node, query)) && <p className="empty-note">Объекты не найдены.</p>}
        </div>
        {structureEnabled && (
          <div className="structure-actions">
            <button type="button" title="Создать здание" onClick={() => onCreateBuilding?.()}><Plus size={12} /> Здание</button>
            <button type="button" title="Создать щит" onClick={() => onCreateBoard?.(null)}><Plus size={12} /> Щит</button>
          </div>
        )}
      </div>
      <div className="dock-content dock-catalog" role="tabpanel" hidden={tab !== 'catalog'}>
        <div className="panel-catalog-slot" ref={catalogSlot} />
      </div>
      <ResizeHandle orientation="vertical" label="Ширина левого дока" value={width} min={DOCK_LIMITS.left.min} max={DOCK_LIMITS.left.max} onResize={onResize} reverse={swapped} />
    </aside>
  );
}
