# Changelog

Release dates come from Git tags. Not every commit is versioned; unreleased work
is listed first. Planned features are not written as shipped. Experimental
prototypes (`poc/desktop`, 3D research, ЭТМ read-only research) are not
releases and are listed separately.

## Unreleased — Alpha 8 (`alpha8/adapter-contract-b` @ `391bafde`, 2026-12-19)

- Integrated Alpha 8 shell (`dist-shell/shell.html`, `src/shell/`): project tree
  of buildings and boards, module navigation, command registry with Ctrl+K
  palette and cross-search, inspector docks, saved workspace profile, and the
  working editor attached through the typed adapter (`src/adapter/`, contract
  with `attach`/`activate`/`describe`/`select`/`execute`/`undo`/`redo`).
- Windows Portable (`poc/desktop`, `0.8.0-alpha.8`) becomes the packaging path
  for the shell: Tauri 2 + Rust host, data and WebView2 profile next to the EXE
  in `DINStudioPortable\`, no AppData requirement; `ARCHIVE_VERIFY=OK`, entries
  `din-studio-desktop-poc.exe`, `portable.flag`, `PORTABLE.txt`.
- DINPROJ v3 container (`docs/specs/DINPROJ-v3.md`): manifest, project
  equipment registry, embedded model snapshots, relations, board/building
  documents and at most one IFC attachment; TS↔Rust parity. Legacy switchboard
  JSON v1–v4 is still read; DINPROJ v1/v2 are rejected with an explicit version
  error (owner decision J2-B).
- Rust Project Core (`crates/din-core`, `crates/din-storage`): multi-document
  sessions, revisions, `commandId` de-duplication, size/integrity limits,
  atomic writes, recovery copies and autosave of the same DINPROJ v3.
- Unified equipment library: one shared catalog with project instance registry,
  stable IDs and catalog keys, missing SKU kept with its original identifier,
  figures embedded so projects open offline.
- Visual stage “Точно” (Powder Precision) in both builds; 1366×768, 1920×1080
  and 4K@150% checked (4K DPI by emulation; physical monitor not verified).
- Acceptance matrix L (`tests/alpha8-l-acceptance.test.mjs`): empty project has
  no fictitious building, failed write keeps work, stale command/snapshot does
  not clear `dirty`, profile transfers between machines (no machine paths),
  pointer dragging of the dock border.
- Verification: `npm test` 391/391 locally and in CI; CI runs `50499595108`
  (Node 24 types, tests, both builds) and `50499595016` (Windows Portable
  artifact) succeeded for `391bafde`; local Portable build
  `alpha8-i-smoke --recovery` 20/20 PASS; Rust tests 64/64 workspace and
  71/71 Portable (reported in `ALPHA8-L-developer.md` for the same code, not
  re-run in the final local pass). Final report:
  `docs/reports/ALPHA8-FINAL-ACCEPTANCE.md`.
- Not included: electrical points (package K closed Project Core reliability;
  points remain planned for Alpha 9), architecture import, spatial routing,
  circuits/schematics, output documentation and procurement. NSIS was not
  checked and is not a release artifact. Geometry and specifications are not an
  electrical safety verification.
- Branch not merged into `main`; PR #3 remains draft; owner decision pending.

## Unreleased — Alpha 5 integration (`integration/alpha-5`)

- Unified desktop build: panel editor + IFC 3D workspace behind a workspace
  switcher; portable storage mode; OSS documentation set.
- Unified `.dinproj` container (panel `project.json` + `electrical/electrical.json`
  + `architecture/model.ifc`), backward-compatible with Alpha 4 `.json` projects.
- web-ifc + Three.js bundled into the single-file build (WASM inlined, offline).
- Desktop host: binary `.dinproj` open/save, NSIS installer, CSP extended only for
  inlined WASM (`wasm-unsafe-eval`, `connect-src data:`).
- Details and verification: `docs/alpha-5-integration.md`.

## Unreleased — documentation review (OSS-DOCS-FIX-01)

- No code, dependency, graphics or catalog-data changes.
- Anonymized private pilot references in public documentation (the pilot object is
  now "the reference pilot board"); private projects, estimates and customer data
  remain outside the repository.
- Restored the detailed technical history that the shortened README compressed:
  `docs/editor-history.md` (v0.1–v0.4.17, per-version evidence and limitations) and
  `docs/editor-guide.md` (usage, formats, verified limits).
- Corrected a factual error inherited from the former README: the editor renders
  entirely in SVG/React; `pixi.js` is declared but not imported and absent from
  the built HTML. Statements fixed in README, ARCHITECTURE, AI-DEVELOPMENT and
  THIRD_PARTY_NOTICES.
- Reworked `THIRD_PARTY_NOTICES.md`: code licenses separate from graphics and
  catalog data; Rust/Tauri PoC dependencies inventoried from `Cargo.toml`,
  `Cargo.lock` and registry manifests; no claim that rights to equipment artwork
  or CAD visuals are confirmed.
- Documented research branches that are not merged into `main`: portable Windows,
  large-board performance, `.dinproj`, PixiJS renderer, IFC/3D, OSS CI
  (`docs/research/branches.md`, summaries in ROADMAP/README/ARCHITECTURE).
- Rewrote `AI-DEVELOPMENT.md` to the confirmed multi-agent practice (owner, Codex,
  GigaChat, DeepSeek Flash/Pro, worktrees, review fixes, HTTP 429 hand-off, tests,
  cost records) with confirmed/assumed/not-claimed sections.
- Added `docs/README.md` — document index with status and a consolidation plan.

## Unreleased — documentation set (OSS-DOCS-01)

- No code, dependency, graphics or catalog-data changes.
- Added the public documentation set: `README.md` (EN), `README.ru.md`,
  `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `CHANGELOG.md`,
  `BUILD.md`, `ARCHITECTURE.md`, `AI-DEVELOPMENT.md`, `THIRD_PARTY_NOTICES.md`.
