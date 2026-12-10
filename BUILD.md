# Build

Verified instructions for building, testing and packaging DIN Studio. Every
command below was actually run on the `origin/main` tree at commit
`fa96d74` (2026-12-07). Results are recorded as observed, not estimated.

## Prerequisites

- **Node.js 24** (the project targets Node 24; tests rely on the standard Node
  test runner and built-in TypeScript type stripping).
- npm (comes with Node). No global install step; dependencies are project-local.
- Optional, only for the full-library build: the private figure library JSON
  file and, for terminal visuals, the local CAD pack. They are **not in the
  repository** and are selected by environment variables (see below).

## Standard sequence

```powershell
npm ci             # install exact dependency versions from package-lock.json
npm test           # model tests
npm run build
```

The browser interaction smoke check is separate from `npm test` (see below).

## What `npm test` does and what was observed

- `package.json` → `"test": "node --test tests/"`.
- The test file reads `src/model.ts` source, strips TypeScript types with
  `node:module`'s `stripTypeScriptTypes` (Node 24), and imports it as data
  URL. It also reads `src/equipment-library.json` and `src/terminal-catalog.json`.
- Observed result on the current tree: `tests 59`, `pass 59`, `fail 0`,
  `duration_ms 1214.3578` (run in this worktree before the documentation commit).

## What `npm run build` does and what was observed

1. `tsc` — type-check (`tsconfig.json`: strict, noEmit, target ES2022,
   `vite/client` types).
2. `vite build` with `vite-plugin-singlefile` and `base: './'` — one standalone
   HTML file. The build log is a Vite/Rollup output; a known, non-fatal advisory
   appears about the module-level `"use client"` directive in `lucide-react`
   (`node_modules/lucide-react/dist/esm/Icon.mjs`,
   `context.mjs`) — it does not fail the build.
3. `node tools/embed-visio.mjs` — without `DIN_STUDIO_LIBRARY` it warns
   "Visio library is absent; building base catalog only" and exits 0. With the
   variable it validates the figure library (`format:
   panel-workbench-figures`, `version: 1`), enriches from `DIN_STUDIO_VISIO_RAW`
   (observed property names only, ShapeSheet formulas never evaluated), gzips
   and base64-embeds it into `dist/index.html` as
   `<script id="din-embedded-library">`.
4. `node tools/embed-terminal-visuals.mjs` — without `DIN_STUDIO_TERMINAL_VISUALS`
   it logs "No local terminal CAD pack; built-in schematic graphics remain
   available." With the variable it validates the pack (`format:
   din-studio-terminal-visuals`, `version: 1`, ≤ 500 visuals, ≤ 24 MB),
   gzips and embeds it as `<script id="din-terminal-visuals">`. The pack is
   never bundled by default.

Observed result on the current tree: `dist/index.html` **5,754.52 kB**
(gzip 1,189.52 kB), `built in 3.98s`, exit 0, base catalog only (no private
library, no CAD pack).

## Environment variables (all optional, all local-path selectors)

| Variable | Purpose | Default |
| --- | --- | --- |
| `DIN_STUDIO_LIBRARY` | Full Visio figure library JSON for the embed step | `<repo-parent>/DIN Studio — библиотека Visio.json` |
| `DIN_STUDIO_VISIO_RAW` | Raw local Visio property export directory (`.json`) for observed attributes | `<repo-parent>/Visio-import/raw` |
| `DIN_STUDIO_TERMINAL_VISUALS` | Local terminal CAD visual pack (never distributed) | none — absent means schematic graphics only |

## Development server

```
npm run dev        # Vite on 127.0.0.1 (vite.config.ts: server.host 127.0.0.1)
npm run preview    # vite preview --host 127.0.0.1
```

The served page and `dist/index.html` are the same editor. The standalone file
is the offline artifact: no server, no network, no account. Browser storage
(IndexedDB, localStorage fallback) holds a local working copy; the portable
JSON project file is the transfer format.

## Browser interaction smoke check (`npm run test:smoke`)

`npm test` runs model tests only. The panel-interaction smoke check drives the
built editor in a real browser and must be started explicitly:

```powershell
npm ci
npm run build
npm run preview -- --port 4173          # separate terminal; keep running
npm run test:smoke                      # report goes to a temporary directory
npm run test:smoke -- ./smoke-report    # optional report directory after `--`
```

Requirements:

- Node.js 24 and dependencies installed with `npm ci` (`playwright-core` is a
  dev dependency; no browsers are downloaded by npm).
- A built `dist/index.html` and a running preview/server at `APP_URL`
  (default `http://127.0.0.1:4173/`). The same check points at a dev server if
  `APP_URL` is set, but the recorded command above uses the standalone build.
- Google Chrome or Microsoft Edge at one of the paths probed by the script, or
  `CHROME_PATH` pointing to a Chromium/Chrome/Edge executable. The browser runs
  headless; no login, network account or telemetry is involved.
- An optional report directory must be passed after `--` (`npm run test:smoke -- <dir>`);
  without it a temporary directory is created. The script writes
  `panel-interaction-report.json` and a screenshot there, prints the report
  path and exits with code 1 if any check reports a problem.

The check covers module-grid placement, rail magnet on drag/zoom, undo/redo,
wire-end retargeting, visibility of the endpoint handles above device figures,
rejection of a drop on empty space, and fallback to free placement when a rail
is full. It is not part of `npm test` or `npm run build`.

## Tooling in `tools/` (scripts, not build steps)

