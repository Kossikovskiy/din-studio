// Контроллер реального Web Worker для src/routing.worker.ts.
//
// Воркер подключается существующим Vite import '?worker&inline'
// (как в browser-probe.ts). Алгоритм маршрутов не меняется.
//
// Поведение контроллера:
// - API принимает immutable Project (контроллер его не мутирует) и
//   возвращает точную таблицу точек (как `results` worker) плюс
//   привязку к Project;
// - проверяются type сообщения ответа, идентификатор requestId и
//   полный набор id (id таблицы должны совпадать с id проводов проекта);
// - единственный активный запрос — самый последний: предыдущие
//   ожидающие отклоняются, старые ответы игнорируются по requestId;
// - при смене проекта допустимо отменить текущий воркер, но не
//   перезапускать его на каждый pointermove (тот же Project —
//   без перезапуска);
// - поддержаны dispose, onerror и messageerror; после dispose нет
//   stale callback. Ошибки возвращаются вызывающему коду через
//   rejection; тяжёлый sync fallback не выполняется.

// @ts-ignore -- относительный specifier для Vite query не покрывается ambient-типами vite/client.
import RoutingWorkerImport from './routing.worker?worker&inline';
import type { Point, Project } from './model';

/** Фабрика создания Web Worker (конструктор из Vite '?worker&inline'). */
type WorkerFactory = new (options?: { name?: string }) => Worker;

const RoutingWorker: WorkerFactory = RoutingWorkerImport;

/** Точка маршрута (тип Point из src/model.ts). */
export type RoutePoint = Point;

/** Одна строка таблицы: идентификатор провода и его точки. */
export interface RouteEntry {
  id: string;
  points: RoutePoint[];
}

/** Точная таблица точек плюс привязка к Project. */
export interface RouteTable {
  /** Привязка к Project, для которого рассчитаны точки. */
  project: Project;
  /** Таблица точек по проводам (совпадает с results worker). */
  routes: RouteEntry[];
}

/** Сообщение на запрос worker: { project, requestId } (как в src/routing.worker.ts). */
type WorkerRequestMessage = {
  project: Project;
  requestId: string;
};

interface PendingRequest {
  requestId: string;
  project: Project;
  resolve: (table: RouteTable | PromiseLike<RouteTable>) => void;
  reject: (reason?: unknown) => void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isRoutePoint(value: unknown): value is Point {
  return isRecord(value) && typeof value.x === 'number' && typeof value.y === 'number';
}

function wireIdsOf(project: Project): string[] {
  return Array.isArray(project.wires) ? project.wires.map((wire) => wire.id) : [];
}

/** Проверяет таблицу ответа и возвращает её с привязкой к project. */
function buildRouteTable(raw: unknown, project: Project): RouteTable | undefined {
  if (!Array.isArray(raw)) return undefined;
  const entries: RouteEntry[] = [];
  for (const item of raw) {
    if (!isRecord(item) || typeof item.id !== 'string' || !Array.isArray(item.points)) return undefined;
    if (!item.points.every(isRoutePoint)) return undefined;
    entries.push({ id: item.id, points: item.points as RoutePoint[] });
  }
  // Полный набор ID: id таблицы должны совпадать с id проводов проекта.
  const expectedIds = wireIdsOf(project);
  if (entries.length !== expectedIds.length) return undefined;
  const seen = new Set<string>();
  for (const entry of entries) {
    if (seen.has(entry.id)) return undefined;
    seen.add(entry.id);
  }
  for (const id of expectedIds) {
    if (!seen.has(id)) return undefined;
  }
  return { project, routes: entries };
}

export class RouteWorkerSession {
  private worker: Worker | null = null;
  private active: PendingRequest | null = null;
  private lastProject: Project | null = null;
  private requestSeq = 0;
  private disposed = false;

