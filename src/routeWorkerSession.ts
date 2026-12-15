import InlineRoutingWorker from './routing.worker?worker&inline';
import type { Point, Project } from './model';

type RouteResult = { id: string; points: Point[] };
type Response =
  | { type: 'results'; requestId: string; results: RouteResult[] }
  | { type: 'error'; requestId: string; error: string }
  | { type: 'catalog-ready' }
  | { type: 'catalog-error'; error: string };

function exactPointMap(project: Project, results: RouteResult[]): ReadonlyMap<string, Point[]> {
  const expectedIds = new Set(project.wires.map(wire => wire.id));
  if (!Array.isArray(results) || results.length !== expectedIds.size) {
    throw new Error('Неполный результат маршрутизации');
  }
  const routes = new Map<string, Point[]>();
  for (const entry of results) {
    if (!entry || !expectedIds.delete(entry.id) || !Array.isArray(entry.points)
        || !entry.points.length || entry.points.some(point => !point || !Number.isFinite(point.x) || !Number.isFinite(point.y))) {
      throw new Error('Некорректный результат маршрутизации');
    }
    routes.set(entry.id, entry.points);
  }
  return routes;
}

export function createRouteWorkerSession(
  onResult: (project: Project, points: ReadonlyMap<string, Point[]>) => void,
  onError: (project: Project, error: Error) => void,
  embeddedCatalog?: string,
) {
  const worker = new InlineRoutingWorker();
  let disposed = false;
  let requestNumber = 0;
  let inFlight: { requestId: string; project: Project } | undefined;
  let pending: Project | undefined;
  let failed: Error | undefined;

  function fail(error: Error) {
    failed = error;
    const project = pending ?? inFlight?.project;
    pending = undefined;
    inFlight = undefined;
    worker.terminate();
    if (project && !disposed) onError(project, error);
  }

  function send(project: Project) {
    const requestId = String(++requestNumber);
    inFlight = { requestId, project };
    try {
      worker.postMessage({ project, requestId });
    } catch (error) {
      fail(error instanceof Error ? error : new Error(String(error)));
    }
  }

  worker.onmessage = ({ data }: MessageEvent<Response>) => {
    if (disposed || failed || !data) return;
    if (data.type === 'catalog-error') {
      fail(new Error(data.error));
      return;
    }
    if (data.type === 'catalog-ready' || !inFlight || inFlight.requestId !== data.requestId) return;
    const { project } = inFlight;
    inFlight = undefined;
    if (pending) {
      const next = pending;
      pending = undefined;
      send(next);
      return;
    }

    try {
      if (data.type === 'error') throw new Error(data.error);
      onResult(project, exactPointMap(project, data.results));
    } catch (error) {
      onError(project, error instanceof Error ? error : new Error(String(error)));
    }
  };
  worker.onerror = event => fail(new Error(event.message || 'Ошибка потока маршрутизации'));
  worker.onmessageerror = () => fail(new Error('Не удалось прочитать результат маршрутизации'));

  if (embeddedCatalog !== undefined) {
    try {
      worker.postMessage({ type: 'catalog', text: embeddedCatalog });
    } catch (error) {
      fail(error instanceof Error ? error : new Error(String(error)));
    }
  }

  return {
    request(project: Project) {
      if (disposed) return;
      if (failed) onError(project, failed);
      else if (inFlight) pending = project;
      else send(project);
    },
    dispose() {
      disposed = true;
      worker.onmessage = null;
      worker.onerror = null;
      worker.onmessageerror = null;
      worker.terminate();
      inFlight = undefined;
      pending = undefined;
    },
  };
}