- Updated `ROADMAP.md` (current module status, desktop PoC evidence, research
  status; unchanged priorities).

## v0.4.17 — 2026-12-06 — terminal contact port annotation

- Per-contact X/Y and exit side for DIN terminals, edited on an enlarged view
  with numeric fields; IDs stay stable; connected wires reassign side/index and
  rebuild the lead, locked wires are protected. Annotation survives in the
  project JSON without the CAD pack.
- Local CAD pack: 26 CAD SKUs / 74 visually verified inlets (19 SKUs / 52 points
  added 2026-12-06); hints apply automatically only to new instances, existing
  instances change only on explicit apply. Screw heads and hidden/inlet ports
  are not annotated without evidence.
- 59/59 model tests, TypeScript and Vite. Verified on a copy of a real board:
  196 figures / 79 wires read without loss. The CAD pack and source CAD stay
  local and are not distributed.

## v0.4.16 — 2026-12-06 — local visuals from STEP

- Offline pipeline STEP → front orthographic projection → SVG, no CAD kernel in
  the app. Real hole/button/screw shapes and корпус relief; colours schematic.
  58 CAD models considered, 46 accepted after dimension and view checks
  (41 DKC, 5 EKF: 41 terminals + 5 accessories), 12 excluded on size mismatch.
- Changes graphics only — IDs, sizes, positions and connection points stay; the
  constructor can filter CAD figures. Pack is local, separate from Git and the
  shared build; `DIN_STUDIO_TERMINAL_VISUALS` opt-in.

## v0.4.15 — 2026-12-06 — EKF and DKC terminal catalog

- Built-in catalog of 926 unique terminal SKUs (648 DKC Nuputuk, 278 EKF
  JXB/JXB-ST and the 2026 booklet). 342 DIN terminals (206 DKC + 136 EKF) have
  confirmed width/length and own schematic SVG; wire points are schematic, not
  measured hole geometry.
- Brand/series/type/Article filtering, one preferred instance per SKU, historic
  IDs kept. Compact vertical terminal marking.
- 5 hold-downs and 21 end plates with confirmed dimensions; 425 accessories
  available for BOM selection without invented dimensions (157 with source-article
  matches; compatibility needs checking; no-DIN-space items occupy no rail).

## v0.4.14 — 2026-12-06 — first terminal-assembly constructor

