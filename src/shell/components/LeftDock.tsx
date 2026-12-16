import { useRef, useState, type ReactNode } from 'react';
import { ChevronRight, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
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
  tab, width, hidden, tree, selectedId, activeDocumentId, structureEnabled, expanded, search, catalogSlot,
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
    const children = (node.children ?? []).map(renderNode).filter(Boolean);
    const documentId = node.id.slice(node.id.indexOf(':') + 1);
    const isBoard = node.kind === 'board';
    const isBuilding = node.kind === 'building';
    const documentNode = isBoard || isBuilding;
    const selectable = node.kind === 'device' || node.kind === 'wire' || node.kind === 'mount' || isBoard;
    const lastBoard = isBoard && boardTotal <= 1;
    const selected = (isBoard && activeDocumentId === documentId) || node.id.endsWith(`:${selectedId}`);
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
          else if (event.key === 'Escape') { event.preventDefault(); skipRename.current = true; setRenaming(null); }
        }}
      />
    ) : selectable ? (
      <button
        type="button"
        className={`tree-item leaf${selected ? ' selected' : ''}`}
        onClick={() => (isBoard && onSelectDocument ? onSelectDocument(documentId) : onSelect(node.kind as ObjectKind, documentId))}
      >{node.label}</button>
    ) : <span className="tree-item">{node.label}</span>;

    return (
      <details key={key} className="tree-node" open={expanded[key] ?? (node.kind === 'project' || node.kind === 'building')} onToggle={(e) => onToggleExpanded(key, e.currentTarget.open)}>
        <summary>
          <ChevronRight size={14} aria-hidden="true" />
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
      {structureEnabled && (
        <div className="structure-actions">
          <button type="button" title="Создать здание" onClick={() => onCreateBuilding?.()}><Plus size={12} /> Здание</button>
          <button type="button" title="Создать щит" onClick={() => onCreateBoard?.(null)}><Plus size={12} /> Щит</button>
        </div>
      )}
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
