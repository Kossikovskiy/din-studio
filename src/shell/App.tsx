import { useEffect, useMemo, useRef, useState } from 'react';
import { App as PanelEditor } from '../main.tsx';
import {
  ADAPTER_CONTRACT_VERSION,
  type AdapterHost,
  type DocumentRef,
  type ObjectRef,
  type PanelSnapshot,
} from '../adapter/contract.ts';
import {
  documentId, documentRevision, generation, localId, projectId, projectRevision,
} from '../adapter/guards.ts';
import { createPanelAdapter, type LivePanelAdapter } from '../adapter/panel-adapter.ts';
import {
  getEditorHandle, subscribeEditor,
  type PanelEditorInfo, type PanelEditorSlots,
} from '../panel/editor-bridge.ts';
import { getModel, type Project } from '../model.ts';
import { BottomArea } from './components/BottomArea.tsx';
import { CenterArea } from './components/CenterArea.tsx';
import { LeftDock, type LeftDockTab } from './components/LeftDock.tsx';
import { ModuleNav } from './components/ModuleNav.tsx';
import { RightDock } from './components/RightDock.tsx';
import { TopBar } from './components/TopBar.tsx';
import { WORKSPACES, type WorkspaceId } from './demo.ts';
import { createShellIntegration } from './integration.ts';
import {
  DEFAULT_SHELL_LAYOUT, PROFILE_STORAGE_KEY, normalizeLayout,
  parseProfile, serializeProfile, type ShellLayout,
} from './profile.ts';

const SHELL_PROJECT = projectId('shell-project');
const PANEL_DOCUMENT = documentId('panel');
const INITIAL_PROJECT_REVISION = projectRevision(1);
const documentRef = (gen: ReturnType<typeof generation>): DocumentRef => ({
  projectId: SHELL_PROJECT,
  documentId: PANEL_DOCUMENT,
  kind: 'panel',
  generation: gen,
});

function initialProfile(): ShellLayout {
  try {
    return parseProfile(localStorage.getItem(PROFILE_STORAGE_KEY)) ?? { ...DEFAULT_SHELL_LAYOUT };
  } catch {
    return { ...DEFAULT_SHELL_LAYOUT };
  }
}

interface SlotNodes {
  readonly catalog: HTMLDivElement | null;
  readonly toolbar: HTMLDivElement | null;
  readonly board: HTMLDivElement | null;
  readonly inspector: HTMLDivElement | null;
  readonly status: HTMLDivElement | null;
}

