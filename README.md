# DIN Studio

Open electrical CAD for residential buildings. Offline-first. An accessible
alternative to commercial tools.

DIN Studio is developed by one electrical-engineering specialist with the help
of several AI agents. Research, tests and benchmarks are meant to be
reproducible: commands, versions, measured results and limitations are recorded
in `docs/`, not estimated afterwards.

> **Status.** Active development. One module is implemented today — the
> switchboard ("Щитовая") editor, stable baseline **v0.4.17**. Since 2026-12-16
> DIN Studio is a **desktop-first** engineering application: **Windows Portable
> is the only mandatory user format**; the integrated Alpha 8 shell
> (`dist-shell/shell.html`) is the primary interface. The standalone HTML editor
> (`dist/index.html`) is retained only as a historical control implementation
> during integration, not as a product. React, TypeScript and Vite stay;
> browser runs and browser tests are development tools, not an architecture
> constraint. Alpha 8 (packages B–L: adapter contract, shell, commands, DINPROJ
> v3, Rust Project Core, multi-document structure, unified equipment library,
> reliability and the acceptance matrix) is integrated into `main` (tag
> `alpha-8-final`, Windows Portable `0.8.0-alpha.8`); the public release and
> GitHub Release are not published pending licensing/provenance clearance.
> Architecture import, electrical points, 3D cable routing,
> circuit/schematic views, output documentation and procurement are **planned**
> (see [ROADMAP.md](ROADMAP.md)), not implemented. Nothing in this repository
> performs electrical safety verification. Desktop boundaries are recorded in
> [ADR-Desktop-First.md](docs/adr/ADR-Desktop-First.md); the Project Core
> contract is in
> [docs/alpha8/project-core-contract.md](docs/alpha8/project-core-contract.md).

## What works today (verified in the code and tests)

- Local switchboard layout editor: equipment from a catalog, DIN rails and
  mounting frames, wires with orthogonal routes, labels, phase colours, bundles,
  undo/redo, layers, a print view. Implemented in `src/` (React 19 + TypeScript,
  rendering entirely in SVG/React). `pixi.js` is declared in `package.json` but
  is not imported by `src/` and does not occur in the built HTML; a PixiJS
  renderer is a separate research branch, not part of the editor.
- Integrated Alpha 8 shell (`src/shell/` → `dist-shell/shell.html`): project
  tree of buildings and boards, module navigation, command registry with a
  Ctrl+K palette and cross-search, inspector docks, saved workspace profile,
  and the working editor attached through the typed adapter (`src/adapter/`).
  The Windows Portable artifact is packaged from this shell (Tauri 2 + Rust
  host in `poc/desktop/`, `0.8.0-alpha.8`).
