import { registerEmbeddedFigures, setCustomFigures, wireRoute, type Point, type Project } from './model';

// Type for outgoing messages from the worker
type WorkerMessage = {
  type: 'results' | 'error';
  requestId: string;
  results?: Array<{ id: string; points: Point[] }>;
  error?: string;
};

self.onmessage = (event: MessageEvent) => {
  const data = event.data;

  if (data.type === 'catalog') {
    try {
      registerEmbeddedFigures(data.text);
      self.postMessage({ type: 'catalog-ready' });
    } catch (err) {
      self.postMessage({ type: 'catalog-error', error: err instanceof Error ? err.message : String(err) });
    }
    return;
  }

  const { project, requestId } = data as { project: Project; requestId: string };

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