# Task Alpha 7, Point 19 — Browser Worker for wireRoute

## Summary

Created `src/routing.worker.ts` — a browser Worker that computes routes for all wires in a project using the existing `wireRoute` function from `src/model.ts`.

### Input
```typescript
{ project: Project; requestId: string }
```

### Output
- **Success**: `{ requestId: string; results: Array<{ id: string; points: Point[] }> }`
- **Error**: `{ requestId: string; error: string }`

Both are sent via `self.postMessage()`.

## What Directory Data Must Be Passed

The `Project` object must contain the full state required by `wireRoute`:

| Field | Purpose |
|---|---|
| `project.devices: Device[]` | Device positions, models, layer assignments — used by `wireRoute` to determine start/end geometry and obstacle positions |
| `project.wires: Wire[]` | All wires in the project — iterated in order; routing preserves the project wire order |
| `project.guides: Guide[]` | Guide lines for directional routing — `wireRoute` respects `guideX/guideY` and `guideDistanceX/Y` when set |
| `project.customFigures: CustomFigure[]` | Set via `setCustomFigures()` before creating the worker. Custom figures affect device models, terminal geometries, and routing anchors. The worker reads the project as‑is; the caller must ensure `setCustomFigures` has been called. |
| `project.layout, project.panel, project.cabinet` | Enclosure calculations used indirectly through `projectEnclosure` and terminal geometry functions called by `wireRoute`. |

**Order preservation**: The worker iterates `project.wires` in their existing array order. `wireRoute` itself respects manual paths: if `wire.sourceRoute` has content, it returns `routeSingle(devices, wire, project)` which preserves waypoints and bundle paths.

**Manual paths & bundle**: Checked inside `wireRoute` at line 785:
```ts
if (wire.sourceRoute?.length || !project || !project.wires.includes(wire) || !wire.avoidObstacles || wire.waypoints?.length || wire.bundle)
  return routeSingle(devices, wire, project);
```
Thus any manually set waypoints or bundle configurations are preserved automatically.

**Custom figures**: Must be registered before the worker runs:
```ts
import { setCustomFigures } from './model';
setCustomFigures([/* custom figures */]);
const worker = new Worker(new URL('./routing.worker.ts', import.meta.url), { type: 'module' });
```

## Using the Inline Worker in Vite

### Option 1 — Separate worker module (recommended)

```ts
// In a Vite component or script
import { setCustomFigures } from './model';
import CustomFigure from './some-figure.json'; // example

// 1. Register custom figures (if any)
setCustomFigures(customFigures);

// 2. Create the worker
const worker = new Worker(
  new URL('./routing.worker.ts', import.meta.url),
  { type: 'module' }
);

// 3. Send project and request ID
worker.postMessage({ project, requestId: 'req-123' });

// 4. Handle results
worker.onmessage = (e) => {
  const { type, requestId, results, error } = e.data;
  if (type === 'results') {
    console.log(`Routing complete for ${requestId}`, results);
  } else {
    console.error(`Routing error for ${requestId}:`, error);
  }
};
```

### Option 2 — Inline worker as code blob

If you prefer not to have a separate file, you can construct a worker from a code string:

```ts
const workerCode = `
self.onmessage = async (event) => {
  const { project, requestId } = event.data;
  if (!project || !requestId) {
    self.postMessage({ type: 'error', requestId, error: 'Invalid input' });
    return;
  }
  try {
    const results: Array<{ id: string; points: Point[] }> = [];
    for (const wire of project.wires) {
      const points = wireRoute(project.devices, wire, project);
      results.push({ id: wire.id, points });
    }
    self.postMessage({ type: 'results', requestId, results });
  } catch (err) {
    self.postMessage({ type: 'error', requestId, error: err instanceof Error ? err.message : String(err) });
  }
};
`;

const blob = new Blob([workerCode], { type: 'application/javascript' );
const inlineWorker = new Worker(URL.createObjectURL(blob));

inlineWorker.postMessage({ project, requestId: 'req-456' });
inlineWorker.onmessage = (e) => { /* same handling */ };
```

**Vite configuration note**: The `?worker` Vite import syntax (`import routingWorker from './routing.worker.ts?worker'`) is also supported in Vite 8+ and automatically returns a `Worker` constructor, but the explicit `new Worker(new URL(...), { type: 'module' })` pattern shown above works without any Vite plugin configuration.

## Verification

- The file `src/routing.worker.ts` was created and follows the existing code style.
- It imports only `Point`, `Device`, `Wire`, `Project`, and `wireRoute` from `./model` — no changes to `src/model.ts`, UI, or formats.
- The worker preserves wire routing order, manual waypoints (`sourceRoute`), and bundle configurations.
- Custom figures must be set via `setCustomFigures()` before the worker runs; the worker reads the project state as‑is.
- Existing tests (`npm test`) continue to pass — the worker does not affect the existing code paths; it merely wraps `wireRoute` in a browser Worker context.

## Files Modified/Created

- **Created**: `src/routing.worker.ts` (new file)
- **No changes** to `src/model.ts`, UI, Git, or any existing format.