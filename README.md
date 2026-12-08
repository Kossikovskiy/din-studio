# DIN Studio

Open electrical CAD for residential buildings. Offline-first. An accessible
alternative to commercial tools.

DIN Studio is developed by one electrical-engineering specialist with the help
of several AI agents. Research, tests and benchmarks are meant to be
reproducible: commands, versions, measured results and limitations are recorded
in `docs/`, not estimated afterwards.

> **Status.** Active development. One module is implemented today — the
> switchboard ("Щитовая") editor, current stable release **v0.4.17** (browser,
> standalone HTML). Architecture import, electrical points, 3D cable routing,
> circuit/schematic views, output documentation and procurement are **planned**
> (see [ROADMAP.md](ROADMAP.md)), not implemented. A Windows desktop shell
> exists only as an **isolated proof of concept** (`poc/desktop`, v0.5-alpha.1),
> not a release. Nothing in this repository performs electrical safety
> verification.

## What works today (verified in the code and tests)

- Local switchboard layout editor: equipment from a catalog, DIN rails and
  mounting frames, wires with orthogonal routes, labels, phase colours, bundles,
  undo/redo, layers, a print view. Implemented in `src/` (React 19 + TypeScript,
  rendering entirely in SVG/React). `pixi.js` is declared in `package.json` but
  is not imported by `src/` and does not occur in the built HTML; a PixiJS
  renderer is a separate research branch, not part of the editor.
- Project file format **JSON v4** with readers for v1–v3, stable equipment and
  contact IDs, and migrations. A project is a portable JSON file; the editor
  also keeps a local copy in browser storage (IndexedDB, localStorage fallback).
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
- 59 automatic model tests (`node:test`, TypeScript type stripping in Node 24),
  all passing; a deterministic dense-pack routing fixture (`tools/routing-fixture.mjs`)
  lives in this tree. Load fixtures for large boards (`tools/perf-gen.mjs` and
  friends) exist only in the `perf/large-boards` research branch.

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

## Experimental prototypes (not releases, not integrated)

- `poc/desktop` — isolated Tauri 2.13.0 + Rust MSVC host of the unchanged
  v0.4.17 HTML editor (v0.5-alpha.1). Five narrowly scoped native project
  commands (open/save/save-as/recent files/atomic write), no generic file
  plugin, no shell or network permissions, bundled frontend assets only. ADR
  pending; the browser build remains supported. No JavaScript or Rust changes
  to the main editor.
- Research branches, none merged into `main` and none part of the editor:
  portable Windows storage (`gigachat/dev`), large-board SVG/performance
  research (`perf/large-boards`), `.dinproj` container (`deepseek/dinproj-format`),
  PixiJS vs SVG renderer (`deepseek/pixi-renderer`), IFC/3D viewer
  (`deepseek/ifc-viewer`), OSS CI workflows (`gigachat/oss-infrastructure`).
  Status and limits: [docs/research/branches.md](docs/research/branches.md).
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
npm run build      # standalone dist/index.html
```

Node.js 24 is required. `npm run build` produces a single-file standalone HTML
(`dist/index.html`). Without `DIN_STUDIO_LIBRARY` the build embeds the base
catalog only and warns; the full library is a private local file, not part of
the repository.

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
| `BUILD.md` | Verified build, test and packaging instructions |
| `ARCHITECTURE.md` | Implemented structure and planned direction |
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

## License

The source code of this project is intended to be released under the Apache
License 2.0. **This is a candidate only**; the final decision belongs to the
project owner, and no legally binding `LICENSE` file is added until then. See
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for the dependency inventory.

Geometry and specifications produced by this tool are **not** an electrical
safety verification. Do not present unverified calculations as normative
confirmation.
