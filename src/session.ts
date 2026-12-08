// Shared in-memory session for the unified Alpha 5 application.
//
// The panel editor (Щитовая) owns `panel`; the IFC workspace owns
// `electrical` + `ifcBytes`/`ifcName`. The DINPROJ save/open layer reads this
// store so a single `.dinproj` file can carry both the panel project and the
// IFC/electrical workspace data.
//
// This is a pragmatic singleton for a single-window desktop app; it is not a
// general-purpose state manager and holds only serializable data.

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
}

const session: Session = { panel: null, electrical: null, ifcBytes: null, ifcName: null };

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

export function resetSession(): void {
  session.panel = null;
  session.electrical = null;
  session.ifcBytes = null;
  session.ifcName = null;
}