export function App() {
  const [layout, setLayout] = useState<ShellLayout>(initialProfile);
  const [editorInfo, setEditorInfo] = useState<PanelEditorInfo | null>(null);
  const [leftTab, setLeftTab] = useState<LeftDockTab>('tree');
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({ 'project:active': true });
  const [adapterReady, setAdapterReady] = useState(false);
  const previousDocks = useRef<{ left: boolean; right: boolean }>({ left: true, right: true });
  const mountedRef = useRef(false);
  const integration = useMemo(() => createShellIntegration(), []);
  const adapter = useMemo<LivePanelAdapter>(() => createPanelAdapter(), []);
  const detached = useMemo<SlotNodes>(() => ({
    catalog: document.createElement('div'),
    toolbar: document.createElement('div'),
    board: document.createElement('div'),
    inspector: document.createElement('div'),
    status: document.createElement('div'),
  }), []);
  const [slots, setSlots] = useState<SlotNodes>(detached);
  const patchLayout = (patch: Partial<ShellLayout>) =>
    setLayout((prev) => normalizeLayout({ ...prev, ...patch }));

  useEffect(() => {
    const unsubscribe = subscribeEditor(() => {
      const info = getEditorHandle()?.getInfo() ?? null;
      setEditorInfo(info);
      if (info) adapter.syncGeneration(generation(info.generation));
    });
    setEditorInfo(getEditorHandle()?.getInfo() ?? null);
    return unsubscribe;
  }, [adapter]);

  useEffect(() => {
    try { localStorage.setItem(PROFILE_STORAGE_KEY, serializeProfile(layout)); }
    catch { /* Профиль недоступен — рабочий редактор продолжает работать. */ }
  }, [layout]);

  const host = useMemo<AdapterHost>(() => ({
    contractVersion: ADAPTER_CONTRACT_VERSION,
    catalog: {
      getModel(id) {
        const model = getModel(id);
        if (!model) return null;
        return { id: model.id, name: model.name, width: model.width, height: model.height, prefix: model.prefix ?? '' };
      },
    },
    registerCommands(commands) {
      return integration.commands.register(commands.map((command) => ({
        id: command.name, title: command.title, hint: command.reason,
      })));
    },
    publish() { /* Оболочка обновляется через подписку на мост редактора. */ },
  }), [integration]);

  useEffect(() => {
    if (!editorInfo || mountedRef.current) return;
    const handle = getEditorHandle();
    if (!handle) return;
    mountedRef.current = true;
    void (async () => {
      const gen = generation(editorInfo.generation);
      const attached = await adapter.attach(host, {
        projectId: SHELL_PROJECT,
        documentId: PANEL_DOCUMENT,
        generation: gen,
        projectRevision: INITIAL_PROJECT_REVISION,
        documentRevision: documentRevision(editorInfo.revision),
      });
      if (attached.status !== 'applied') { mountedRef.current = false; return; }
      integration.panelAdapter.mount(adapter);
      const snapshot: PanelSnapshot<Project> = {
        projectId: SHELL_PROJECT,
        documentId: PANEL_DOCUMENT,
        kind: 'panel',
        generation: gen,
        projectRevision: INITIAL_PROJECT_REVISION,
        documentRevision: documentRevision(editorInfo.revision),
        project: handle.getProject(),
      };
      const activated = await adapter.activate(snapshot, {
        zoom: editorInfo.view.zoom, x: editorInfo.view.x, y: editorInfo.view.y,
      });
      setAdapterReady(activated.status === 'applied');
    })();
  }, [adapter, editorInfo, host, integration]);

  useEffect(() => {
    if (!adapterReady || !slots.board) return;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry || !editorInfo) return;
      void adapter.resize({
        document: documentRef(generation(editorInfo.generation)),
        bounds: { width: entry.contentRect.width, height: entry.contentRect.height },
        scale: window.devicePixelRatio || 1,
      });
    });
    observer.observe(slots.board);
    return () => observer.disconnect();
  }, [adapter, adapterReady, slots.board, editorInfo?.generation]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && layout.fullscreen) {
        event.preventDefault();
        event.stopPropagation();
        patchLayout({
          fullscreen: false,
          leftDockVisible: previousDocks.current.left,
          rightDockVisible: previousDocks.current.right,
        });
      }
    };
    const onBubble = (event: KeyboardEvent) => {
      if (event.defaultPrevented && event.key === 'Escape') return;
    };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keydown', onBubble);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keydown', onBubble);
    };
  }, [layout.fullscreen]);

  const workspace = WORKSPACES.find((w) => w.id === layout.activeWorkspaceId) ?? WORKSPACES[0];
  const info = editorInfo;
  const changeZoom = (delta: number) => {
    if (!info) return;
    getEditorHandle()?.setView({
      zoom: Math.min(10, Math.max(0.55, info.view.zoom + delta / 100)),
      x: info.view.x, y: info.view.y,
    });
  };
  const resetZoom = () => {
    if (!info) return;
    getEditorHandle()?.setView({ zoom: 1, x: 0, y: 0 });
  };
  const selectObject = (kind: 'device' | 'wire' | 'mount', id: string) => {
    if (!info) return;
    const ref: ObjectRef = {
      projectId: SHELL_PROJECT, documentId: PANEL_DOCUMENT,
      kind, localId: localId(id),
    };
    void adapter.select({ document: documentRef(generation(info.generation)), ref, origin: 'tree' });
  };

  const toggleFullscreen = () => {
    if (layout.fullscreen) {
      patchLayout({ fullscreen: false, leftDockVisible: previousDocks.current.left, rightDockVisible: previousDocks.current.right });
    } else {
      previousDocks.current = { left: layout.leftDockVisible, right: layout.rightDockVisible };
      patchLayout({ fullscreen: true, leftDockVisible: false, rightDockVisible: false });
    }
  };
  const resetLayout = () => {
    previousDocks.current = { left: DEFAULT_SHELL_LAYOUT.leftDockVisible, right: DEFAULT_SHELL_LAYOUT.rightDockVisible };
    patchLayout({ ...DEFAULT_SHELL_LAYOUT, activeWorkspaceId: workspace.id });
    resetZoom();
  };
  const onSearch = () => {
    if (!integration.commands.request('command.palette')) {
      setEditorInfo((prev) => prev ? { ...prev, status: 'Реестр команд будет подключён в пакете E' } : prev);
    }
  };

  const slotRefs = useMemo(() => {
    const make = (key: keyof SlotNodes) => (node: HTMLDivElement | null) =>
      setSlots((prev) => (prev[key] === (node ?? detached[key]) ? prev : { ...prev, [key]: node ?? detached[key] }));
    return {
      catalog: make('catalog'), toolbar: make('toolbar'), board: make('board'),
      inspector: make('inspector'), status: make('status'),
    };
  }, [detached]);
  const editorSlots: PanelEditorSlots = slots;

  return (
    <div className="shell-app">
      <PanelEditor initial={null} slots={editorSlots} generation={info?.generation ?? 1} />
      <TopBar
        title={info?.title ?? ''}
        dirty={Boolean(info?.dirty)}
        leftVisible={layout.leftDockVisible}
        rightVisible={layout.rightDockVisible}
        onNew={() => getEditorHandle()?.newProject()}
        onOpen={() => getEditorHandle()?.openProject()}
        onOpenDinproj={() => getEditorHandle()?.openDinproj()}
        onSave={() => getEditorHandle()?.save()}
        onSaveCopy={() => getEditorHandle()?.save(true)}
        onSaveDinproj={() => getEditorHandle()?.saveDinproj()}
        onSearch={onSearch}
        onToggleLeft={() => patchLayout({ leftDockVisible: !layout.leftDockVisible })}
        onToggleRight={() => patchLayout({ rightDockVisible: !layout.rightDockVisible })}
        onResetLayout={resetLayout}
      />
      <main className="shell-body">
        <ModuleNav
          activeId={workspace.id as WorkspaceId}
          compact={layout.compactNav}
          onSelect={(id) => patchLayout({ activeWorkspaceId: id })}
          onToggleCompact={() => patchLayout({ compactNav: !layout.compactNav })}
        />
        <LeftDock
          tab={leftTab}
          width={layout.leftDockWidth}
          tree={info?.tree ?? []}
          selectedId={info?.selection.id ?? null}
          expanded={expanded}
          search={search}
          catalogSlot={slotRefs.catalog}
          onTabChange={setLeftTab}
          onSearchChange={setSearch}
          onToggleExpanded={(key, open) => setExpanded((prev) => ({ ...prev, [key]: open }))}
          onSelect={selectObject}
          onResize={(width) => patchLayout({ leftDockWidth: width })}
          onHide={() => patchLayout({ leftDockVisible: false })}
          hidden={!layout.leftDockVisible}
        />
        <CenterArea
          workspace={workspace}
          title={info?.title ?? ''}
          fullscreen={layout.fullscreen}
          zoom={info?.view.zoom ?? 1}
          onSlot={slotRefs.board}
          onToolbarSlot={slotRefs.toolbar}
          onZoom={changeZoom}
          onZoomReset={resetZoom}
          onToggleFullscreen={toggleFullscreen}
        />
        <RightDock
          width={layout.rightDockWidth}
          title={info?.title ?? ''}
          selection={info?.selection.label ?? ''}
          inspectorSlot={slotRefs.inspector}
          onResize={(width) => patchLayout({ rightDockWidth: width })}
          onHide={() => patchLayout({ rightDockVisible: false })}
          hidden={!layout.rightDockVisible}
        />
      </main>
      <BottomArea
        visible={layout.problemsVisible}
        height={layout.problemsHeight}
        status={info?.status ?? 'Загрузка редактора Щитовой…'}
        title={info?.title ?? ''}
        coords={info?.coords ?? ''}
        selection={info?.selection.label ?? ''}
        zoom={info?.view.zoom ?? 1}
        dirty={Boolean(info?.dirty)}
        warnings={info?.warnings ?? []}
        onToggle={() => patchLayout({ problemsVisible: !layout.problemsVisible })}
        onResize={(height) => patchLayout({ problemsHeight: height })}
      />
    </div>
  );
}