- Assemblies from catalog items: search by manufacturer/Article, quantity,
  sorting, automatic designations XT1:1/XT1:2, width, group move. Connected
  terminal deletion blocked; BOM keeps individual Articles.
- EKF available source JXB-ST and end plates; six Articles without contact
  layout got explicitly schematic routing points for the verified pole count.
  DKC: five verified Nuputuk VPR Articles with own schematic graphics by
  official width/length. Not a full catalog.

## v0.4.13 — 2026-12-06 — parametric cross modules

- Independent bus rows, block and holder sizes, pitch, contact count/names/
  directions, protective cover. Built-in schematic graphics for canvas and
  print. Connected contacts keep stable IDs; deleting a connected contact is
  rejected; the cover can merge with the source block. One undo action.
- Verified on a copy of the reference pilot board: 4×7 and 4×15 blocks convert,
  197 → 196 figures
  (cover merged), 79/79 wires and both-end coordinates kept; JSON re-reads.
  Geometry is not a manufacturer-verified characteristic; electrical topology
  is not computed.

## v0.4.12 — 2026-12-06 — instance-specific parametric busbars and combs

- Single busbars (general/N/PE) and 1–4P combs editable on canvas: length,
  height, contact count, pitch, coordinates and direction, per-contact names.
  Schematic geometry on canvas and in print. Multi-row assemblies do not
  auto-convert.
- Connected contacts keep stable IDs; deleting a connected contact or changing
  a locked connection is rejected; one undo action. Poles/colours do not define
  electrical topology; parametric instances do not inherit unverified Articles
  and are grouped separately in the BOM.
- Verified on a real-board copy: 197 figures, 79 wires, N-bar 2→4 contacts,
  pitch 23→25 mm; comb 4P 12 teeth → 3P 14 teeth, 247.8 mm; connections kept,
  source files unchanged.

## v0.4.11 — 2026-12-06 — editable mounting frame

- Frame stores independent sizes, post width/gaps, DIN-rail offsets, length via
  offsets and per-rail height. Centre coordinate and pitch editable; adding
  finds free space; deleting keeps equipment and wires. Frame geometry drawn on
  canvas and in print.
- Optional equipment transfer by geometric rail belonging; blocked on overlap or
  locked layer; moving the whole frame moves contained figures. One undo.
- Verified: six original + three separate DIN rails → nine rows, 79 connections
  kept, original coordinates unchanged; add/delete/undo tested. Upright geometry
  is schematic; not a mechanical-fitness check.

## v0.4.10 — 2026-12-06 — imported-project original routes

- Project stores the original Visio orthogonal route and independent start/end
  labels. Moving the end device rebuilds the route; editing manual points frees
  it. User mounting figures can be graphic overlays with contacts (import a
  frame, busbars and covers without equipment conflicts).
- Verified on a user VSDX: 200 editable figures and 79 connections without lost
  links; 79/79 original orthogonal routes kept, max contact divergence 0.001 mm.
  Project data lives outside the repository. Visio formulas and service tags do
  not migrate; no electrical check.

## v0.4.9 — 2026-12-06 — automatic routing

- Orthogonal path search over visible free channels and obstacle boundaries;
  length, turns, overlaps and crossings are costed. Manual points, bundles and
  guides keep priority. Explicit warning when no route exists; no global
  optimum guarantee.
- The "Routes" button toggles detour/separation for automatic wires; new wires
  without explicit guides use it by default. Route results are cached.
- Dense-pack fixture (21 devices / 25 schematic connections,
  `tools/routing-fixture.mjs`): segments crossing foreign equipment 2 → 0; total
  exact overlap 1916 → 0 mm; length 5987 → 5956 mm. A software test, not a
  wiring diagram.

## v0.4.8 — 2026-12-06 — equipment parameters and variants

- Seven schematic base figures removed from the working program; the example
  uses catalog equipment. Real Visio mounting positions without a manufacturer
  are kept.
- 469 figures enriched with observed Visio property values (nominal, curve,
  leakage, type, etc.) from the local raw export (`DIN_STUDIO_VISIO_RAW` or
  `../Visio-import/raw`). ShapeSheet formulas are not evaluated; no new Articles
  generated.