  /**
   * Запрашивает таблицу маршрутов для immutable Project.
   *
   * Возвращает Promise, который разрешается только ответом для этого
   * requestId. Если запрос появился раньше завершения предыдущего,
   * предыдущий отклоняется («superseded»), а его ответ будет
   * проигнорирован по requestId.
   */
  run(project: Project): Promise<RouteTable> {
    if (this.disposed) {
      return Promise.reject(new Error('RouteWorkerSession is disposed'));
    }
    if (!isRecord(project)) {
      return Promise.reject(new Error('Project must be an object'));
    }
    return new Promise<RouteTable>((resolve, reject) => {
      // Единственный активный запрос: предыдущий ожидающийся отменяется.
      if (this.active) {
        const previous = this.active;
        this.active = null;
        previous.reject(new Error(`Request ${previous.requestId} is superseded by a newer request`));
      }
      // При смене проекта допустимо отменить текущий воркер.
      if (this.lastProject !== null && this.lastProject !== project) {
        this.cancelWorker();
      }
      const requestId = `route-${++this.requestSeq}`;
      const entry: PendingRequest = { requestId, project, resolve, reject };
      this.active = entry;
      this.lastProject = project;
      try {
        const worker = this.ensureWorker();
        const message: WorkerRequestMessage = { project, requestId };
        worker.postMessage(message);
      } catch (err) {
        this.active = null;
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  /** Отменяет воркер и завершает сессию. После dispose run() отклоняется. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.cancelWorker();
    if (this.active) {
      const active = this.active;
      this.active = null;
      active.reject(new Error('RouteWorkerSession was disposed'));
    }
  }

  private ensureWorker(): Worker {
    if (this.worker === null) {
      this.worker = new RoutingWorker();
      this.worker.onmessage = this.handleWorkerMessage;
      this.worker.onmessageerror = this.handleWorkerMessageError;
      this.worker.onerror = this.handleWorkerError;
    }
    return this.worker;
  }

  private cancelWorker(): void {
    if (this.worker !== null) {
      // Убираем обработчики, чтобы не было stale callback после удаления.
      this.worker.onmessage = null;
      this.worker.onmessageerror = null;
      this.worker.onerror = null;
      this.worker.terminate();
      this.worker = null;
    }
  }

  private handleWorkerMessage = (event: MessageEvent): void => {
    if (this.disposed) return;
    const data: unknown = event.data;
    if (!isRecord(data)) return;
    // Проверка type сообщения.
    if (data.type !== 'results' && data.type !== 'error') return;
    // Проверка идентификатора: должен совпадать с активным requestId.
    const requestId = data.requestId;
    if (typeof requestId !== 'string' || requestId.length === 0) return;
    const active = this.active;
    if (!active || active.requestId !== requestId) return; // старый ответ — игнорируем
    if (data.type === 'error') {
      const message = typeof data.error === 'string' ? data.error : 'Worker error';
      this.active = null;
      active.reject(new Error(message));
      return;
    }
    const table = buildRouteTable(data.results, active.project);
    if (table === undefined) {
      this.active = null;
      active.reject(new Error(`Invalid results for request ${requestId}`));
      return;
    }
    this.active = null;
    active.resolve(table);
  };

  private handleWorkerError = (event: ErrorEvent): void => {
    if (this.disposed) return;
    if (this.active) {
      const active = this.active;
      this.active = null;
      const message = typeof event.message === 'string' && event.message.length > 0 ? event.message : 'Worker error';
      active.reject(new Error(message));
    }
  };

  private handleWorkerMessageError = (event: MessageEvent): void => {
    if (this.disposed) return;
    if (this.active) {
      const active = this.active;
      this.active = null;
      active.reject(new Error('Message from worker could not be cloned'));
    }
  };
}

/** Создаёт сессию контроллера (воркер создаётся при первом запросе). */
export function createRouteWorkerSession(): RouteWorkerSession {
  return new RouteWorkerSession();
}
