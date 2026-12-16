import { useEffect, useMemo, useRef, useState } from 'react';
import { BottomArea } from './components/BottomArea.tsx';
import { CenterArea } from './components/CenterArea.tsx';
import { LeftDock, type LeftDockTab } from './components/LeftDock.tsx';
import { ModuleNav } from './components/ModuleNav.tsx';
import { RightDock } from './components/RightDock.tsx';
import { TopBar } from './components/TopBar.tsx';
import {
  DEMO_PROJECTS, WORKSPACES, demoDevices, initialDocuments,
  parseDemoDocuments, serializeDemoDocuments,
  type CatalogSample, type DemoDocument, type WorkspaceId,
} from './demo.ts';
import { createShellIntegration } from './integration.ts';
import {
  DEFAULT_SHELL_LAYOUT, PROFILE_STORAGE_KEY, normalizeLayout,
  parseProfile, serializeProfile, type ShellLayout,
} from './profile.ts';

function initialProfile(): ShellLayout {
  try {
    return parseProfile(localStorage.getItem(PROFILE_STORAGE_KEY)) ?? { ...DEFAULT_SHELL_LAYOUT };
  } catch {
    return { ...DEFAULT_SHELL_LAYOUT };
  }
}

function initialDocs(): DemoDocument[] {
  try {
    return parseDemoDocuments(localStorage.getItem('din-shell.demo.v1')) ?? initialDocuments();
  } catch {
    return initialDocuments();
  }
}