- `embed-visio.mjs`, `embed-terminal-visuals.mjs` — called by the build (above).
- `export-visio.ps1` — opens Visio stencils **read-only with macros disabled**;
  requires desktop Microsoft Visio. `export-stencils.ps1` / `package-stencils.py`
  / `package_visio.py` — stencil packaging by manufacturer, `source`/`license`
  kept in the card. No ShapeSheet/macros execution.
- `visio_plan.py` — re-export plan for the embedded `src/visio-equipment.json`.
- `routing-fixture.mjs` — deterministic dense-pack routing test (21 devices / 25
  connections), present in this tree.
- `panel-interaction-smoke.mjs` — browser check wired to `npm run test:smoke`
  (requirements and commands above).
- Large-board load tools (`perf-gen.mjs`, `perf-measure.mjs`, `perf-cull.mjs`) and
  their generated fixtures (`tools/perf-fixtures/`) **are not in `main`**; they
  belong to the `perf/large-boards` research branch. A local untracked
  `tools/perf-fixtures/` directory must not be committed.
- `terminal-cad/` — local terminal CAD projection pipeline (offline; source CAD
  not in Git).

## Desktop proof of concept (`poc/desktop`) — separate, optional

- Isolated Tauri 2.13.0 + Rust MSVC host of the **unchanged** v0.4.17 HTML
  editor. No JS/Rust changes to the main editor; no native dependency is added
  to the browser build.
- Requires: MSVC build tools with Windows SDK, Rust stable MSVC
  (`x86_64-pc-windows-msvc`), WebView2 Runtime, and a prebuilt `dist/index.html`.
- Build: `./poc/desktop/build.ps1 -Html '../DIN Studio v0.4.17.html'` (or
  `-PrepareOnly` to stage and verify without compiling). Output, when the native
  build succeeds: `poc/desktop/src-tauri/target/release/din-studio-desktop-poc.exe`.
- The script copies bytes and verifies SHA-256 of the chosen HTML; it does not
  modify the original. A private local CAD build may be chosen only for local
  testing — never distributed in the EXE without permission.
- `poc/desktop/dist`, `target` and generated schemas are gitignored. The browser
  build is unaffected and remains supported. This is a PoC, not a release.

## Portable package and NSIS installer (Alpha 5, INFRA-0004)

Commands actually run on 2026-12-10 in `fix/portable-distribution` (Node
26.14.0, Rust 1.100.1, Tauri CLI 2.13.0; PowerShell 5.1, `npm.cmd` used because
`npm.ps1` is blocked by the local execution policy):

```powershell
npm.cmd ci
npm.cmd test
npm.cmd run build
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\poc\desktop\build.ps1 -Html .\dist\index.html -PrepareOnly
cd poc\desktop
npx.cmd --yes @tauri-apps/cli@^2 build
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\package-portable.ps1
```

Observed results after the REV-INFRA-0004 fixes: `npm test` 94/94;
`npm run build` produced `dist/index.html` 12 343 280 bytes;
`cargo check --locked` exit 0 with no warnings; `cargo test --locked` 44/44;
Tauri build produced `src-tauri/target/release/din-studio-desktop-poc.exe`
(11 621 888 bytes) and
`src-tauri/target/release/bundle/nsis/DIN Studio_0.5.0-alpha.5_x64-setup.exe`
(302 669 660 bytes, offline WebView2 installer, `installMode: perMachine`).

`package-portable.ps1` reads its version from `src-tauri/tauri.conf.json`
(`version` field, the single source used by Tauri) and verifies the finished ZIP
(`ARCHIVE_VERIFY=OK`: expected entries, flag contents, EXE size). It produced
`src-tauri/target/release/bundle/portable/DIN Studio_0.5.0-alpha.5_portable_x64.zip`
(4 854 668 bytes, SHA-256
`1CC13E21870977E88CDA15A3C516FED77B3B53BF15267F6C6589736C045C568F`) with the
EXE, `portable.flag` and `PORTABLE.txt`. The ZIP was unpacked to a folder with
Cyrillic characters and a space and launched successfully; all application data
and the WebView2 UDF stayed under `DINStudioPortable`. An isolated Standard-mode
run used a debug binary built with `TAURI_CONFIG` pointing at a temporary
directory, so the real user profile was not touched. Details and limits:
[docs/portable-mode.md](docs/portable-mode.md),
[docs/reports/REV-INFRA-0004.md](docs/reports/REV-INFRA-0004.md).

## Verification record (to repeat after changes)

After any code change: `npm test` (94 passing on the current Alpha 5 tree) and
`npm run build` (expect `dist/index.html` written, exit 0). The numbers above
are the baseline on `origin/main` at `fa96d74`; they are facts about that tree,
not promises about future trees — re-run and record the actual output.

## Not part of the build

- No updater, no signing step in the main code.
- The Windows installer is built separately from the desktop PoC host (see
  `docs/alpha-5-integration.md`): `npx @tauri-apps/cli@^2 build` from `poc/desktop`
  produces an NSIS installer (Alpha 5). It is not part of `npm run build`.
- No telemetry build step. The embedded build contains the application code and
  only the runtime packages actually imported (`react`, `react-dom`,
  `lucide-react`); `pixi.js` is declared in `package.json` but not imported, so
  it is not in the artifact (verified: the built HTML contains no `pixi` string).
  The optional figure library and terminal CAD pack are never embedded unless
  their variables are set. See `THIRD_PARTY_NOTICES.md`.
