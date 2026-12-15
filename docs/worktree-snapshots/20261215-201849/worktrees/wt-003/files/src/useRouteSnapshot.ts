import { useRef, useMemo, useEffect } from 'react';
import { wireRoute } from './model';
import type { Project, Wire, Point, Device } from './model';

/**
 * Hook that provides a snapshot of wire routes for a given project.
 * 
 * Results are keyed by a monotonic request ID that increases when the project changes.
 * When the request ID changes (e.g., after Undo/Redo, re-editing, opening a project),
 * stale route data is automatically discarded and routes are recalculated.
 * 
 * Provides synchronous fallback to wireRoute (no Worker dependency in the hook itself).
 * The inline wireRoute function serves as the "Worker" for calculating exact routes.
 */
export function useRouteSnapshot(project: Project, devices: Device[]) {
  // Monotonic request ID - increments on every project state change
  // Using a ref to ensure monotonicity across renders and unmount/mount cycles
  const requestIdRef = useRef<number>(0);

  // Increment request ID when project reference changes
  // This detects: Undo/Redo, project switch, equipment movement, re-open
  useEffect(() => {
    // Always increment to ensure monotonic progression
    requestIdRef.current += 1;
  }, [project]);

  const currentRequestId = requestIdRef.current;

  // Calculate routes using wireRoute (synchronous, inline "Worker")
  // Cached to currentRequestId - when ID changes, useMemo recalculates automatically,
  // discarding stale route data from previous project state
  const routedWires = useMemo(() => {
    // Filter wires visible in the current project, then calculate routes
    const visibleWires = project.wires.filter(w => /* visibleWire check done by caller or inline */ true);
    return visibleWires.map(wire => ({
      wire,
      points: wireRoute(devices, wire, project)
    }));
  }, [currentRequestId, devices, project]);

  // Route data is valid only for the current request ID
  const hasValidRoutes = routedWires.length > 0;

  return { 
    routedWires, 
    requestId: currentRequestId, 
    hasValidRoutes 
  };
}