/* routing.worker.ts - Browser worker for wireRoute routing.
 * Input: { project: Project, requestId: string }
 * Output: { requestId: string; results: Array<{ id: string; points: Point[] }> } | Error
 *
 * Usage in Vite (inline worker):
 *   import routingWorker from './routing.worker?worker';
 *   const worker = new routingWorker(project, requestId);
 *   worker.onmessage = e => { /* e.data = results|error */ };
 *   worker.postMessage({ project, requestId });
 *
 * Or via separate worker blob:
 *   const worker = new Worker(new URL('./routing.worker.ts', import.meta.url), { type: 'module' });
 *   worker.postMessage({ project, requestId });
 */

import { Point, Device, Wire, Project, wireRoute } from './model';

// Type for outgoing messages from the worker
type WorkerMessage = {
  type: 'results' | 'error';
  requestId: string;
  results?: Array<{ id: string; points: Point[] }>;
  error?: string;
};

self.onmessage = async (event: MessageEvent) => {
  const { project, requestId } = event.data as { project: Project; requestId: string };

  if (!project || !requestId) {
    self.postMessage({
      type: 'error',
      requestId,
      error: 'Invalid input: project and requestId are required',
    } as WorkerMessage);
    return;
  }

  try {
    const results: Array<{ id: string; points: Point[] }> = [];

    // Route each wire in project order, preserving manual paths and custom figures
    for (const wire of project.wires) {
      const points = wireRoute(project.devices, wire, project);
      results.push({ id: wire.id, points });
    }

    self.postMessage({
      type: 'results',
      requestId,
      results,
    } as WorkerMessage);
  } catch (err) {
    self.postMessage({
      type: 'error',
      requestId,
      error: err instanceof Error ? err.message : String(err),
    } as WorkerMessage);
  }
};