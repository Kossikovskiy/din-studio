import { useCallback, useEffect, useRef, useState } from 'react';
import { wireRoute, type Point, type Project } from './model';
// Контроллер и Worker создаются отдельно, этот модуль только подключает
// готовую сессию. Реализацию здесь не дублируем.
import { createRouteWorkerSession } from './routeWorkerSession';

export type RoutePoints = ReadonlyMap<string, Point[]>;

export interface RouteWorkerSession {
  request(project: Project): void;
  dispose(): void;
}

type State = 'ready' | 'fallback' | 'failed' | 'pending';
type Snapshot = { project: Project; token: number; map?: RoutePoints; state: State };

const EMPTY_ROUTES: RoutePoints = new Map<string, Point[]>();

/**
 * Снимок маршрутов для конкретного объекта Project.
 *
 * - один контроллер переживает последовательные Project, Worker не
 *   пересоздаётся на каждой правке;
 * - сессия запускается лениво, у первого проекта с проводами;
 * - dispose — только на unmount или смене embeddedCatalog;
 * - request(project) выполняется отдельным эффектом;
 * - ответ принимается только от актуальной сессии и только для строго того
 *   объекта Project, который запрошен последним;
 * - синхронный wireRoute — только на явный сбой контроллера.
 */
export function useRouteSnapshot(
  project: Project,
  embeddedCatalog?: string,
): { routes?: RoutePoints; state: State } {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);

  const sessionRef = useRef<RouteWorkerSession | null>(null);
  const tokenRef = useRef(0);
  const requestedRef = useRef<Project | null>(null);

  const applySyncFallback = useCallback((p: Project, token: number): void => {
    try {
      const map = new Map<string, Point[]>();
      for (const wire of p.wires) map.set(wire.id, wireRoute(p.devices, wire, p));
      setSnapshot({ project: p, token, map, state: 'fallback' });
    } catch {
      setSnapshot({ project: p, token, state: 'failed' });
    }
  }, []);

  // Колбэки привязаны к токену сессии: после dispose токен меняется и
  // запоздавшие ответы уже не могут повлиять на видимый результат.
  const makeCallbacks = useCallback(
    (token: number) => {
      const isCurrent = (p: Project): boolean =>
        token === tokenRef.current && p === requestedRef.current;

      return {
        onResult: (p: Project, points: RoutePoints): void => {
          if (isCurrent(p)) setSnapshot({ project: p, token, map: points, state: 'ready' });
        },
        onError: (p: Project, _error: unknown): void => {
          if (isCurrent(p)) applySyncFallback(p, token);
        },
      };
    },
    [applySyncFallback],
  );

  // Живёт только на unmount и смену каталога: между Project контроллер сохраняется.
  useEffect(() => {
    setSnapshot(null); // результаты предыдущего каталога больше недействительны
    return () => {
      const session = sessionRef.current;
      if (session) {
        session.dispose();
        sessionRef.current = null;
        tokenRef.current += 1;
        requestedRef.current = null;
      }
    };
  }, [embeddedCatalog]);

  // Отдельный эффект запроса: правка Project не перезапускает сессию.
  useEffect(() => {
    requestedRef.current = project;

    if (project.wires.length === 0) return; // lazy start: нет проводов — нет сессии

    let session = sessionRef.current;
    if (!session) {
      const token = tokenRef.current + 1;
      const { onResult, onError } = makeCallbacks(token);
      let created: RouteWorkerSession;
      try {
        created = createRouteWorkerSession(onResult, onError, embeddedCatalog);
      } catch {
        // Токен ещё не зафиксирован: колбэки этой сессии отклонены,
        // поэтому fallback применяется с текущим токеном напрямую.
        applySyncFallback(project, tokenRef.current);
        return;
      }
      session = created;
      sessionRef.current = session;
      tokenRef.current = token;
    }

    try {
      session.request(project);
    } catch (error) {
      makeCallbacks(tokenRef.current).onError(project, error);
    }
  }, [project, embeddedCatalog, makeCallbacks, applySyncFallback]);

  if (snapshot && snapshot.project === project && snapshot.token === tokenRef.current) {
    return { routes: snapshot.map, state: snapshot.state };
  }
  return project.wires.length === 0 ? { routes: EMPTY_ROUTES, state: 'ready' } : { state: 'pending' };
}
