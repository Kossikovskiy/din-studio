# Architecture

Two things live in this repository and they must not be confused:

1. **Implemented** — the switchboard ("Щитовая") editor in `src/`, its data
   model, catalog and build. This is what runs today.
2. **Planned and experimental** — the direction toward a full residential
   electrical CAD and the isolated desktop/3D/ЭТМ prototypes. Described in
   `docs/`; **no code in the main editor** implements them yet.

This file is a map of (1) with pointers to (2), not a claim that (2) exists.

> **Desktop-first (2026-12-16, `INFRA-0008`).** Windows Portable is the only
> mandatory user format; the primary frontend is the integrated Alpha 8 shell
> (`dist-shell/shell.html`). The standalone `dist/index.html` remains a
> historical control build. TypeScript/React own UI, workspaces, editing,
> visualization and UI state; Rust/Tauri own filesystem, dialogs, native ops,
> portable storage and packaging, and are preferred for new compute modules.
> Project Core is not implemented; options A/B/C and constraints are in
> `docs/adr/ADR-Desktop-First.md`.

## Implemented: the switchboard editor (`src/`, 1,614 lines of TSX/TS total)

| File | Responsibility |
| --- | --- |
| `model.ts` (757 lines) | Domain model and JSON project format v4 (readers for v1–v3, migrations), stable contact/device IDs, catalog, equipment figures and variants, wire routing (orthogonal, obstacle/traffic costs, manual waypoints, bundles), wire geometry (ferrules, labels, phase colours), mounting-frame/rail/busbar/cross-module generation, figure-package import, SVG validation (safe subset), layer model, guides, undo-friendly operations. |
| `main.tsx` (436 lines) | File-first start screen (new empty project, open file, example, recent local copy — shared with the desktop PoC), browser file open/download, keyboard shortcuts (Ctrl+O/S/Shift+S in the PoC), root render. |
| `Board.tsx` (234 lines) | Editor canvas: SVG rendering (no WebGL renderer), selection/groups, guides, snapping, print view. |
| `BusEditor.tsx`, `CrossEditor.tsx`, `FrameEditor.tsx`, `FigureEditor.tsx`, `TerminalContactEditor.tsx`, `TerminalEditor.tsx`, `WireSettings.tsx` | Property editors for parametric busbars/combs, cross modules, mounting frames, own figures, terminal contact port annotation, terminals, wire tool settings. |
| `nativeFiles.ts` | Browser-side file I/O (open/save/download). No native path access from JS. |
| `equipment-library.json`, `terminal-catalog.json` | Base catalog: 44 imported models + 29 archived technical fragments (kept for old projects); terminal catalog snapshot (926 unique SKUs described in README/catalog audit). |
| `index.html`, `vite.config.ts`, `tsconfig.json` | Vite single-file build (`base: './'`, host 127.0.0.1), strict TypeScript, `lang="ru"`. |
| `styles.css` | Application styles. |

### Data flow (as implemented)

- A project is JSON: devices (model, x/y, layer, label, notes), wires (from/to
  device+side+pole+contactId, index, style, waypoints, bundle), layers, guides,
  panel/frame state, wire defaults, catalog revisions. `parseProject` validates:
  overlap and orphan endpoints are rejected; versions 1–3 migrate to 4.
- Stable IDs: contacts, devices, wires, layers, figures keep identity across
  edits; deleting a connected contact/terminal is rejected; undo is one action
  for composed operations.
- Rendering: entirely SVG/React. `pixi.js` is declared in `package.json` but is
  imported nowhere in `src/`; the built `dist/index.html` contains no `pixi`
  string, so the dependency is not part of the artifact. The PixiJS renderer
  exists only as an isolated research branch (`poc/pixi-renderer`).
  Memoization skips route/BOM/print recomputation on view-only changes
  (evidence in `docs/desktop-foundation.md`: a measured micro-check on a
  196-device copy, recomputes 2370 → 79 `wireRoute` calls).
