# Contributing to DIN Studio

Thank you for your interest. DIN Studio is an open electrical CAD for residential
buildings, developed offline-first by one domain specialist with several AI
agents. This file describes how to work with the repository so that changes stay
small, verifiable and safe to review.

## Scope of welcome contributions

- Documentation fixes and translations.
- Tests, reproducible research, benchmarks and fixtures.
- Catalog data **only** from sources with confirmed rights, without invented
  SKUs, dimensions or contact layouts.
- Bug fixes in the existing editor (`src/`), without changing the data format
  schema without an agreed ADR.

Out of scope without prior agreement: integrating the 3D engine into the main
editor, the desktop shell, ЭТМ ordering, normative electrical checks, and any
change to user data handling that weakens the offline-first model.

## Development setup

1. Node.js 24. `npm ci`.
2. `npm test` — 59 model tests must pass before and after your change.
3. `npm run build` — must succeed; it writes `dist/index.html` (standalone).
4. One task = one branch from the current `origin/main`, one worktree, one
   commit for the change, Draft PR for review. Do not merge, force-push or
   delete working branches. `main` is not edited directly.

Verification is not optional: if you changed code, run the tests and the build
and report the actual results. Do not claim a check that was not run.

## Working rules (recorded in `AGENTS.md`)

- Small, verifiable steps. Do not change unrelated files.
- New dependencies, migrations and architectural decisions must be justified;
  check licenses of new dependencies before adding them.
- No unverified SKUs, no ShapeSheet/macros execution, no graphics without
  confirmed rights. Keep stable IDs, migrations and the autonomous HTML build.
- Do not place passwords, tokens, user projects or private customer data in
  Git. Personal figure libraries, raw Visio exports and the local terminal CAD
  pack stay outside the repository (selected by `DIN_STUDIO_LIBRARY`,
  `DIN_STUDIO_VISIO_RAW`, `DIN_STUDIO_TERMINAL_VISUALS`).
- Research tasks save the original measurements, test data and reproduction
  instructions. Recorded measurements are not replaced by theoretical estimates.
- Experimental prototypes stay isolated (`poc/desktop`, `docs/research/`) and
  are not integrated into the main editor without an agreed ADR and PoC.

## Code style

- TypeScript with `strict: true`, no `any` by habit; keep the existing patterns
  in `src/`. The single-file build (`vite-plugin-singlefile`) and the safe SVG
  subset are load-bearing — do not bypass them.
- Tests use the Node 24 test runner with TypeScript type stripping
  (`tests/model.test.mjs`). Add a test for behaviour you change.
- JSON project format: keep readers for older versions, keep stable IDs, bump
  the schema version deliberately and document the migration.

## Catalog and graphics

- Figures are not SKUs. A catalog position needs an official source, real
  dimensions, contact layout, source and license metadata. Mass import happens
  only after an audit; batch import is atomic and rejects conflicts, missing
  assets and unsafe SVG.
- Visio export tools open drawings read-only with macros disabled and never
  evaluate ShapeSheet formulas.

## Security

- Do not open network or shell permissions from the editor. The desktop PoC's
  five scoped project commands are the upper bound of native surface.
- Report vulnerabilities privately (see `SECURITY.md`); do not include secrets
  in an issue.

## Licensing

The project's own code is intended to be released under Apache 2.0 (candidate;
the owner makes the final decision). Until the license is decided, do not add a
`LICENSE` file, license headers or a CLA/DCO on your own — propose them for the
owner's decision instead. Third-party notices are inventoried in
`THIRD_PARTY_NOTICES.md`; update that inventory when a direct dependency changes.

## AI-assisted work

If you use AI agents, follow `AI-DEVELOPMENT.md`: Codex designs, checks the
diff and accepts changes; a local model handles small isolated tasks with
tests; GigaChat may verify algorithms on public examples only — no private
code, user projects or credentials in prompts, no local models executed. Record
token counts, commands, versions, results and limitations in `docs/`.
