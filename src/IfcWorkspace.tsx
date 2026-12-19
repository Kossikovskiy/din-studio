import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { App as IfcApp } from './ifc/app.mjs';
import { getSession, isCurrentGeneration, setElectrical } from './session';
import type { ElectricalData } from './session';
import './ifc/styles.css';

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
<header id="topbar" class="ifc-topbar">
  <button id="btn-collapse-left" class="icon" type="button" title="Свернуть/развернуть дерево модели">☰</button>
  <button id="btn-open" class="primary" type="button">Открыть IFC…</button>
  <div class="model-title-wrap">
    <div id="model-title" class="model-title">Модель не загружена</div>
    <div class="model-sub">IFC · ортоплан · электроточки · кабели</div>
  </div>
  <div class="spacer"></div>
  <div class="view-group" role="group" aria-label="Вид">
    <button id="btn-iso" type="button" title="Изометрия (Home)">ISO</button>
    <button id="btn-plan" type="button" title="Ортографический план этажа (P)">План</button>
    <button id="btn-top" type="button" title="Вид сверху">Сверху</button>
    <button id="btn-fit" type="button" title="Вписать модель">Вписать</button>
    <button id="btn-home" type="button" title="Сбросить вид (Home)">Home</button>
  </div>
  <div class="io-group">
    <button id="btn-export" type="button" title="Экспорт электроточек в JSON">JSON</button>
    <button id="btn-import" type="button" title="Импорт электроточек из JSON">Импорт</button>
  </div>
  <button id="btn-help" class="icon" type="button" title="Подсказка управления (H)">?</button>
  <button id="btn-tech" type="button" title="Технические сведения">Тех.</button>
  <button id="btn-collapse-right" class="icon" type="button" title="Свернуть/развернуть свойства">⟩</button>
  <input id="file-input" type="file" accept=".ifc,application/octet-stream" hidden />
  <input id="json-input" type="file" accept=".json,application/json" hidden />
</header>
<div class="ifc-body">
  <aside id="left" class="ifc-left">
    <div class="panel-head"><span>Модель</span><span class="panel-hint">IFC</span></div>
    <div class="panel-scroll">
      <section class="panel-section">
        <h3>Этажи</h3>
        <div id="storeys" class="storeys"></div>
      </section>
      <section class="panel-section">
        <h3>Категории <span class="panel-hint">видимость</span></h3>
        <div id="categories" class="categories"></div>
      </section>
      <section class="panel-section">
        <h3>Электроточки <span id="points-count" class="panel-hint"></span></h3>
        <div id="points-list" class="list"></div>
        <div class="btnrow">
          <button id="btn-build" type="button">Авторасчёт кабелей</button>
          <button id="btn-del" type="button">Удалить</button>
        </div>
      </section>
      <section class="panel-section">
        <h3>Спецификация</h3>
        <div id="spec"></div>
        <button id="btn-dinproj" class="wide" type="button">Структура DINPROJ-фрагмента</button>
        <div id="dinproj-out" class="dinproj-out"></div>
      </section>
    </div>
  </aside>
  <main id="stage" class="ifc-stage">
    <div id="canvas" class="ifc-canvas"></div>
    <div id="tools" class="tools" role="toolbar" aria-label="Инструменты IFC"></div>
    <div id="empty" class="ifc-empty">
      <div class="empty-card">
        <b>Модель не загружена</b>
        <span>Откройте IFC-файл или восстановите проект из сессии.</span>
        <button id="btn-open-empty" class="primary" type="button">Открыть IFC…</button>
      </div>
    </div>
    <div class="viewbar">
      <button id="btn-persp" class="active" type="button" title="Перспективная камера">Перспектива</button>
      <button id="btn-ortho" type="button" title="Ортографическая камера">Ортография</button>
      <button id="btn-rooms" type="button">Помещения: скрыть</button>
    </div>
    <div id="tool-panel" class="tool-panel hidden">
      <div class="tool-panel-title">Параметры инструмента</div>
      <div id="height-row" class="field-row">
        <label for="height-input">Высота от пола, мм</label>
        <input id="height-input" type="number" value="300" step="50" min="-100000" max="100000" />
      </div>
      <div id="corner-row" class="field-row hidden">
        <label for="corner-distance-input">Отступ до угла, мм</label>
        <input id="corner-distance-input" type="number" value="" step="50" min="0" max="100000" />
      </div>
      <div id="cable-actions" class="hidden">
        <div class="hint">Кликните две точки — кабель пройдёт ортогонально на высоте трасс. «Авторасчёт» проложит все связи.</div>
        <div class="field-row">
          <label for="cable-height-input">Высота трассы, мм</label>
          <input id="cable-height-input" type="number" value="2300" step="50" min="0" max="100000" />
        </div>
        <div class="field-row">
          <label for="cable-slack-input">Запас, %</label>
          <input id="cable-slack-input" type="number" value="10" step="1" min="0" max="100" />
        </div>
        <button id="btn-cable-build" class="wide" type="button">Авторасчёт всех кабелей</button>
      </div>
      <div id="measure-help" class="hint hidden">Кликните две точки на поверхности. Esc — сбросить измерение.</div>
      <div id="placement-hint" class="hint">Зелёная подсветка — поверхность подходит для установки, красная — нет.</div>
    </div>
    <div id="hud" class="hud">—</div>
    <div class="nav-hint" aria-hidden="true">
      <b>Навигация</b>
      <span>ЛКМ — орбита</span>
      <span>ПКМ — панорама</span>
      <span>ПКМ + WASD — движение</span>
      <span>ПКМ + Q/E — вверх/вниз</span>
      <span>Shift — ускорение</span>
      <span>Колесо — зум к курсору</span>
      <span>F — фокус</span>
      <span>Home — сброс</span>
      <span>Esc — отмена</span>
      <span>P — план</span>
    </div>
  </main>
  <aside id="right" class="ifc-right">
    <div class="panel-head"><span>Свойства</span><span class="panel-hint">выбор</span></div>
    <div class="panel-scroll">
      <section class="panel-section">
        <h3>Выбранный объект</h3>
        <div id="selection-card" class="card hidden"></div>
      </section>
      <section class="panel-section">
        <h3>Модель</h3>
        <div id="model-info" class="model-info">инициализация…</div>
      </section>
      <section class="panel-section">
        <h3>Кабели</h3>
        <div id="cable-summary" class="cable-summary">—</div>
      </section>
    </div>
  </aside>
