import { useEffect, useMemo, useRef, useState } from 'react';
import { App as PanelEditor } from '../main.tsx';
import {
  ADAPTER_CONTRACT_VERSION,
  type AdapterHost,
  type DocumentRef,
  type ObjectKind,
  type ObjectRef,
  type PanelSnapshot,
  type SelectionOrigin,
} from '../adapter/contract.ts';
import {
  documentId, documentRevision, existingLocalId, generation, projectId, projectRevision,
} from '../adapter/guards.ts';
import { createPanelAdapter, type LivePanelAdapter } from '../adapter/panel-adapter.ts';
import {
  getEditorHandle, subscribeEditor,
  type EditorCapabilities, type PanelEditorInfo, type PanelEditorSlots, type EditorTarget,
} from '../panel/editor-bridge.ts';
import {
  catalog, deviceModel, getModel, preferredCatalogModel, projectMounts,
  wireIndex, wireKindName, type Project,
} from '../model.ts';
import { buildDefinitions, type CommandActions } from './commands/definitions.ts';
import { commandIdForShortcut, routeKey, shortcutOf } from './commands/hotkeys.ts';
import { createCommandRegistry } from './commands/registry.ts';
import { groupHits, searchCommands } from './commands/search.ts';
import type { EquipmentCandidate, ObjectCandidate } from './commands/types.ts';
import { BottomArea } from './components/BottomArea.tsx';
import { CenterArea } from './components/CenterArea.tsx';
import { CommandPalette } from './components/CommandPalette.tsx';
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

const EMPTY_CAPABILITIES: EditorCapabilities = {
  hasDocument: false, canUndo: false, canRedo: false, hasSelection: false,
  multipleSelection: false, hasClipboard: false, canGroup: false,
  canUngroup: false, canAddEquipment: false,
};

/** Проекция авторитетного каталога: копии SKU и второй store не создаются. */
const EQUIPMENT_CANDIDATES: readonly EquipmentCandidate[] = catalog
  .filter(preferredCatalogModel)
  .map((model) => ({
    modelId: model.id,
    name: model.name,
    keywords: [model.code ?? '', model.brand ?? '', model.series ?? '',
      model.category, model.prefix ?? '', model.id, 'sku', 'артикул'],
  }));

