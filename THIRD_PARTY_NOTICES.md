# Third-party notices

Inventory of third-party components observed on the current tree
(`origin/main`, commit `fa96d74`). Sections are deliberately separate: **code
licenses** (JavaScript, Rust) are one thing, **graphics and catalog data** are
another, and the latter are **not confirmed**. This file is an inventory and a
release checklist, not legal text, and it does not claim that rights to any
equipment artwork, CAD visual or catalog dataset are confirmed.

The project's own code is intended to be released under **Apache 2.0 as a
candidate**. The owner makes the final decision; no `LICENSE` file, header or
CLA/DCO is added by this documentation.

## 1. JavaScript runtime code actually bundled

Verified by import tracing in `src/` (`grep` for imports) and by the built
artifact: `dist/index.html` contains only these runtime libraries.

| Package | Version | License field (from `node_modules/<pkg>/package.json`) | Role |
| --- | --- | --- | --- |
| `react` | 19.3.1 | MIT | UI framework |
| `react-dom` | 19.3.1 | MIT | DOM renderer |
| `lucide-react` | 1.87.0 | ISC | icons (the icon set is ISC) |

Imports observed: `react` (all components), `react-dom/client`, `lucide-react`
(`main.tsx`). No other runtime package is imported.

## 2. Declared but not used, not bundled

| Package | Version | License field | Status |
| --- | --- | --- | --- |
| `pixi.js` | 8.23.0 | MIT | declared in `package.json`; **no import in `src/`**; the string `pixi` does not occur in the built `dist/index.html` (0 matches) |

Consequence: the library is not part of the distributed HTML artifact and is not
part of the runtime security surface. Earlier documentation claimed PixiJS wire
acceleration; the code does not do that (see `ARCHITECTURE.md`). Removing the
dependency is a code change and out of scope for this documentation task.

## 3. Development toolchain (not shipped in the browser artifact)

| Package | Version | License field | Role |
| --- | --- | --- | --- |
| `vite` | 8.4.1 | MIT | dev server and bundler |
| `vite-plugin-singlefile` | 2.3.4 | MIT | single-file output (build-time plugin) |
| `typescript` | 7.0.2 | Apache-2.0 | type checking; type stripping in `npm test` |
| `@types/react` | 19.3.3 | MIT | type declarations |
| `@types/react-dom` | 19.3.0 | MIT | type declarations |

Notices for the build toolchain are still required for a source release, even
though these packages are not inside `dist/index.html`.

## 4. Rust / Tauri dependencies (desktop proof of concept only)

`poc/desktop/src-tauri/Cargo.toml` declares:

| Crate | Manifest requirement | License field (from the local cargo registry sources) |
| --- | --- | --- |
| `tauri` | `2` (resolved 2.13.0) | `Apache-2.0 OR MIT` |
| `tauri-build` | `2` (resolved 2.8.0) | `Apache-2.0 OR MIT` |
| `rfd` | `0.17` (resolved 0.17.2) | `MIT` |
| `tempfile` | `3` (resolved 3.27.0) | `MIT OR Apache-2.0` |
| `serde` | `1` (resolved 1.0.229) | `MIT OR Apache-2.0` |
| `serde_json` | `1` (resolved 1.0.156) | `MIT OR Apache-2.0` |

`Cargo.lock` currently resolves **422 package entries**, including
platform-specific crates for macOS, Linux/GTK and Android that are not part of a
Windows build. Transitive licenses were **not** individually collected here.

Status: the desktop PoC is an **isolated experiment, not a release and not
distributed**. If it is ever distributed (EXE artifact or installer), a complete
Rust notices file must be generated from `Cargo.lock` for the exact target, and
the dual `Apache-2.0 OR MIT` terms of `tauri`/`tauri-build` must be respected
(attribution plus license text).

## 5. Graphics, catalog data and figure libraries — rights NOT confirmed

This section is separate from code on purpose.

- **Project-made schematic SVG** (base figures, parametric busbars/combs, cross
  modules, frames, terminals) — produced for this project. Individual figure
  cards carry `source` and `license` fields; batch import (v2) requires both.
- **Visio figure library** (1372 figures, embedded only when
  `DIN_STUDIO_LIBRARY` points to a private local file) — **not in the
  repository, not distributed**. Rights status of individual figures is not
  documented and **is not claimed to be confirmed**; the archived note is that
  the origin of this graphics must be verified before distribution.
- **Terminal catalog data** (926 unique SKUs, DKC Nuputuk / EKF JXB, JXB-ST) —
  compiled from official public catalog sections. SKU codes, widths and lengths
  are catalog facts; the **schematic SVG artwork is project-made** and the wire
  points are schematic, not measured geometry. Publication of the dataset itself
  was not cleared by its sources — the owner keeps the existing library and
  decides about distribution.
- **Local terminal CAD visual pack** (STEP-derived orthographic projections,
  46 accepted visuals / 26 annotated SKUs) — from manufacturer CAD files,
  selected by `DIN_STUDIO_TERMINAL_VISUALS`. **Not in Git, not in the default
  build, not distributed.** No license or permission document for redistribute
  was produced in this project; that absence is recorded, not glossed over.
- **Raw Visio property exports** (`DIN_STUDIO_VISIO_RAW`) — private local data,
  not distributed.

Rule kept by the project: no graphics without confirmed rights, no invented SKUs
or dimensions, ShapeSheet formulas and macros are never executed. The libraries
the owner already maintains stay in place; this documentation neither removes,
replaces nor splits them into public/full builds.

## 6. Release checklist (owner's decision; not done here)

1. Decide the own-code license (Apache 2.0 is the candidate) and add `LICENSE`
   only at that decision.
2. Generate complete third-party notices from the actual installed trees:
   `package-lock.json` (npm, all transitive) and `Cargo.lock` (cargo, Windows
   target only) with license texts.
3. Re-verify the license fields above against the versions actually shipped
   (lockfile bump changes both version and field).
4. Decide, and record in writing, the rights status for: the Visio figure
   library, terminal catalog dataset, and manufacturer CAD projections. Until
   then ship the base catalog and project-made schematic graphics only.
5. Confirm that private assets (`DIN_STUDIO_LIBRARY`, `DIN_STUDIO_VISIO_RAW`,
   `DIN_STUDIO_TERMINAL_VISUALS`, user projects, ЭТМ credentials) are absent
   from the published tree and from the release artifact.
6. Record the build-time advisory (`MODULE_LEVEL_DIRECTIVE` about `"use client"`
   in `lucide-react`) as a known non-fatal note — it is not a license issue.

## 7. What is not claimed

- No statement that any redistributable right to manufacturer artwork, CAD
  projections or equipment datasets has been confirmed.
- No statement that transitive dependency licenses were reviewed.
- No statement that the Rust/Tauri stack has been cleared for distribution.
