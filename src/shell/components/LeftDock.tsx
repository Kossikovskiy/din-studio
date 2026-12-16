import { ChevronRight, Library, Search, X } from 'lucide-react';
import { CATALOG_SAMPLES, demoDevices, type CatalogSample, type DemoDocument, type DemoProject } from '../demo.ts';
import { DOCK_LIMITS } from '../profile.ts';
import { ResizeHandle } from './ResizeHandle.tsx';

export type LeftDockTab = 'tree' | 'catalog';

interface LeftDockProps {
  readonly tab: LeftDockTab;
  readonly width: number;
  readonly projects: readonly DemoProject[];
  readonly projectId: string;
  readonly documents: readonly DemoDocument[];
  readonly activeTabId: string | null;
  readonly selectedDeviceId: string | null;
  readonly expanded: Readonly<Record<string, boolean>>;
  readonly search: string;
  readonly onTabChange: (tab: LeftDockTab) => void;
  readonly onSearchChange: (value: string) => void;
  readonly onToggleExpanded: (key: string, open: boolean) => void;
  readonly onOpenDocument: (doc: DemoDocument) => void;
  readonly onSelectDevice: (id: string, doc: DemoDocument) => void;
  readonly onSelectSample: (sample: CatalogSample) => void;
  readonly onResize: (width: number) => void;
  readonly onHide: () => void;
}

export function LeftDock({
  tab, width, projects, projectId, documents, activeTabId, selectedDeviceId,
  expanded, search, onTabChange, onSearchChange, onToggleExpanded,
  onOpenDocument, onSelectDevice, onSelectSample, onResize, onHide,
}: LeftDockProps) {
  const query = search.trim().toLowerCase();
  const matches = (text: string) => !query || text.toLowerCase().includes(query);
  const project = projects.find((p) => p.id === projectId);
  const visibleDocs = documents.filter((doc) => matches(doc.name));
  const visibleCatalog = CATALOG_SAMPLES.filter((item) => matches(item.name));

  return (
    <aside className="shell-left" style={{ width, flexBasis: width }} aria-label="Левый док">
      <div className="dock-tabs" role="tablist" aria-label="Разделы дока">
        <button type="button" role="tab" aria-selected={tab === 'tree'} className={tab === 'tree' ? 'active' : ''} onClick={() => onTabChange('tree')}>Структура</button>
        <button type="button" role="tab" aria-selected={tab === 'catalog'} className={tab === 'catalog' ? 'active' : ''} onClick={() => onTabChange('catalog')}>Каталог</button>
        <button type="button" className="dock-close" aria-label="Скрыть структуру" onClick={onHide}><X size={16} /></button>
      </div>
      <div className="dock-search">
        <Search size={16} aria-hidden="true" />
        <input
          type="search"
          aria-label="Поиск в структуре и каталоге"
          placeholder="Поиск"
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
        />
      </div>
      <div className="dock-content" role="tabpanel">
        {tab === 'tree' ? (
          <>
            <h3>Дерево проекта</h3>
            <details className="tree-node" open={expanded['project'] ?? true} onToggle={(e) => onToggleExpanded('project', e.currentTarget.open)}>
              <summary><ChevronRight size={14} aria-hidden="true" /> {project?.name ?? 'Проект'}</summary>
              <div className="tree-children">
                {visibleDocs.length ? visibleDocs.map((doc) => {
                  const key = `doc-${doc.id}`;
                  return (
                    <details key={doc.id} className="tree-node" open={expanded[key] ?? false} onToggle={(e) => onToggleExpanded(key, e.currentTarget.open)}>
                      <summary>
                        <ChevronRight size={14} aria-hidden="true" />
                        <button type="button" className={`tree-item${doc.id === activeTabId ? ' selected' : ''}`} onClick={() => onOpenDocument(doc)}>{doc.name}</button>
                      </summary>
                      <div className="tree-children">
                        {demoDevices(doc).filter((d) => matches(`${d.ref} ${d.type}`)).map((device) => (
                          <button
                            key={device.id}
                            type="button"
                            className={`tree-item leaf${device.id === selectedDeviceId ? ' selected' : ''}`}
                            onClick={() => onSelectDevice(device.id, doc)}
                          >
                            {device.ref} · {device.type}
                          </button>
                        ))}
                      </div>
                    </details>
                  );
                }) : <p className="empty-note">Совпадений нет. <button type="button" className="link" onClick={() => onSearchChange('')}>Сбросить поиск</button></p>}
              </div>
            </details>
          </>
        ) : (
          <>
            <h3>Каталог</h3>
            <p className="empty-note">Демонстрационные образцы. Установка аппарата — в рабочем редакторе (пакет D).</p>
            {visibleCatalog.length ? visibleCatalog.map((item) => (
              <button key={item.id} type="button" className="catalog-row" onClick={() => onSelectSample(item)}>
                <Library size={20} strokeWidth={1.5} aria-hidden="true" />
                <span>{item.name}<small>{item.size}</small></span>
              </button>
            )) : <p className="empty-note">Совпадений нет. <button type="button" className="link" onClick={() => onSearchChange('')}>Сбросить поиск</button></p>}
          </>
        )}
      </div>
      <ResizeHandle
        orientation="vertical"
        label="Ширина левого дока"
        value={width}
        min={DOCK_LIMITS.left.min}
        max={DOCK_LIMITS.left.max}
        onResize={onResize}
      />
    </aside>
  );
}
