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
  deviceModel, getModel, projectMounts, wireIndex, wireKindName, endpointName, type Project,
} from '../model.ts';
import { libraryEquipmentCandidates, sharedCatalogReader } from '../library';
import { buildDefinitions, type CommandActions } from './commands/definitions.ts';
import { commandIdForShortcut, routeKey, shortcutOf } from './commands/hotkeys.ts';
import { createCommandRegistry } from './commands/registry.ts';
import { groupHits, searchCommands } from './commands/search.ts';
import type { CommandDefinition, EquipmentCandidate, ObjectCandidate } from './commands/types.ts';
import { DeviceDrawing } from '../Board.tsx';
import { Cable, SquareStack } from 'lucide-react';
import { BottomArea } from './components/BottomArea.tsx';
import { CenterArea } from './components/CenterArea.tsx';
import { CommandPalette } from './components/CommandPalette.tsx';
import { LeftDock, type LeftDockTab } from './components/LeftDock.tsx';
import { ModuleNav } from './components/ModuleNav.tsx';
import { RightDock } from './components/RightDock.tsx';
import { TopBar } from './components/TopBar.tsx';
import { WorkspaceTooltip } from './components/WorkspaceTooltip.tsx';
import type { WorkspaceId } from './demo.ts';
import { createShellIntegration } from './integration.ts';
import {
  DEFAULT_SHELL_LAYOUT, PROFILE_STORAGE_KEY, normalizeLayout,
  parseProfile, serializeProfile, type ShellLayout,
} from './profile.ts';

const SHELL_PROJECT = projectId('shell-project');
const PANEL_DOCUMENT = documentId('panel');
/** Порог выдвижных панелей совпадает с медиаправилами tokens.css / shell.css (H-02). */
const NARROW_QUERY = '(max-width: 1279px)';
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

/** Проекция единой библиотеки: копии SKU и второй store не создаются.
 *  Фильтр панели оборудования применяется к тому же каталогу редактора. */
const EQUIPMENT_CANDIDATES: readonly EquipmentCandidate[] = libraryEquipmentCandidates();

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