export function App() {
  const [layout, setLayout] = useState<ShellLayout>(initialProfile);
  const [documents, setDocuments] = useState<DemoDocument[]>(initialDocs);
  const [openIds, setOpenIds] = useState<string[]>(() => initialDocs()
    .filter((doc) => WORKSPACES.find((w) => w.id === doc.workspaceId)?.available)
    .map((doc) => doc.id));
  const [activeByWorkspace, setActiveByWorkspace] = useState<Record<string, string | null>>({});
  const [projectId, setProjectId] = useState(DEMO_PROJECTS[0].id);
  const [leftTab, setLeftTab] = useState<LeftDockTab>('tree');
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({ project: true });
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [selectedSample, setSelectedSample] = useState<CatalogSample | null>(null);
  const [zoom, setZoom] = useState(100);
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState('Синтетические данные оболочки');
  const previousDocks = useRef<{ left: boolean; right: boolean }>({ left: true, right: true });
  const integration = useMemo(() => createShellIntegration(), []);

  const patchLayout = (patch: Partial<ShellLayout>) =>
    setLayout((prev) => normalizeLayout({ ...prev, ...patch }));

  useEffect(() => {
    const unregister = integration.commands.register([
      { id: 'command.palette', title: 'Поиск и команды', hint: 'Ctrl+K' },
    ]);
    const unsubscribe = integration.commands.onRequest((id) => {
      if (id !== 'command.palette') return false;
      setStatus('Поиск и команды: точка подключения пакета E');
      return true;
    });
    return () => { unsubscribe(); unregister(); };
  }, [integration]);

  useEffect(() => {
    try { localStorage.setItem(PROFILE_STORAGE_KEY, serializeProfile(layout)); }
    catch { setStatus('Локальный профиль недоступен'); }
  }, [layout]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && layout.fullscreen) {
        patchLayout({ fullscreen: false, leftDockVisible: previousDocks.current.left, rightDockVisible: previousDocks.current.right });
        setStatus('Выход из полноэкранного режима, раскладка восстановлена');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [layout.fullscreen]);

  const workspace = WORKSPACES.find((w) => w.id === layout.activeWorkspaceId) ?? WORKSPACES[0];
  const openDocuments = documents.filter((doc) => workspace.id === doc.workspaceId && openIds.includes(doc.id));
  const activeTabId = activeByWorkspace[workspace.id] && openIds.includes(activeByWorkspace[workspace.id]!)
    ? activeByWorkspace[workspace.id]!
    : (openDocuments[0]?.id ?? null);
  const activeDocument = openDocuments.find((doc) => doc.id === activeTabId) ?? null;
  const selectedDocument = documents.find((doc) => demoDevices(doc).some((d) => d.id === selectedDeviceId)) ?? activeDocument;
  const selectedDevice = selectedDocument && selectedDeviceId
    ? demoDevices(selectedDocument).find((d) => d.id === selectedDeviceId) ?? null
    : null;
  const project = DEMO_PROJECTS.find((p) => p.id === projectId);

  const openDocument = (doc: DemoDocument) => {
    setOpenIds((ids) => ids.includes(doc.id) ? ids : [...ids, doc.id]);
    setActiveByWorkspace((prev) => ({ ...prev, [doc.workspaceId]: doc.id }));
    setSelectedDeviceId(null);
    setSelectedSample(null);
    patchLayout({ activeWorkspaceId: doc.workspaceId });
    setStatus(`Открыт документ ${doc.name}`);
  };

  const newDocument = () => {
    const host = workspace.available ? workspace.id : 'panel';
    const doc: DemoDocument = {
      id: `demo-new-${Date.now()}`,
      workspaceId: host,
      projectId,
      name: `Щит ${documents.filter((d) => d.workspaceId === host).length + 1}`,
      kind: 'Монтажная панель',
      deviceCount: 8,
    };
    setDocuments((docs) => [...docs, doc]);
    setOpenIds((ids) => [...ids, doc.id]);
    setActiveByWorkspace((prev) => ({ ...prev, [host]: doc.id }));
    patchLayout({ activeWorkspaceId: host });
    setDirty(true);
    setStatus(`Создан учебный документ ${doc.name}`);
  };

  const closeTab = (id: string) => {
    setOpenIds((ids) => ids.filter((item) => item !== id));
    const remaining = openDocuments.filter((item) => item.id !== id);
    setActiveByWorkspace((prev) => ({ ...prev, [workspace.id]: remaining[0]?.id ?? null }));
    setStatus('Документ закрыт');
  };

  const save = () => {
    try {
      localStorage.setItem('din-shell.demo.v1', serializeDemoDocuments(documents));
      localStorage.setItem(PROFILE_STORAGE_KEY, serializeProfile(layout));
      setDirty(false);
      setStatus('Учебные данные и раскладка сохранены локально');
    } catch {
      setStatus('Сохранение недоступно');
    }
  };

  const selectWorkspace = (id: WorkspaceId) => {
    const target = WORKSPACES.find((w) => w.id === id);
    if (!target) return;
    patchLayout({ activeWorkspaceId: id });
    setStatus(target.available ? `Рабочее пространство: ${target.title}` : `${target.title}: ${target.reason}`);
  };

  const toggleFullscreen = () => {
    if (layout.fullscreen) {
      patchLayout({ fullscreen: false, leftDockVisible: previousDocks.current.left, rightDockVisible: previousDocks.current.right });
      setStatus('Раскладка восстановлена');
    } else {
      previousDocks.current = { left: layout.leftDockVisible, right: layout.rightDockVisible };
      patchLayout({ fullscreen: true, leftDockVisible: false, rightDockVisible: false });
      setStatus('Полноэкранное рабочее пространство; Escape — выход');
    }
  };

  const resetLayout = () => {
    previousDocks.current = { left: DEFAULT_SHELL_LAYOUT.leftDockVisible, right: DEFAULT_SHELL_LAYOUT.rightDockVisible };
    patchLayout({ ...DEFAULT_SHELL_LAYOUT, activeWorkspaceId: workspace.id });
    setZoom(100);
    setStatus('Раскладка восстановлена по умолчанию');
  };

  return (
    <div className="shell-app">
      <TopBar
        projects={DEMO_PROJECTS}
        projectId={projectId}
        dirty={dirty}
        leftVisible={layout.leftDockVisible}
        rightVisible={layout.rightDockVisible}
        onProjectChange={(id) => {
          setProjectId(id);
          const first = documents.find((doc) => doc.projectId === id && openIds.includes(doc.id));
          if (first) setActiveByWorkspace((prev) => ({ ...prev, [first.workspaceId]: first.id }));
          setStatus(`Проект: ${DEMO_PROJECTS.find((p) => p.id === id)?.name}`);
        }}
        onSave={save}
        onSearch={() => {
          if (!integration.commands.request('command.palette')) setStatus('Реестр команд будет подключён в пакете E');
        }}
        onNewDocument={newDocument}
        onToggleLeft={() => patchLayout({ leftDockVisible: !layout.leftDockVisible })}
        onToggleRight={() => patchLayout({ rightDockVisible: !layout.rightDockVisible })}
        onResetLayout={resetLayout}
      />
      <main className="shell-body">
        <ModuleNav
          activeId={workspace.id}
          compact={layout.compactNav}
          onSelect={selectWorkspace}
          onToggleCompact={() => patchLayout({ compactNav: !layout.compactNav })}
        />
        {layout.leftDockVisible && (
          <LeftDock
            tab={leftTab}
            width={layout.leftDockWidth}
            projects={DEMO_PROJECTS}
            projectId={projectId}
            documents={documents.filter((doc) => doc.projectId === projectId)}
            activeTabId={activeTabId}
            selectedDeviceId={selectedDeviceId}
            expanded={expanded}
            search={search}
            onTabChange={setLeftTab}
            onSearchChange={setSearch}
            onToggleExpanded={(key, open) => setExpanded((prev) => ({ ...prev, [key]: open }))}
            onOpenDocument={openDocument}
            onSelectDevice={(id, doc) => {
              setSelectedDeviceId(id);
              setSelectedSample(null);
              if (!openIds.includes(doc.id)) setOpenIds((ids) => [...ids, doc.id]);
              setActiveByWorkspace((prev) => ({ ...prev, [doc.workspaceId]: doc.id }));
              patchLayout({ activeWorkspaceId: doc.workspaceId });
              setStatus(`Выбран объект ${demoDevices(doc).find((d) => d.id === id)?.ref ?? id}`);
            }}
            onSelectSample={(sample) => { setSelectedSample(sample); setSelectedDeviceId(null); setLeftTab('catalog'); setStatus(`Образец каталога: ${sample.name}`); }}
            onResize={(width) => patchLayout({ leftDockWidth: width })}
            onHide={() => patchLayout({ leftDockVisible: false })}
          />
        )}
        <CenterArea
          workspace={workspace}
          documents={openDocuments}
          activeTabId={activeTabId}
          selectedDeviceId={selectedDeviceId}
          zoom={zoom}
          fullscreen={layout.fullscreen}
          onActivateTab={(id) => {
            setActiveByWorkspace((prev) => ({ ...prev, [workspace.id]: id }));
            setSelectedDeviceId(null);
          }}
          onCloseTab={closeTab}
          onSelectDevice={(id) => { setSelectedDeviceId(id); setSelectedSample(null); setStatus('Выбран объект на листе'); }}
          onZoom={(delta) => setZoom((z) => Math.min(180, Math.max(50, z + delta)))}
          onZoomReset={() => setZoom(100)}
          onToggleFullscreen={toggleFullscreen}
        />
        {layout.rightDockVisible && (
          <RightDock
            width={layout.rightDockWidth}
            project={project}
            document={selectedDocument}
            device={selectedDevice}
            sample={selectedSample}
            onResize={(width) => patchLayout({ rightDockWidth: width })}
            onHide={() => patchLayout({ rightDockVisible: false })}
          />
        )}
      </main>
      <BottomArea
        visible={layout.problemsVisible}
        height={layout.problemsHeight}
        status={status}
        projectName={project?.name ?? '—'}
        documentName={activeDocument?.name ?? ''}
        selection={selectedDevice?.ref ?? ''}
        zoom={zoom}
        dirty={dirty}
        onToggle={() => patchLayout({ problemsVisible: !layout.problemsVisible })}
        onResize={(height) => patchLayout({ problemsHeight: height })}
      />
    </div>
  );
}