- Own-figure variants and independently exported Articles from one stencil with
  equal sizes/contact geometry are selectable in properties; replacement keeps
  coordinates, device and connection identity; BOM gets the selected Article.
  No guarantee of electrical interchangeability.

## v0.4.7 — 2026-12-06 — contact labels and group operations

- "Contacts" shows contact names of all models; visible automatically while
  wiring. Box selection (full containment), Ctrl/Shift toggling, Ctrl+A for all
  visible unlocked figures; group drag keeps relative positions and manual
  points of internal connections; blocked on overlap/lock.
- Ctrl+d duplicates a figure/group to the right with new IDs, designations and
  internal connections, without external links; layer move, group delete and
  undo are one action.

## v0.4.6 — 2026-12-06 — embedded Visio library

- The standalone HTML build embeds 1372 Visio figures with SVG, dimensions and
  contacts; no import at start. The catalog is available in every project
  offline. Exact copies of embedded figures are excluded from the user catalog
  on old-project open; changed revisions and placed devices are kept.
- Reproducible build: put the full library JSON one level above the repo or set
  `DIN_STUDIO_LIBRARY` to an absolute path. Without it, the build warns and
  produces the base catalog only. The personal SVG collection is not in Git.

## v0.4.5 — 2026-12-06 — Visio catalog and compact workspace

- Compact top bar, full-height canvas, independently collapsible/resizable side
  panels, fit-to-figures scaling for the free canvas.
- Two catalog levels (manufacturer → type and type → manufacturer), independent
  filters, Article/series search, 100-per-page paging.
- IndexedDB for large projects (localStorage fallback; old data read on first
  run). Up to 3000 families; project file/pack up to 150 MB, SVG up to 2 MB,
  local `use` links without external resources.

## v0.4.4 — 2026-12-06 — batch import

- Simultaneous JSON manifests and linked SVG through "Import". v1 and v2
  (`svgFile` base figure + variants; embedded svg allowed). Unique SVG names,
  no paths. v2 requires `source` and `license`.
- Brand preview, counts of families/variants/new/existing; atomic import —
  ID conflict, missing/extra SVG or bad geometry reject the whole batch.
  Confirm first, then add; old projects are not rewritten.
- Limits: 2000 files / 50 MB per batch, 500 base families, 100 variants per
  family. Technical check only — not contact accuracy or rights. Manifest
  schema: `docs/figure-package.md`.

## v0.4.3 — 2026-12-06 — wire labels and separate routing lanes

- Label directly after the ferrule on a reserved straight vertical lead segment;
  adjustable width, colour, offset, text.
- Bundles with separate parallel axial lanes and adjustable pitch; automatic
  separation for wires between one device pair. Crossings visually separated by
  a light outline, no electrical connection.
- Square handles move a whole segment transversely between protected end
  segments; after drag they become manual points.
- PE and phase inheritance from connected contacts with an explicit phase;
  conflict keeps the fallback colour. No internal-device connectivity model, no
  safety check.

## v0.4.2 — 2026-12-06 — snapping and phase colours

- New project is a truly empty free canvas; generator and example separate.
- Boundary snap within 10 mm without gap ("Edges" toggle); Alt temporarily
  disables snap. Thin selection frame; contacts visible in "Wire" mode.
  Independent X/Y guide radii for free canvas.
- Phase colour: manual, auto by explicitly named L1/L2/L3/N contacts, or chosen
  phase; editable palette in the Wire tool, stored in JSON. Unknown/conflicting
  marking keeps the fallback colour; terminal numbers alone do not define a
  phase. Wiring-scheme presentation, not electrical verification.

## v0.4.1 — 2026-12-06 — wire ends and routes

- Separate graphics for the metal part and the coloured collar of the ferrule;
  common ferrule for a pair, branch after it. Labels on straight segments;
  contacts visible in wire mode or on device selection.
- Manual route points editable by mouse and by coordinates. Named bundle sets a
  common axis for separate wires. Simple obstacle detour picks a short
  rectangular route when available; complex obstacles are routed manually.

## v0.4.0 — 2026-12-06 — Wire tool settings

- Wire (W): монтажный провод, twisted pair (one/two cores) or interface cable;
  multi-core mode: all starts first, then ends in the same order; Esc cancels.
  Group is one undo/redo action. Base catalog only without the optional library.