- Offline-first: no network calls in the editor; browser storage for the local
  copy; the portable JSON file is the transfer format. Optional local packs
  (`DIN_STUDIO_LIBRARY`, `DIN_STUDIO_VISIO_RAW`, `DIN_STUDIO_TERMINAL_VISUALS`)
  are path selectors, never bundled by default.

### Deliberately not implemented (stated in the code/docs, not silent gaps)

- No electrical safety verification anywhere: no normative checks, no automatic
  protection selection, no internal-device connectivity model as an electrical
  topology. Phase colours and busbar poles are presentation.
- No manufacturer-verified geometry: catalog SVGs are schematic; terminal port
  annotations are visually measured points on official CAD projections, not
  factory-drawing measurements.
- No global-optimum routing guarantee.
- No new unverified SKUs: catalog additions are audited against official sources.

## Planned direction (`docs/architecture.md`, `docs/project-core.md`) — no code

The documents describe a future unified application, subject to an ADR after
the PoC stage. **None of the following is implemented:**

- Modules: Architecture (IFC/2D reference), Electrical (points), Routing
  (cables), Circuits/Schematics (connections), Panel (the existing editor),
  Catalog, Documentation (output per `docs/output-documentation.md`),
  Procurement, later Engineering.
- IFC as the primary BIM format; DXF and calibrated PDF/PNG for 2D; GLB/glTF
  geometry only, no guaranteed semantics; DWG/SKP only after conversion and
  license checks. No architectural editor inside the app.
- A unified domain model separate from views/geometry; stable IDs, explicit
  references, schema version, mm units, IFC transform, undo/redo, migrations.
- Electrical point composition (mechanisms, frame, back boxes, SKU, orientation,
  surface, height above finished floor, offset from corner/opening, group);
  physical cable W-ID, two end ports, 3D polyline, group, installation method,
  geometric length separately from allowance and procurement length.
- Desktop-first shell: Tauri 2 + Rust, shared React/TS UI, browser build kept.
  Decision after PoC + ADR; no full Rust port of the domain model; SQLite only
  a candidate for local catalogs/settings; gradual Rust for files/heavy
  computations after measurements. `.dinproj` ZIP (project.json, architecture/,
  electrical/, panels/, catalog/, assets/, documents/) — **not an approved
  format**.
- 3D engine choice is research-only: candidates in `docs/research/3d-engines.md`
  were **not run**; no 3D dependency may enter the main build before the ADR.
- ЭТМ iPRO: read-only PoC research, separate backend, cache per account,
  offline editor independent of the network; no orders before explicit owner
  permission.

## Experimental prototypes (isolated, not integrated)

- `poc/desktop` — Tauri 2 host of the unchanged v0.4.17 HTML editor. Five
  narrowly scoped native project commands (open / save / save-as / recent /
  atomic write with temp file + `sync_all` + persist, 150 MB read cap, serialization,
  editor locked during dialogs). No generic file plugin, no JS path access, no
  shell, no network. 4 Rust tests. CSP bundled-assets-only. Not a release; ADR
  open.
- `docs/research/3d-engines.md`, `docs/integrations/etm.md` — research records.
- Research branches, none merged into `main` and none part of the editor:
  portable Windows storage (`gigachat/dev`), large-board SVG/performance study
  (`perf/large-boards`), `.dinproj` container (`deepseek/dinproj-format`),
  PixiJS vs SVG renderer (`deepseek/pixi-renderer`), IFC/3D viewer
  (`deepseek/ifc-viewer`), OSS CI (`gigachat/oss-infrastructure`). Their code and
  documents live on the branches; `main` documents only their existence and
  status — see `docs/research/branches.md`.

## What this file deliberately does not claim

- No 3D viewport, no architecture import, no IFC reader, no floor/room model,
  no cable-in-space routing, no circuits view, no scaled PDF/XLSX export, no
  procurement UI — the docs describe these as the plan; the code does not have
  them.
- No statement that the desktop PoC proves the IPC bridge is unreachable, that
  WebView2 equals browser behaviour, or that the measured micro-check is
  interface FPS. Those claims would be false.
