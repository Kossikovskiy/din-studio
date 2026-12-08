import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { App as IfcApp } from './ifc/app.mjs';
import { getSession, setElectrical } from './session';
import type { ElectricalData } from './session';

export interface IfcSnapshot {
  electrical: ElectricalData | null;
  ifcBytes: Uint8Array | null;
  ifcName: string | null;
}

export interface IfcWorkspaceHandle {
  getSnapshot: () => IfcSnapshot;
}

interface IfcAppInstance {
  getElectricalData(): ElectricalData;
  getIfcSource(): { bytes: Uint8Array; name: string } | null;
  loadModelBytes(bytes: Uint8Array, fileName: string): Promise<boolean>;
  loadElectrical(data: unknown): unknown;
  dispose(): void;
}

// Статическая разметка IFC-рабочего пространства. Данные из файлов сюда не
// попадают (вся динамика строится через textContent в app.mjs).
const IFC_HTML = `
<header id="topbar">
  <div class="brand">DIN&nbsp;Studio · IFC&nbsp;3D&nbsp;<span class="tag">Alpha&nbsp;5</span></div>
  <div id="model-info" class="model-info">инициализация…</div>
  <div class="spacer"></div>
  <button id="btn-open">Открыть IFC…</button>
  <button id="btn-export">Экспорт JSON</button>
  <button id="btn-import">Импорт JSON</button>
  <input id="file-input" type="file" accept=".ifc,application/octet-stream" hidden />
  <input id="json-input" type="file" accept=".json,application/json" hidden />
</header>
<div id="status">Загрузка…</div>
<main>
  <aside id="left">
    <section><h3>Этажи</h3><div id="storeys" class="storeys"></div></section>
    <section><h3>Вид</h3><div class="btnrow">
      <button id="btn-persp" class="active">Перспектива</button>
      <button id="btn-ortho">Ортография</button>
      <button id="btn-top">Сверху</button>
      <button id="btn-iso">Изометрия</button>
      <button id="btn-fit">Вписать</button>
      <button id="btn-rooms">Помещения: скрыть</button>
    </div></section>
    <section><h3>Элементы модели</h3><div id="categories" class="categories"></div></section>
  </aside>
  <div id="stage">
    <div id="canvas"></div>
    <div id="hud" class="hud">—</div>
    <div id="selection-card" class="card hidden"></div>
  </div>
  <aside id="right">
    <section><h3>Инструменты</h3><div id="tools" class="tools"></div>
      <label class="height-label">Высота от пола, мм<input id="height-input" type="number" value="300" step="50" /></label>
      <div class="hint">Выберите инструмент и кликните по стене/перекрытию.</div>
    </section>
    <section><h3>Электроточки</h3><div id="points-list" class="list"></div>
      <div class="btnrow"><button id="btn-build">Построить трассы</button><button id="btn-del">Удалить</button></div>
    </section>
    <section><h3>Спецификация</h3><div id="spec"></div>
      <button id="btn-dinproj" class="wide">Структура DINPROJ-фрагмента</button>
    </section>
  </aside>
</main>`;

const IfcWorkspace = forwardRef<IfcWorkspaceHandle>(function IfcWorkspace(_props, ref) {
  const hostRef = useRef<HTMLDivElement>(null);
  const appRef = useRef<IfcAppInstance | null>(null);

  useImperativeHandle(ref, () => ({
    getSnapshot: () => {
      const app = appRef.current;
      const src = app?.getIfcSource?.() ?? null;
      return {
        electrical: app?.getElectricalData?.() ?? null,
        ifcBytes: src?.bytes ?? null,
        ifcName: src?.name ?? null,
      };
    },
  }), []);

  useEffect(() => {
    let cancelled = false;
    const host = hostRef.current;
    if (!host) return;

    host.innerHTML = IFC_HTML;
    const app = new IfcApp() as unknown as IfcAppInstance;
    appRef.current = app;

    const session = getSession();
    if (session.ifcBytes) {
      void (async () => {
        const ok = await app.loadModelBytes(session.ifcBytes as Uint8Array, session.ifcName || 'model.ifc');
        if (ok && session.electrical) {
          try { app.loadElectrical(session.electrical); } catch { /* импорт валидируется в app.mjs */ }
        }
      })();
    }

    return () => {
      cancelled = true;
      const current = appRef.current;
      if (current) {
        try {
          const src = current.getIfcSource?.() ?? null;
          setElectrical(current.getElectricalData?.() ?? null, src?.bytes ?? null, src?.name ?? null);
        } catch { /* игнорируем ошибки финализации */ }
        try { current.dispose(); } catch { /* ignore */ }
      }
      appRef.current = null;
      if (hostRef.current) hostRef.current.innerHTML = '';
    };
  }, []);

  return <div id="ifc-app" className="ifc-workspace" ref={hostRef} />;
});

export default IfcWorkspace;
