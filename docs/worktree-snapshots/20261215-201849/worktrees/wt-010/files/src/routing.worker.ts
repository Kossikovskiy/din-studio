import { setCustomFigures, wireRoute, registerEmbeddedFigures, importFigureLibrary, type Point, type Project } from './model';

// Type for outgoing messages from the worker
type WorkerMessage = {
  type: 'results' | 'error' | 'catalog-ready' | 'catalog-error';
  requestId?: string;
  results?: Array<{ id: string; points: Point[] }>;
  error?: string;
};

// The embedded catalog is registered once per Worker instance.
let catalogRegistered = false;

self.onmessage = (event: MessageEvent) => {
  const data = event.data as { type?: string; project?: Project; requestId?: string; text?: string };

  if (data && data.type === 'catalog') {
    if (typeof data.text !== 'string') {
      self.postMessage({
        type: 'catalog-error',
        error: 'Invalid input: catalog text is required',
      } as WorkerMessage);
      return;
    }
    try {
      if (!catalogRegistered) {
        registerEmbeddedFigures(data.text);
        catalogRegistered = true;
      } else {
        importFigureLibrary(data.text);
      }
      self.postMessage({ type: 'catalog-ready' } as WorkerMessage);
    } catch (err) {
      self.postMessage({
        type: 'catalog-error',
        error: err instanceof Error ? err.message : String(err),
      } as WorkerMessage);
    }
    return;
  }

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
    setCustomFigures(project.customFigures);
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