</div>
<footer class="ifc-statusbar">
  <span id="status-model">Модель: —</span>
  <span id="status-storey">Этаж: все</span>
  <span id="status-coords">X — · Y — · Z —</span>
  <span id="status-triangles">— тр.</span>
  <span id="status-fps">FPS —</span>
  <span id="status" role="status">Загрузка…</span>
  <button id="btn-tech-status" type="button" title="Технические сведения">Тех. сведения</button>
</footer>
<div id="tech-panel" class="tech-panel hidden">
  <div class="tech-head"><b>Технические сведения</b><button id="btn-tech-close" class="icon" type="button" title="Закрыть">×</button></div>
  <div id="tech-content" class="tech-content"></div>
</div>
<div id="help-panel" class="help-panel hidden">
  <div class="tech-head"><b>Управление</b><button id="btn-help-close" class="icon" type="button" title="Закрыть">×</button></div>
  <table class="help-table">
    <tr><th>ЛКМ</th><td>орбита (в режиме выбора) / размещение или выбор (в режиме инструмента)</td></tr>
    <tr><th>СКМ</th><td>орбита в режиме инструмента</td></tr>
    <tr><th>ПКМ</th><td>панорамирование; удерживая ПКМ — WASD для движения</td></tr>
    <tr><th>ПКМ + Q / E</th><td>опустить / поднять камеру (только с зажатой ПКМ)</td></tr>
    <tr><th>Shift</th><td>ускорить навигацию WASD/QE</td></tr>
    <tr><th>Колесо</th><td>зум к курсору</td></tr>
    <tr><th>F</th><td>фокус на выбранном объекте</td></tr>
    <tr><th>Home / P</th><td>сброс вида / ортоплан этажа</td></tr>
    <tr><th>Esc</th><td>отменить инструмент, измерение или план</td></tr>
    <tr><th>1…5, C, M, V</th><td>розетка, выключатель, светильник, коробка, щит, кабель, измерение, выбор</td></tr>
  </table>
</div>`;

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

    // Generation belongs to a project, not to a workspace: switching panels
    // keeps it, replacing the project invalidates this instance's data.
    const generation = getSession().generation;
    const session = getSession();
    if (session.ifcBytes) {
      const bytes = session.ifcBytes as Uint8Array;
      const name = session.ifcName || 'model.ifc';
      const electrical = session.electrical;
      void (async () => {
        try {
          const ok = await app.loadModelBytes(bytes, name);
          // Компонент мог быть размонтирован, пока web-ifc разбирал модель;
          // за это время мог быть открыт другой проект. app.dispose() уже
          // пометил старый экземпляр как уничтоженный и освободил модель.
          if (cancelled || appRef.current !== app || !isCurrentGeneration(generation)) return;
          if (ok && electrical) {
            try { app.loadElectrical(electrical); } catch { /* импорт валидируется в app.mjs */ }
          }
        } catch { /* состояние размонтированного приложения не изменяем */ }
      })();
    }

    return () => {
      cancelled = true;
      // Сначала отсоединяем экземпляр от ref: асинхронный колбэк не должен
      // применять результат загрузки или импорт после размонтирования.
      appRef.current = null;
      // При смене проекта данные этого экземпляра уже не имеют отношения к
      // новому проекту — записывать их обратно в сессию нельзя.
      if (isCurrentGeneration(generation)) {
        try {
          const src = app.getIfcSource?.() ?? null;
          setElectrical(app.getElectricalData?.() ?? null, src?.bytes ?? null, src?.name ?? null);
        } catch { /* игнорируем ошибки финализации */ }
      }
      try { app.dispose(); } catch { /* ignore */ }
      if (hostRef.current) hostRef.current.innerHTML = '';
    };
  }, []);

  return <div id="ifc-app" className="ifc-workspace" ref={hostRef} />;
});

export default IfcWorkspace;
