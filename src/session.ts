// Shared in-memory session for the unified Alpha 5 application.
//
// The panel editor (Щитовая) owns `panel`; the IFC workspace owns
// `electrical` + `ifcBytes`/`ifcName`. The DINPROJ save/open layer reads this
// store so a single `.dinproj` file can carry both the panel project and the
// IFC/electrical workspace data.
//
// All transitions between independent projects go through `adoptProject` or
// `beginProjectSwitch`. Both bump `generation`, which lets asynchronous IFC
// loads recognize results belonging to a project that is no longer active.
// Switching workspaces inside the same project never changes the generation.

import type { Project } from './model';

export interface ElectricalData {
  [key: string]: unknown;
}

export interface Session {
  /** Panel project (Щитовая), or null when no project is loaded. */
  panel: Project | null;
  /** electrical.json data from the IFC workspace (points + cables). */
  electrical: ElectricalData | null;
  /** Raw bytes of the imported IFC file, when the IFC workspace has a model. */
  ifcBytes: Uint8Array | null;
  /** Original file name of the imported IFC file. */
  ifcName: string | null;
  /** Increases on every independent project switch; never on workspace switch. */
  generation: number;
}

export interface ProjectSnapshot {
  panel: Project | null;
  electrical?: ElectricalData | null;
  ifcBytes?: Uint8Array | null;
  ifcName?: string | null;
}

const session: Session = {
  panel: null,
  electrical: null,
  ifcBytes: null,
  ifcName: null,
  generation: 0,
};

export function getSession(): Session {
  return session;
}

export function setPanel(panel: Project | null): void {
  session.panel = panel;
}

export function setElectrical(
  electrical: ElectricalData | null,
  ifcBytes: Uint8Array | null,
  ifcName: string | null,
): void {
  session.electrical = electrical;
  session.ifcBytes = ifcBytes;
  session.ifcName = ifcName;
}

/**
 * Leave the current panel project untouched but detach its IFC workspace.
 * Use before returning to the start screen or before any operation that may
 * end with a different project; a cancelled/failed open must not call it.
 */
export function beginProjectSwitch(): number {
  session.generation += 1;
  session.electrical = null;
  session.ifcBytes = null;
  session.ifcName = null;
  return session.generation;
}

/**
 * Install every piece of data that belongs to one independent project in a
 * single step. Omitted IFC fields clear the previous project's IFC workspace.
 * Returns the new generation for guarding in-flight asynchronous work.
 */
export function adoptProject(snapshot: ProjectSnapshot): number {
  session.generation += 1;
  session.panel = snapshot.panel ?? null;
  session.electrical = snapshot.electrical ?? null;
  session.ifcBytes = snapshot.ifcBytes ?? null;
  session.ifcName = snapshot.ifcName ?? null;
  return session.generation;
}

/** True only while `token` still describes the active project. */
export function isCurrentGeneration(token: number): boolean {
  return session.generation === token;
}

/**
 * Асинхронная запись проекта N не должна помечать чистым или перепривязывать
 * файл к более новой ревизии N+1, если во время await проект заменили или
 * изменили. Сравниваем и объект проекта, и номер ревизии: reinstall сбрасывает
 * ревизию в ноль, поэтому одного номера недостаточно.
 */
export function isSaveCurrent(
  savedProject: unknown, savedRevision: number,
  project: unknown, revision: number,
): boolean {
  return savedProject === project && savedRevision === revision;
}

export function resetSession(): void {
  adoptProject({ panel: null });
}
