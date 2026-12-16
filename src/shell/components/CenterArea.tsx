import { Lock, Maximize, Minimize, Minus, Plus } from 'lucide-react';
import { demoDevices, type DemoDocument, type WorkspaceInfo } from '../demo.ts';

interface CenterAreaProps {
  readonly workspace: WorkspaceInfo;
  readonly documents: readonly DemoDocument[];
  readonly activeTabId: string | null;
  readonly selectedDeviceId: string | null;
  readonly zoom: number;
  readonly fullscreen: boolean;
  readonly onActivateTab: (id: string) => void;
  readonly onCloseTab: (id: string) => void;
  readonly onSelectDevice: (id: string) => void;
  readonly onZoom: (delta: number) => void;
  readonly onZoomReset: () => void;
  readonly onToggleFullscreen: () => void;
}

export function CenterArea({
  workspace, documents, activeTabId, selectedDeviceId, zoom, fullscreen,
  onActivateTab, onCloseTab, onSelectDevice, onZoom, onZoomReset, onToggleFullscreen,
}: CenterAreaProps) {
  const doc = documents.find((d) => d.id === activeTabId) ?? null;
  const devices = doc ? demoDevices(doc) : [];
  const rails = Array.from(new Set(devices.map((d) => d.rail)));

  return (
    <section className="shell-center" aria-label="Рабочая область">
      <div className="shell-tabs" role="tablist" aria-label="Открытые документы">
        {documents.map((item) => (
          <div key={item.id} className={`document-tab${item.id === activeTabId ? ' active' : ''}`}>
            <button type="button" role="tab" aria-selected={item.id === activeTabId} onClick={() => onActivateTab(item.id)}>{item.name}</button>
            <button type="button" className="tab-close" aria-label={`Закрыть ${item.name}`} onClick={() => onCloseTab(item.id)}>×</button>
          </div>
        ))}
      </div>
      <div className="shell-toolbar" role="toolbar" aria-label="Инструменты рабочего пространства">
        <strong className="workspace-title">{workspace.title}</strong>
        <span className="grow" />
        <button type="button" aria-label="Уменьшить масштаб" onClick={() => onZoom(-10)}><Minus size={16} /></button>
        <button type="button" className="zoom-value" aria-label="Сбросить масштаб до 100%" onClick={onZoomReset}>{zoom}%</button>
        <button type="button" aria-label="Увеличить масштаб" onClick={() => onZoom(10)}><Plus size={16} /></button>
        <button type="button" aria-pressed={fullscreen} onClick={onToggleFullscreen}>
          {fullscreen ? <Minimize size={16} /> : <Maximize size={16} />}
          {fullscreen ? 'Выйти из полноэкранного' : 'Полноэкранное пространство'}
        </button>
      </div>
      <div className="workspace-container" role="main" aria-label={`Содержимое: ${workspace.title}`}>
        {!workspace.available ? (
          <div className="state-panel" role="status">
            <Lock size={28} strokeWidth={1.5} aria-hidden="true" />
            <h2>{workspace.title} недоступен</h2>
            <p>{workspace.reason ?? 'Модуль будет подключён в последующих пакетах.'}</p>
            <p className="empty-note">Другие модули и файл остаются доступными.</p>
          </div>
        ) : !doc ? (
          <div className="state-panel" role="status">
            <h2>Пустое рабочее пространство</h2>
            <p>Откройте документ из дерева проекта или создайте учебный документ в меню «Файл».</p>
          </div>
        ) : workspace.id === 'panel' ? (
          <div className="demo-board" style={{ zoom: zoom / 100 }}>
            <div className="board-head"><strong>{doc.name}</strong><span>{doc.kind} · {devices.length} аппаратов</span></div>
            {rails.map((rail) => (
              <div className="board-rail" key={rail}>
                <span className="rail-label">Рейка {rail}</span>
                <div className="rail-items">
                  {devices.filter((d) => d.rail === rail).map((device) => (
                    <button
                      type="button"
                      key={device.id}
                      className={`demo-device${device.id === selectedDeviceId ? ' selected' : ''}`}
                      aria-label={`${device.ref} · ${device.type}`}
                      onClick={() => onSelectDevice(device.id)}
                    >
                      <span className="device-ref">{device.ref}</span>
                      <span className="device-type">{device.type.split(' ')[1] ?? device.type}</span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
            <p className="demo-note">Синтетические данные. Действующий редактор подключается через контракт пакета B в пакете D.</p>
          </div>
        ) : (
          <div className="demo-list">
            <h2>{doc.name}</h2>
            <p>{doc.kind} · демонстрационные данные оболочки.</p>
            <ul>
              {documents.filter((item) => item.workspaceId === workspace.id).map((item) => (
                <li key={item.id}>{item.name} — {item.kind}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