- Colour, section, line width, rounding, marking (number, text, opposite
  terminal), label width/colour/offsets, separator, index and guides set before
  routing and editable afterwards; defaults remembered locally and included in
  the project JSON.
- Several wires per contact keep separate IDs, indices, routes and consumption;
  visual branches separate horizontally; contact shows connection count. НШВИ-2
  can be enabled for exactly two equal-section wires with allowed ferrules (BOM:
  one common + separate ferrules at other ends). Presentation and counting, not
  connection-admissibility verification.
- Section selection uses only user-verified B/C/D thresholds; absent a rule the
  manual section is kept with a notice. Ferrule colour manual or saved per
  system+section; no normative colour tables. Interface-cable core lists are
  manual, not a pinout.
- Routes use the nearest allowed X/Y guides within the search radius and
  recompute on device move. Lengths are orthogonal segments without installation
  allowance. 22 automatic tests at release.

## v0.3.1 — 2026-12-05 — library order

- Working catalog: 44 imported equipment/mounting models, 7 schematic base
  models and user figures. 29 technical fragments (wires, ferrules, empty
  labels, ambiguous busbar/assembly fragments) excluded from selection and BOM,
  kept in a compatible archive set for loading old projects only. Grouped
  catalog + category filter; no source-object name in the UI; old technical IDs
  and type fields auto-migrate to neutral names on JSON load.

## v0.3 — 2026-12-05 — own figures and library (initial GitHub import)

- "Own figure": card with manufacturer, series, Article, category, mm size,
  source and graphics right; own SVG upload or paste (safe SVG subset limits).
- Contacts with independent ID, local X/Y, direction, type and optional max
  section (descriptive fields, not connection-admissibility confirmation).
- Mechanical points and end lines with string-tag compatibility; free-canvas
  point–point/point–line snap within 5 mm; device overlap forbidden.
- Variants with own Article, parameters and optional artwork inherit base size
  and contacts; editing a used figure creates a new revision; saved instances
  and wires stay. Project JSON v3 includes the own library; v1/v2 readable.
- 11 automatic tests; browser: figure with two contacts, point, line and a
  variant, two instances placed, connected, BOM-checked; after reload the
  Articles and connection persisted.

## v0.2 — 2026-12-05 — layout core

- Standalone build `dist/index.html`. JSON v2 with v1 reader, free canvas
  (negative coordinates, technical limit ±100 000 mm), layers/sublayers
  (visibility/lock/BOM-exclusion), X/Y guides with figure snap, parametric
  mounting-field generator (computed корпус/frame/rail/door/plattron parts; not
  yet editable objects, not counted in procurement).
- 6 automatic tests; browser: 72-module board, three schematic devices, BOM,
  layer hide and BOM-exclusion.
- Rotation, figure editor, guide-based auto-routing, electrical check and real
  XLSX/PDF were explicitly later stages.

## v0.1 — initial

- Local switchboard layout prototype. Open `dist/index.html` in a browser; first
  run opens an example of two breakers and one wire. Equipment from the catalog,
  DIN-rail snap, wire between two contacts with colour/section, CSV BOM, browser
  print dialog (A4 fit, no 1:1 scale).

## Experimental prototypes (not releases)

- `poc/desktop` v0.5-alpha.1 (2026-12-07): isolated Tauri 2.13.0 + Rust MSVC
  host of the unchanged v0.4.17 HTML editor. Five scoped native project
  commands, no generic file plugin, no shell/network; 4 Rust tests (UTF-8,
  corrupt JSON, atomic replace, write error); release EXE built. Acceptance of
  save/import/print and the ADR remain open. Not integrated, not a release.
- 3D engine research (`docs/research/3d-engines.md`): candidates not run; no
  code, no dependency added.
- ЭТМ iPRO read-only research (`docs/integrations/etm.md`): owner-provided test
  account; no orders, no credentials in Git.

## Version-date note

Tag dates above are from `git for-each-ref`. Commits after v0.4.17
(2026-12-07: desktop PoC evidence, SVG memoization, file-first start screen and
scoped native Windows project I/O) are recorded in `docs/desktop-foundation.md`
and are not a numbered release.