/** Проекция активного документа: только чтение, геометрия и история не меняются. */
function projectObjects(project: Project | null): readonly ObjectCandidate[] {
  if (!project) return [];
  return [
    ...projectMounts(project).map((mount) => ({
      kind: 'mount' as const, id: mount.id, label: mount.name,
      keywords: [mount.kind, 'монтаж', 'mount', 'рейка', 'rail', mount.name.toLowerCase()],
    })),
    ...project.devices.map((device) => {
      const model = deviceModel(device);
      return {
        kind: 'device' as const, id: device.id,
        label: device.label || model?.name || device.model,
        keywords: [model?.code ?? '', model?.prefix ?? '', model?.brand ?? '',
          model?.series ?? '', device.notes ?? '', model?.name ?? '', 'аппарат', 'device'],
      };
    }),
    ...project.wires.map((wire) => ({
      kind: 'wire' as const, id: wire.id, label: `Провод ${wireIndex(project.wires, wire)}`,
      keywords: ['провод', 'wire', wireKindName(wire).toLowerCase(), String(wire.index ?? '')],
    })),
  ];
}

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
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const [editorInfo, setEditorInfo] = useState<PanelEditorInfo | null>(null);
  const [leftTab, setLeftTab] = useState<LeftDockTab>('tree');
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({ 'project:active': true });
  const [adapterReady, setAdapterReady] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const previousDocks = useRef<{ left: boolean; right: boolean }>({ left: true, right: true });
  const mountedRef = useRef(false);
  const paletteReturnFocus = useRef<HTMLElement | null>(null);
  // Храним ключ запрошенного выбора: эхо подавляем только для того же объекта.
  const pendingSelection = useRef<string | null>(null);
  const lastSelectionKey = useRef('');
  const lastGeneration = useRef<number | null>(null);
  const actionsRef = useRef<CommandActions | null>(null);
  const integration = useMemo(() => createShellIntegration(), []);
  const adapter = useMemo<LivePanelAdapter>(() => createPanelAdapter(), []);
  const registry = useMemo(() => createCommandRegistry(integration.commands), [integration]);
  const detached = useMemo<SlotNodes>(() => ({
    catalog: document.createElement('div'),
    toolbar: document.createElement('div'),
    board: document.createElement('div'),
    inspector: document.createElement('div'),
    status: document.createElement('div'),
  }), []);
  const [slots, setSlots] = useState<SlotNodes>(detached);

  function patchLayout(patch: Partial<ShellLayout>) {
    setLayout((prev) => normalizeLayout({ ...prev, ...patch }));
  }
  function run(id: string) { return registry.request(id); }
  function runEditor(action: Parameters<CommandActions['editor']['run']>[0], target?: EditorTarget) {
    return getEditorHandle()?.runAction(action, target) ?? false;
  }
  function focusObject(kind: ObjectKind, id: string) {
    return runEditor('reveal', { kind, id });
  }
  function selectObject(kind: ObjectKind, id: string, origin: SelectionOrigin) {
    const current = getEditorHandle()?.getInfo();
    if (!current) return;
    const ref: ObjectRef = {
      projectId: SHELL_PROJECT, documentId: PANEL_DOCUMENT,
      kind, localId: existingLocalId(id),
    };
    pendingSelection.current = `${kind}:${id}`;
    if (origin !== 'canvas') focusObject(kind, id);
    void adapter.select({ document: documentRef(generation(current.generation)), ref, origin });
  }
  function openPalette() {
    paletteReturnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setPaletteQuery('');
    setActiveIndex(0);
    setPaletteOpen(true);
  }
  function closePalette() {
    setPaletteOpen(false);
    const previous = paletteReturnFocus.current;
    paletteReturnFocus.current = null;
    if (previous?.isConnected) requestAnimationFrame(() => previous.focus());
  }
  function changeZoom(delta: number) {
    const handle = getEditorHandle();
    if (!handle) return false;
    const view = handle.getInfo().view;
    handle.setView({ zoom: Math.min(10, Math.max(0.55, view.zoom + delta / 100)), x: view.x, y: view.y });
    return true;
  }
  function resetZoom() {
    getEditorHandle()?.setView({ zoom: 1, x: 0, y: 0 });
    return Boolean(getEditorHandle());
  }
  function toggleFullscreen() {
    const current = layoutRef.current;
    if (current.fullscreen) {
      patchLayout({
        fullscreen: false,
        leftDockVisible: previousDocks.current.left,
        rightDockVisible: previousDocks.current.right,
      });
    } else {
      previousDocks.current = { left: current.leftDockVisible, right: current.rightDockVisible };
      patchLayout({ fullscreen: true, leftDockVisible: false, rightDockVisible: false });
    }
    return true;
  }
  function resetLayout() {
    previousDocks.current = { left: DEFAULT_SHELL_LAYOUT.leftDockVisible, right: DEFAULT_SHELL_LAYOUT.rightDockVisible };
    patchLayout({ ...DEFAULT_SHELL_LAYOUT, activeWorkspaceId: layoutRef.current.activeWorkspaceId });
    resetZoom();
    return true;
  }

  const actions: CommandActions = {
    file: {
      newProject: () => { const handle = getEditorHandle(); if (!handle) return false; handle.newProject(); return true; },
      open: () => { const handle = getEditorHandle(); if (!handle) return false; handle.openProject(); return true; },
      openDinproj: () => { const handle = getEditorHandle(); if (!handle) return false; handle.openDinproj(); return true; },
      save: () => { const handle = getEditorHandle(); if (!handle) return false; handle.save(); return true; },
      saveCopy: () => { const handle = getEditorHandle(); if (!handle) return false; handle.save(true); return true; },
      saveDinproj: () => { const handle = getEditorHandle(); if (!handle) return false; handle.saveDinproj(); return true; },
      saveV2: () => { const handle = getEditorHandle(); if (!handle) return false; handle.saveV2(); return true; },
    },
    history: {
      undo: () => { const handle = getEditorHandle(); if (!handle?.canUndo()) return false; handle.undo(); return true; },
      redo: () => { const handle = getEditorHandle(); if (!handle?.canRedo()) return false; handle.redo(); return true; },
    },
    editor: { run: runEditor },
    equipment: {
      add: (modelId) => {
        const handle = getEditorHandle();
        return handle ? Boolean(handle.commands.addDevice(modelId)) : false;
      },
    },
    selection: { focus: focusObject },
    view: {
      zoomIn: () => changeZoom(10), zoomOut: () => changeZoom(-10),
      reset: resetZoom, fit: () => runEditor('fit'),
    },
    panels: {
      toggleLeft: () => { patchLayout({ leftDockVisible: !layoutRef.current.leftDockVisible }); return true; },
      toggleRight: () => { patchLayout({ rightDockVisible: !layoutRef.current.rightDockVisible }); return true; },
      toggleFullscreen,
      toggleProblems: () => { patchLayout({ problemsVisible: !layoutRef.current.problemsVisible }); return true; },
      reset: resetLayout,
    },
    palette: { open: () => { openPalette(); return true; } },
  };
  actionsRef.current = actions;

  const capabilityKey = JSON.stringify(editorInfo?.capabilities ?? EMPTY_CAPABILITIES);
  const definitions = useMemo(() => buildDefinitions({
    actions: actionsRef.current!,
    capabilities: editorInfo?.capabilities ?? null,
    objects: projectObjects(getEditorHandle()?.getProject() ?? null),
    equipment: EQUIPMENT_CANDIDATES,
  }), [capabilityKey, editorInfo?.revision, editorInfo?.generation]);

  useEffect(() => { registry.replace(definitions); }, [registry, definitions]);
  useEffect(() => registry.connect(), [registry]);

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

  // Выбор на холсте публикуется через адаптер один раз; выбор из дерева/палитры
  // помечен origin и не возвращается в контур повторно.
  useEffect(() => {
    const gen = editorInfo?.generation ?? null;
    if (lastGeneration.current !== null && lastGeneration.current !== gen) {
      // Смена документа/поколения: отложенный выбор относился к старой ревизии.
      pendingSelection.current = null;
      lastSelectionKey.current = '';
    }
    lastGeneration.current = gen;
    const selection = editorInfo?.selection;
    const key = selection?.kind && selection.id ? `${selection.kind}:${selection.id}` : '';
    if (key === lastSelectionKey.current) return;
    lastSelectionKey.current = key;
    if (pendingSelection.current !== null) {
      const pending = pendingSelection.current;
      pendingSelection.current = null;
      if (pending === key) return; // эхо выбора из дерева/палитры
    }
    if (!adapterReady || !editorInfo) return;
    const ref: ObjectRef | null = selection?.kind && selection.id
      ? {
        projectId: SHELL_PROJECT, documentId: PANEL_DOCUMENT,
        kind: selection.kind, localId: existingLocalId(selection.id),
      }
      : null;
    void adapter.select({
      document: documentRef(generation(editorInfo.generation)), ref, origin: 'canvas',
    });
  }, [editorInfo?.selection.kind, editorInfo?.selection.id, editorInfo?.generation, adapterReady, adapter]);

  const hits = useMemo(() => searchCommands(definitions, paletteQuery), [definitions, paletteQuery]);
  const groups = useMemo(() => groupHits(hits), [hits]);
  const selectable = useMemo(() => hits.filter((hit) => hit.command.enabled), [hits]);
  const activeHit = selectable[Math.min(activeIndex, Math.max(0, selectable.length - 1))] ?? null;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // Палитра — поддерживаемый диалог оболочки; остальные модалки принадлежат
      // редактору и перехватывают клавиши сами.
      const modalOpen = !paletteOpen && Boolean(document.querySelector('[role="dialog"], .overlay'));
      const route = routeKey(event, paletteOpen, modalOpen);
      if (route === 'up' || route === 'down') {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (selectable.length) {
          const step = route === 'down' ? 1 : -1;
          setActiveIndex((index) => (index + step + selectable.length) % selectable.length);
        }
        return;
      }
      if (route === 'accept') {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (activeHit) run(activeHit.command.id);
        closePalette();
        return;
      }
      if (route === 'close') {
        event.preventDefault();
        event.stopImmediatePropagation();
        closePalette();
        return;
      }
      if (route === 'escape') {
        if (modalOpen) return; // Escape закрывает модалку редактора, не меняя раскладку
        if (layoutRef.current.fullscreen) {
          event.preventDefault();
          event.stopImmediatePropagation();
          toggleFullscreen();
        }
        return;
      }
      if (route !== 'shortcut') return;
      const shortcut = shortcutOf(event);
      const id = shortcut && commandIdForShortcut(shortcut);
      if (!id || !registry.has(id)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      registry.request(id);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [paletteOpen, selectable, activeHit, registry]);

  const workspace = WORKSPACES.find((w) => w.id === layout.activeWorkspaceId) ?? WORKSPACES[0];
  const info = editorInfo;
  const slotRefs = useMemo(() => {
    const make = (key: keyof SlotNodes) => (node: HTMLDivElement | null) =>
      setSlots((prev) => (prev[key] === (node ?? detached[key]) ? prev : { ...prev, [key]: node ?? detached[key] }));
    return {
      catalog: make('catalog'), toolbar: make('toolbar'), board: make('board'),
      inspector: make('inspector'), status: make('status'),
    };
  }, [detached]);
  const editorSlots: PanelEditorSlots = slots;
  const moveActive = (id: string) => {
    const index = selectable.findIndex((hit) => hit.command.id === id);
    if (index >= 0) setActiveIndex(index);
  };

  return (
    <div className="shell-app">
      <PanelEditor initial={null} slots={editorSlots} />
      <TopBar
        title={info?.title ?? ''}
        dirty={Boolean(info?.dirty)}
        leftVisible={layout.leftDockVisible}
        rightVisible={layout.rightDockVisible}
        onNew={() => run('file.new')}
        onOpen={() => run('file.open')}
        onOpenDinproj={() => run('file.openDinproj')}
        onSave={() => run('file.save')}
        onSaveCopy={() => run('file.saveCopy')}
        onSaveDinproj={() => run('file.saveDinproj')}
        onSaveV2={() => run('file.saveV2')}
        onSearch={() => run('command.palette')}
        onToggleLeft={() => run('panel.toggleLeft')}
        onToggleRight={() => run('panel.toggleRight')}
        onResetLayout={() => run('panel.resetLayout')}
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
          onSelect={(kind, id) => selectObject(kind, id, 'tree')}
          onResize={(width) => patchLayout({ leftDockWidth: width })}
          onHide={() => run('panel.toggleLeft')}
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
          onHide={() => run('panel.toggleRight')}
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
      {paletteOpen && (
        <CommandPalette
          query={paletteQuery}
          groups={groups}
          activeId={activeHit?.command.id ?? null}
          onQuery={(value) => { setPaletteQuery(value); setActiveIndex(0); }}
          onMove={moveActive}
          onAccept={(id) => { run(id); closePalette(); }}
          onClose={closePalette}
        />
      )}
    </div>
  );
}