- Project files: **DINPROJ v3** container (ZIP) with manifest, project
  equipment registry, embedded figure snapshots, relations, board/building
  documents and an optional IFC attachment (at most one). Portable keeps the
  working copy and WebView2 profile next to the EXE in `DINStudioPortable\`,
  not in AppData; autosave and recovery use the same v3 format. The editor's
  `parseProject` still reads legacy switchboard JSON v1–v4; DINPROJ v1/v2
  containers are rejected with an explicit version error (owner decision
  J2-B, not required by the current contract). The editor also keeps a local
  copy in browser storage (IndexedDB, localStorage fallback).
- Rust Project Core (`crates/din-core`, `crates/din-storage`) and the Tauri
  host (`poc/desktop/src-tauri`): multi-document sessions, revisions, command
  de-duplication, DINPROJ v3 read/write with size and integrity limits, atomic
  writes, recovery copies and scoped native file dialogs.
- Offline-first. The editor needs no server and no network account. Optional
  local asset packs are selected by environment variables and are never part of
  the repository: the full Visio figure library (`DIN_STUDIO_LIBRARY`), observed
  raw property exports (`DIN_STUDIO_VISIO_RAW`), and the local terminal CAD
  visual pack (`DIN_STUDIO_TERMINAL_VISUALS`).
- Catalog: 926 unique terminal SKUs (648 DKC Nuputuk, 278 EKF, categories
  JXB/JXB-ST and the 2026 booklet), 342 DIN terminals with confirmed width/
  length and own schematic SVG, 425 accessories for BOM selection, 5 hold-downs
  and 21 end plates with confirmed dimensions. Accessory compatibility and
  electrical topology of jumpers are **not** computed.
- Parametric busbars and combs (1–4P), parametric multi-row cross modules, and
  editable mounting frames — geometry on canvas and in print; parameters are a
  geometric template, not a manufacturer-verified characteristic.
- Automatic orthogonal routing with obstacle and traffic costs; manual
  waypoints and bundles keep priority. Not guaranteed globally optimal.
- Terminal contact port annotation (v0.4.17): per-contact X/Y and exit side,
  opt-in CAD hints for 26 CAD SKUs / 74 visually verified inlets; screw heads
  and hidden/inlet ports are not annotated without evidence.
- Figure package import (v2 manifest + safe SVG subset, atomic, no external
  resources, no scripts). Visio stencil export tools open drawings read-only
  with macros disabled; the embedded library stays out of Git.
- 391 automatic model tests (`node:test`, TypeScript type stripping in Node 24
  and 26), all passing, including the Alpha 8 acceptance matrix and DINPROJ v3
  TS↔Rust parity; a deterministic dense-pack routing fixture
  (`tools/routing-fixture.mjs`) lives in this tree. CI runs the tests on Node 24
  and builds the Windows Portable ZIP. Load fixtures for large boards
  (`tools/perf-gen.mjs` and friends) exist only in the `perf/large-boards`
  research branch.

User-facing how-to, formats and limits: [docs/editor-guide.md](docs/editor-guide.md).
Detailed per-version history: [docs/editor-history.md](docs/editor-history.md).

See [BUILD.md](BUILD.md) for the verified build/test commands and sizes,
[ARCHITECTURE.md](ARCHITECTURE.md) for the implemented structure, and
[CHANGELOG.md](CHANGELOG.md) for the version history.

## What is planned, not implemented

- Architecture import (IFC primary; DXF and calibrated PDF/PNG for 2D;
  GLB/glTF geometry only; DWG/SKP after conversion and license checks) —
  research stage, no code in the main editor.
- Storeys, spaces, walls and openings; electrical points with bindings,
  multi-post frames, device schedules.
- Manual spatial cable routes between panels, boxes and points; lengths and
  allowance; cable journal.
- Circuits/schematics, panel integration, wall elevations, axonometry, scaled
  vector PDF and XLSX/CSV export per `docs/output-documentation.md`.
- Engineering calculations and normative checks — explicitly out of scope for
  the near-term MVP and never presented as certified.

## Experimental prototypes and the desktop host (PoC origin)

- `poc/desktop` — Tauri 2.13.0 + Rust MSVC host, the packaging path for the
  primary Windows Portable artifact (`0.8.0-alpha.8`). It loads the integrated
  Alpha 8 shell (`dist-shell/shell.html`) and keeps narrowly scoped native
  project commands (open/save/save-as/recent files/atomic write), no generic
  file plugin, no shell or network permissions. Portable data stays next to the
  EXE (`DINStudioPortable\`), not in AppData. NSIS remains an optional local
  installer build, not a release artifact. Project Core is implemented in Rust
  (`crates/`) and connected to the host; 3D/IFC and electrical-point modules
  remain planned.
- Research branches, none merged into `main` and none part of the editor:
  portable Windows storage (`gigachat/dev`), large-board SVG/performance
  research (`perf/large-boards`), `.dinproj` container (`deepseek/dinproj-format`),
  PixiJS vs SVG renderer (`deepseek/pixi-renderer`), IFC/3D viewer
  (`deepseek/ifc-viewer`), OSS CI workflows (`gigachat/oss-infrastructure`).
  DINPROJ v3 is implemented in Alpha 8 and integrated into `main`
  (spec: [docs/specs/DINPROJ-v3.md](docs/specs/DINPROJ-v3.md)). Status and
  limits: [docs/research/branches.md](docs/research/branches.md).
- `docs/research/3d-engines.md` — 3D/IFC engine candidates, **not run**.
  No 3D dependency is added to the main build before an ADR.
- `docs/integrations/etm.md` — ЭТМ iPRO read-only research with a
  owner-provided test account. No orders, no credentials in Git or the browser.

## Development model

One domain specialist (electrical engineering) directs the project. Several AI
agents assist under fixed rules recorded in [AGENTS.md](AGENTS.md) and
[AI-DEVELOPMENT.md](AI-DEVELOPMENT.md): Codex designs, checks the diff and
accepts changes; a local model handles small isolated tasks with tests; GigaChat
is used for independent verification of algorithms on **public examples only**
(no private code, no user projects, no local models executed). Token counts and
consultation results are recorded in `docs/` as part of the economics of agent
development; measurements are kept, estimates are not presented as results.

## Quick start

```powershell
npm ci
npm test
npm run dev        # Vite dev server on 127.0.0.1
npm run dev:shell  # integrated Alpha 8 shell on 127.0.0.1:5174
npm run build:shell # primary frontend: dist-shell/shell.html
npm run build      # shell + historical control editor (dist/index.html)
```

Node.js 24 or 26 is supported; Node.js 26.14.0 is the agreed environment and the
absence of Node 24 is not a limitation. `npm run build:shell` produces the
frontend artifact used by Windows Portable. `npm run build` additionally builds
the historical standalone control editor; it is not published as a product.
Without `DIN_STUDIO_LIBRARY` the control build embeds the base catalog only and
warns; the full library is a private local file, not part of the repository.
See [BUILD.md](BUILD.md) for the Portable packaging commands.

## Security and privacy

- No telemetry, no required network, no cloud account. The desktop PoC grants
  no shell or network permissions.
- Never put passwords, tokens, user projects or private customer data in Git,
  issues, logs or Notion. ЭТМ credentials (`ETM_LOGIN`/`ETM_PASSWORD`) live only
  in a protected environment.
- Project files are data, not executables; the editor validates imported JSON
  and SVG (scripts, handlers, external references and foreign content are
  rejected).
- Report vulnerabilities as described in [SECURITY.md](SECURITY.md).

## Documentation map

| File | Contents |
| --- | --- |
| `README.md` / `README.ru.md` | Project overview (EN / RU) |
| `ROADMAP.md` | Development plan: implemented, planned, experimental |
| `BUILD.md` | Build, test and Windows Portable packaging instructions (primary release path) |
| `ARCHITECTURE.md` | Implemented structure and planned direction |
| `docs/adr/ADR-Desktop-First.md` | Desktop-first decision, TS/Rust boundaries, Project Core options A/B/C |
| `docs/alpha8/desktop-first-transition.md` | Build scenario inventory (kept/changed/excluded) and open visual remarks |
| `docs/alpha8/acceptance-criteria.md` | Acceptance criteria Alpha 8–11 after desktop-first |
| `docs/alpha8/packages-f-l-requirements.md` | Requirements for packages F–L (Alpha 8 stage; later packages are recorded in reports) |
| `docs/alpha8/project-core-contract.md` | Implemented Rust/TypeScript Project Core contract (package H) |
| `docs/specs/DINPROJ-v3.md` | DINPROJ v3 container, project equipment registry and limits |
| `docs/reports/ALPHA8-FINAL-ACCEPTANCE.md` | Alpha 8 final acceptance report: package matrix, checks, artifacts and known limitations |
| `CONTRIBUTING.md` | How to contribute |
| `SECURITY.md` | Security policy and reporting |
| `CODE_OF_CONDUCT.md` | Expected behaviour |
| `CHANGELOG.md` | Version history |
| `AI-DEVELOPMENT.md` | Multi-agent development process and economics |
| `THIRD_PARTY_NOTICES.md` | Third-party dependency inventory |
| `docs/README.md` | Index of `docs/` with status of every document, consolidation plan |
| `docs/editor-guide.md` | How the implemented editor is used (start screen, catalog, canvas, formats, limits) |
| `docs/editor-history.md` | Detailed history v0.1–v0.4.17 (archived former README, anonymized) |
| `docs/` | Research, formats, audits, evidence (`architecture.md`, `project-core.md`, `catalog.md`, `figure-package.md`, `terminal-*.md`, `output-documentation.md`, `desktop-foundation.md`, `research/`, `integrations/`) |

## Security and licensing

Do not commit tokens, passwords, private libraries or private projects to Git.
Imported files are untrusted data and require validation. Usage rights for
third-party shapes, CAD and IFC resources must be verified separately.

The project owner has selected [Apache License 2.0](LICENSE)
(SPDX: Apache-2.0) for original source code and contributions that the project
has the authority to license. See [NOTICE](NOTICE),
[third-party notices and release gates](THIRD_PARTY_NOTICES.md) and
[contribution rules](CONTRIBUTING.md). Third-party assets and data retain their
own terms; uncleared materials are not covered by this grant. The repository
remains private pending release clearance and is not yet a published
open-source release.

Geometry and specifications produced by this tool are **not** an electrical
safety verification. Do not present unverified calculations as normative
confirmation.
