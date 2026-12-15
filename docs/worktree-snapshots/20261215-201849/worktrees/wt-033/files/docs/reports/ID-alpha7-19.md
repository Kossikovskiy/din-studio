Alpha 7 point 19 — routing.worker.ts implementation

Status: COMPLETE

Created files:
- src/routing.worker.ts — browser worker for wireRoute
- docs/reports/alpha7-19-routing-worker.md — detailed report

No existing files modified. Worker implements:
  * Input: { project: Project, requestId: string }
  * Output: { requestId, results: Array<{id, points: Point[]}> } | error
  * Preserves wire order, manual sourceRoute waypoints, bundle configs
  * Requires setCustomFigures() called before worker creation for custom figures
  * Uses existing wireRoute from src/model.ts unchanged

Report: docs/reports/alpha7-19-routing-worker.md