function previewResult(target: CommandDefinition['preview'], project: Project | undefined) {
  if (!target) return null;
  if (target.kind === 'wire') {
    const wire = project?.wires.find((item) => item.id === target.id);
    if (!wire || !project) return null;
    return <><Cable size={24} /><strong>Провод {wireIndex(project.wires, wire)}</strong>
      <span>{wireKindName(wire)} · {wire.section} мм²</span>
      <span>{endpointName(project.devices, wire.from)} → {endpointName(project.devices, wire.to)}</span></>;
  }
  if (target.kind === 'mount') {
    const mount = project && projectMounts(project).find((item) => item.id === target.id);
    return mount ? <><SquareStack size={24} /><strong>{mount.name}</strong><span>{mount.width} × {mount.height} мм</span></> : null;
  }
  const device = target.kind === 'device' ? project?.devices.find((item) => item.id === target.id) : undefined;
  const model = device ? deviceModel(device) : target.kind === 'equipment' ? getModel(target.id) : undefined;
  if (!model) return null;
  return <><div className="cmd-artwork"><svg viewBox={`0 0 ${model.width} ${model.height}`} aria-hidden="true">
    <DeviceDrawing model={model} />
  </svg></div><strong>{device?.label || model.name}</strong>
    {device?.label && <span>{model.name}</span>}
    {model.code && <span>{model.code}</span>}
    {device?.notes && <span>{device.notes}</span>}
    <span>{model.width} × {model.height} мм</span></>;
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
  const [docksSwapped, setDocksSwapped] = useState(false);
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({ 'project:active': true });
  const [adapterReady, setAdapterReady] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const previousDocks = useRef<{ left: boolean; right: boolean }>({ left: true, right: true });
  const focusStartedNarrow = useRef(false);
  // Настройки доков до перехода в узкий режим: возвращаются при расширении окна.
  const dockPreferences = useRef<{ left: boolean; right: boolean }>({ left: true, right: true });
  const narrowRef = useRef(false);
  const mountedRef = useRef(false);
  const paletteReturnFocus = useRef<HTMLElement | null>(null);
  const paletteDialog = useRef<HTMLDialogElement>(null);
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
    if (!current) return false;
    const ref: ObjectRef = {
      projectId: SHELL_PROJECT, documentId: PANEL_DOCUMENT,
      kind, localId: existingLocalId(id),
    };
    pendingSelection.current = `${kind}:${id}`;
    if (origin !== 'canvas') focusObject(kind, id);
    void adapter.select({ document: documentRef(generation(current.generation)), ref, origin });
    return true;
  }
  function openPalette() {
    paletteReturnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setPaletteOpen(true);
  }
  function closePalette(commandId?: string) {
    const dialog = paletteDialog.current;
    if (!dialog?.open || dialog.dataset.closing === 'true') return;
    dialog.dataset.closing = 'true';

    const finish = () => {
      dialog.close();
      setPaletteOpen(false);
      const previous = paletteReturnFocus.current;
      paletteReturnFocus.current = null;
      if (commandId) run(commandId);
      if (previous?.isConnected) requestAnimationFrame(() => {
        if (!document.querySelector('dialog[open], [role="dialog"], .overlay')) previous.focus();
      });
    };

    const animations = dialog.getAnimations();
    if (!animations.length) finish();
    else void Promise.allSettled(animations.map(animation => animation.finished)).then(finish);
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
      const { left, right } = previousDocks.current;
      const changedBreakpoint = focusStartedNarrow.current !== narrowRef.current;
      const restored = changedBreakpoint
        ? narrowRef.current ? { left: false, right: false } : dockPreferences.current
        : { left, right };
      patchLayout({
        fullscreen: false,
        leftDockVisible: restored.left,
        rightDockVisible: restored.right,
      });
    } else {
      previousDocks.current = { left: current.leftDockVisible, right: current.rightDockVisible };
      focusStartedNarrow.current = narrowRef.current;
      patchLayout({ fullscreen: true, leftDockVisible: false, rightDockVisible: false });
    }
    return true;
  }
  function toggleDensity() {
    patchLayout({ density: layoutRef.current.density === 'compact' ? 'comfortable' : 'compact' });
    return true;
  }
  /** Кнопка вызова панели в шапке — точка возврата фокуса после закрытия дока. */
  function focusDockToggle(side: 'left' | 'right') {
    const button = document.getElementById(side === 'left' ? 'shell-toggle-left' : 'shell-toggle-right');
    if (button instanceof HTMLElement) requestAnimationFrame(() => button.focus());
  }
  /**
   * Переключение дока. На узком экране доки — выдвижные панели: открывается
   * только одна, а закрытие (кнопка, команда, Escape) возвращает фокус кнопке
   * вызова, чтобы клавиатурный пользователь не терял точку возврата (H-02).
   */
  function toggleDock(side: 'left' | 'right') {
    const key = side === 'left' ? 'leftDockVisible' : 'rightDockVisible';
    const nextVisible = !layoutRef.current[key];
    const dock = document.querySelector(side === 'left' ? '.shell-left' : '.shell-right');
    const hadFocusInside = dock instanceof HTMLElement && dock.contains(document.activeElement);
    const patch: Partial<ShellLayout> = { [key]: nextVisible, fullscreen: false };
    if (nextVisible && narrowRef.current) {
      if (side === 'left') patch.rightDockVisible = false;
      else patch.leftDockVisible = false;
    }
    patchLayout(patch);
    if (!nextVisible && (hadFocusInside || narrowRef.current)) focusDockToggle(side);
    return true;
  }
  function resetLayout() {
    setDocksSwapped(false);
    previousDocks.current = { left: DEFAULT_SHELL_LAYOUT.leftDockVisible, right: DEFAULT_SHELL_LAYOUT.rightDockVisible };
    patchLayout({
      ...DEFAULT_SHELL_LAYOUT,
      leftDockVisible: !narrowRef.current,
      rightDockVisible: !narrowRef.current,
    });
    resetZoom();
    return true;
  }

  const actions: CommandActions = {
    file: {
      newProject: () => { const handle = getEditorHandle(); if (!handle) return false; handle.newProject(); return true; },
      open: () => { const handle = getEditorHandle(); if (!handle) return false; handle.openProject(); return true; },
      save: () => { const handle = getEditorHandle(); if (!handle) return false; handle.save(); return true; },
      saveCopy: () => { const handle = getEditorHandle(); if (!handle) return false; handle.save(true); return true; },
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
    selection: { focus: (kind, id) => selectObject(kind, id, 'command') },
    view: {
      zoomIn: () => changeZoom(10), zoomOut: () => changeZoom(-10),
      reset: resetZoom, fit: () => runEditor('fit'),
    },
    panels: {
      toggleLeft: () => toggleDock('left'),
      toggleRight: () => toggleDock('right'),
      toggleFullscreen,
      toggleProblems: () => { patchLayout({ problemsVisible: !layoutRef.current.problemsVisible }); return true; },
      toggleDensity,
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

  // ALPHA8-UX-H-FIX (H-01): плотность обязана менять интерфейс, поэтому атрибут
  // дублируется на корне документа. Правило [data-density=comfortable] в
  // tokens.css матчит и :root, и .shell-app, а порталы редактора наследуют
  // переменные от корня.
  useEffect(() => {
    document.documentElement.dataset.density = layout.density;
  }, [layout.density]);

  // ALPHA8-UX-H-FIX (H-02): на узком экране доки — выдвижные панели. При входе
  // в узкий режим полотно освобождается, выбранные пользователем настройки
  // запоминаются и возвращаются при расширении окна.
  useEffect(() => {
    const query = window.matchMedia(NARROW_QUERY);
    const apply = (narrow: boolean) => {
      document.documentElement.dataset.narrow = narrow ? 'true' : 'false';
      if (narrow === narrowRef.current) return;
      narrowRef.current = narrow;
      if (layoutRef.current.fullscreen) return;
      if (narrow) {
        dockPreferences.current = {
          left: layoutRef.current.leftDockVisible,
          right: layoutRef.current.rightDockVisible,
        };
        patchLayout({ leftDockVisible: false, rightDockVisible: false });
      } else {
        patchLayout({
          leftDockVisible: dockPreferences.current.left,
          rightDockVisible: dockPreferences.current.right,
        });
      }
    };
    apply(query.matches);
    const onChange = (event: MediaQueryListEvent) => apply(event.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  const host = useMemo<AdapterHost>(() => ({
    contractVersion: ADAPTER_CONTRACT_VERSION,
    catalog: sharedCatalogReader(),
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

  const hits = useMemo(() => paletteOpen ? searchCommands(definitions, paletteQuery) : [], [definitions, paletteQuery, paletteOpen]);
  const groups = useMemo(() => groupHits(hits), [hits]);
  const selectable = useMemo(() => groups.flatMap((group) => group.items.filter((command) => command.enabled)), [groups]);
  const activeHit = selectable[Math.min(activeIndex, Math.max(0, selectable.length - 1))] ?? null;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (paletteOpen && paletteDialog.current?.dataset.closing === 'true') {
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      if (paletteOpen && event.key === 'Enter' && event.target instanceof HTMLButtonElement
        && event.target.closest('.cmd-search')) return;
      // Палитра — поддерживаемый диалог оболочки; остальные модалки принадлежат
      // редактору и перехватывают клавиши сами.
      const modalOpen = !paletteOpen && Boolean(document.querySelector(
        '[role="dialog"], dialog[open], .overlay, .file-menu[open], .workbench-tool-menu:popover-open',
      ));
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
        closePalette(activeHit?.id);
        return;
      }
      if (route === 'close') {
        event.preventDefault();
        event.stopImmediatePropagation();
        closePalette();
        return;
      }
      if (route === 'escape') {
        if (modalOpen || (event.target instanceof Element && event.target.closest('.tree-rename'))) return;
        if (layoutRef.current.fullscreen) {
          event.preventDefault();
          event.stopImmediatePropagation();
          toggleFullscreen();
          return;
        }
        // Выдвижная панель узкого экрана закрывается Escape с возвратом фокуса.
        if (narrowRef.current && (layoutRef.current.leftDockVisible || layoutRef.current.rightDockVisible)) {
          event.preventDefault();
          event.stopImmediatePropagation();
          if (layoutRef.current.rightDockVisible) actionsRef.current?.panels.toggleRight();
          else actionsRef.current?.panels.toggleLeft();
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

  const info = editorInfo;
  const projectTitle = info?.tree.find((node) => node.kind === 'project')?.label ?? info?.title ?? '';
  function showWorkspace(id: WorkspaceId) {
    const catalog = id === 'catalog';
    setLeftTab(catalog ? 'catalog' : 'tree');
    if (catalog && !layoutRef.current.leftDockVisible) toggleDock('left');
  }
  const slotRefs = useMemo(() => {
    const make = (key: keyof SlotNodes) => (node: HTMLDivElement | null) =>
      setSlots((prev) => (prev[key] === (node ?? detached[key]) ? prev : { ...prev, [key]: node ?? detached[key] }));
    return {
      catalog: make('catalog'), toolbar: make('toolbar'), board: make('board'),
      inspector: make('inspector'), status: make('status'),
    };
  }, [detached]);
  const editorSlots: PanelEditorSlots = useMemo(() => ({
    ...slots, docksSwapped, swapDocks: () => setDocksSwapped((value) => !value),
  }), [slots, docksSwapped]);
  const moveActive = (id: string) => {
    const index = selectable.findIndex((command) => command.id === id);
    if (index >= 0) setActiveIndex(index);
  };

  return (
    <div className="shell-app" data-density={layout.density} data-focus={layout.fullscreen}>
      <WorkspaceTooltip />
      <PanelEditor initial={null} slots={editorSlots} />
      <TopBar
        title={projectTitle}
        dirty={Boolean(info?.dirty)}
        warningCount={info?.warnings.length ?? 0}
        warningsVisible={layout.problemsVisible}
        onToggleWarnings={() => run('panel.toggleProblems')}
        leftVisible={layout.leftDockVisible}
        rightVisible={layout.rightDockVisible}
        onNew={() => run('file.new')}
        onOpen={() => run('file.open')}
        onSave={() => run('file.save')}
        onSaveCopy={() => run('file.saveCopy')}
        onSearch={() => run('command.palette')}
        onToggleLeft={() => run('panel.toggleLeft')}
        onToggleRight={() => run('panel.toggleRight')}
        onResetLayout={() => run('panel.resetLayout')}
      />
      <main className="shell-body" data-swapped={docksSwapped}>
        <ModuleNav
          activeId={layout.leftDockVisible && leftTab === 'catalog' ? 'catalog' : 'panel'}
          compact={layout.compactNav}
          onSelect={showWorkspace}
          onToggleCompact={() => patchLayout({ compactNav: !layout.compactNav })}
        />
        <LeftDock
          tab={leftTab}
          width={layout.leftDockWidth}
          swapped={docksSwapped}
          tree={info?.tree ?? []}
          selectedId={info?.selection.id ?? null}
          activeDocumentId={info?.activeDocumentId ?? null}
          structureEnabled={Boolean(info?.structureEnabled)}
          expanded={expanded}
          search={search}
          catalogSlot={slotRefs.catalog}
          onTabChange={setLeftTab}
          onSearchChange={setSearch}
          onToggleExpanded={(key, open) => setExpanded((prev) => ({ ...prev, [key]: open }))}
          onSelect={(kind, id) => selectObject(kind, id, 'tree')}
          onSelectDocument={(id) => getEditorHandle()?.selectDocument(id)}
          onCreateBuilding={() => getEditorHandle()?.createBuilding()}
          onCreateBoard={(buildingId) => getEditorHandle()?.createBoard(buildingId)}
          onRenameDocument={(id, title) => getEditorHandle()?.renameDocument(id, title)}
          onDeleteDocument={(id) => getEditorHandle()?.deleteDocument(id)}
          onResize={(width) => patchLayout({ leftDockWidth: width })}
          onHide={() => run('panel.toggleLeft')}
          hidden={!layout.leftDockVisible}
        />
        <CenterArea
          title={info?.title ?? ''}
          fullscreen={layout.fullscreen}
          zoom={info?.view.zoom ?? 1}
          onSlot={slotRefs.board}
          onToolbarSlot={slotRefs.toolbar}
          onZoom={changeZoom}
          onZoomReset={resetZoom}
          onFit={() => runEditor('fit')}
          onToggleFullscreen={toggleFullscreen}
        />
        <RightDock
          width={layout.rightDockWidth}
          swapped={docksSwapped}
          title={info?.title ?? ''}
          selection={info?.selection.label ?? ''}
          inspectorSlot={slotRefs.inspector}
          onResize={(width) => patchLayout({ rightDockWidth: width })}
          onHide={() => run('panel.toggleRight')}
          onSpecification={() => run('view.specification')}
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
        warnings={info?.warnings ?? []}
        onToggle={() => patchLayout({ problemsVisible: !layout.problemsVisible })}
        onResize={(height) => patchLayout({ problemsHeight: height })}
      />
      {paletteOpen && (
        <CommandPalette
          dialog={paletteDialog}
          query={paletteQuery}
          groups={groups}
          activeId={activeHit?.id ?? null}
          preview={previewResult(activeHit?.preview, getEditorHandle()?.getProject())}
          onQuery={(value) => { setPaletteQuery(value); setActiveIndex(0); }}
          onMove={moveActive}
          onAccept={closePalette}
          onClose={closePalette}
        />
      )}
    </div>
  );
}
