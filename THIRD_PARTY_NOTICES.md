# Third-party notices

This file is an **inventory of the project's direct dependencies**, with the
version and license field observed in `node_modules/<pkg>/package.json` on the
current tree. It is not a finished notices archive: at release time the full
license texts of direct **and transitive** dependencies must be collected from
`node_modules/*/LICENSE` and bundled with the release. Until that is done, treat
this file as a buildable, honest index — not as legal text, and not as proof
that every distributed file's license has been checked.

The project's own code is intended to be released under Apache 2.0 (candidate;
the owner decides). No `LICENSE` file is added by this documentation set.

## Direct dependencies (embedded in `dist/index.html` by the single-file build)

Observed on the current tree (`npm ci` from `package-lock.json`):

| Package | Version | License field (as observed in node_modules) | Role |
| --- | --- | --- | --- |
| `react` | 19.3.1 | MIT | UI framework |
| `react-dom` | 19.3.1 | MIT | DOM renderer |
| `pixi.js` | 8.23.0 | MIT | wire-drawing acceleration (SVG fallback without it) |
| `lucide-react` | 1.87.0 | ISC | icons |

`react`, `react-dom`, `pixi.js` and the lucide icon set are bundled into
`dist/index.html` by `vite build` + `vite-plugin-singlefile`.

## Direct dev dependencies (not shipped to the browser runtime)

| Package | Version | License field (as observed in node_modules) | Role |
| --- | --- | --- | --- |
| `vite` | 8.4.1 | MIT | build/dev server |
| `vite-plugin-singlefile` | 2.3.4 | MIT | single-file output (build-time) |
| `typescript` | 7.0.2 | Apache-2.0 | type checking; type stripping in `npm test` |
| `@types/react` | 19.3.3 | MIT | types |
| `@types/react-dom` | 19.3.0 | MIT | types |

Dev dependencies appear in the repository's `node_modules` and build tooling;
they are part of the source-build toolchain and must be covered by notices at
release time even though they are not inside the browser artifact.

## Not present in the repository (explicitly kept out)

- The full Visio figure library (`DIN_STUDIO_LIBRARY`) — a private local file,
  selected by environment variable, not in Git, not in the default build.
- Raw Visio property exports (`DIN_STUDIO_VISIO_RAW`) — same.
- The local terminal CAD visual pack (`DIN_STUDIO_TERMINAL_VISUALS`) — same;
  built-in schematic graphics are the default and are project-owned.
- User projects, customer data, ЭТМ credentials, personal SVG collections — not
  repository content and not distributed.
- `poc/desktop/target`, `poc/desktop/dist` and generated schemas — gitignored,
  not distributed.

## Own assets

- `src/equipment-library.json`, `src/terminal-catalog.json` — project catalog
  data (observed/verified against official sources per the catalog audit in
  `docs/terminal-catalog-audit.md`; rights status of individual figure graphics
  is recorded in the figure card's `source`/`license` fields, and unverified
  graphics are neither added nor distributed).
- Schematic SVGs produced by the project, the JSON project format (v4 readers
  for v1–v3) and the figure-package format (`docs/figure-package.md`) are
  project work, not third-party material.

## What still has to happen before publication (owner's decision, not done here)

1. Confirm the own-code license (Apache 2.0 is the candidate) and add a
   `LICENSE` file only at the owner's decision.
2. Generate the complete third-party notices from the actual installed
   dependency tree at release time (license texts from `node_modules/*/LICENSE`,
   plus notices for `vite-plugin-singlefile` and any tool invoked in the
   release build). Transitive dependencies are not enumerated in this file.
3. Re-verify the observed license fields above against the versions actually
   shipped in the release build (they are pinned in `package-lock.json`; a
   lockfile bump changes both version and license field).
4. Confirm the rights status of any figure graphics that would be embedded, or
   ship the base catalog only.

## Known build-time advisory (recorded, not a license issue)

Vite 8 / Rollup emits a `MODULE_LEVEL_DIRECTIVE` advisory about the
module-level `"use client"` directive in `lucide-react` (`Icon.mjs`,
`context.mjs`). The build succeeds; the advisory is noted in `BUILD.md`.
