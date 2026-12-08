# AI development

DIN Studio is developed by one electrical-engineering specialist with several
AI agents. This file records how that works, what is measured, and what is
explicitly not claimed. It is a process description, not marketing, and not a
claim of audited results.

## Roles (as recorded in `AGENTS.md`)

- **Project owner** — one domain specialist (electrical engineering). Sets
  direction, priorities and boundaries; owns the final decision on license,
  releases and adoption of standards.
- **Codex** — leading architect and independent reviewer. Designs, checks the
  diff and accepts changes. Codex does not merge to `main`; changes arrive as
  commits on a branch and a Draft PR for review.
- **Local model** — takes small, isolated tasks with tests (per `AGENTS.md`:
  "локальной модели — небольшие изолированные задачи с тестами"), in its own
  branch and worktree.
- **GigaChat (Free, via Cherry Studio / local API)** — independent verification
  of *algorithms on public examples only*: no private source, no user projects,
  no paid/private data, no local models executed. Results are consultations,
  not authority: suggestions that conflict with recorded constraints are
  declined and the decline is recorded.

These are the agents used so far. Nothing here claims a particular provider,
popularity, or endorsement.

## Working rules (from `AGENTS.md`, restated for AI contributors)

- One task → one branch from current `origin/main` → one worktree → small
  verifiable commits → tests + build → commit → Draft PR. No merge, no
  force-push, no `main` edits, no working-branch deletion.
- Research tasks save original measurements, test data and reproduction
  instructions. Recorded measurements are never replaced by theoretical
  estimates.
- No unverified SKUs; no ShapeSheet/macro execution; no graphics without
  confirmed rights; stable IDs and migrations preserved.
- No passwords, tokens, user projects or closed customer data in Git, prompts,
  logs or Notion.
- Experimental prototypes (desktop PoC, 3D research, ЭТМ read-only research)
  stay isolated; not integrated without an agreed ADR and PoC.
- Architectural changes beyond the task boundary are left to the owner and
  Codex.

## Reproducible research

Research is recorded in `docs/` with the commands, versions, observed results
and limitations, so a later reader can repeat it:

- `docs/terminal-ports.md` — port-annotation algorithm, local CAD pilot table
  (26 CAD SKUs / 74 visually verified inlets), acceptance, and two GigaChat
  consultations with token counts (1683 tokens, 20.92 s, gateway estimate 0 ₽;
  8097 tokens by API data) and what was *not* accepted (universal depth/
  eccentricity thresholds without calibration; automatic classification of all
  holes is not claimed).
- `docs/terminal-visuals.md` — offline STEP → front orthographic projection →
  SVG pipeline, 58 considered / 46 accepted / 12 excluded, scale 22 px/mm,
  which points are factory-measured vs visually measured.
- `docs/terminal-catalog-audit.md` — EKF/DKC catalog coverage snapshot and
  matrix for v0.4.15.
- `docs/desktop-foundation.md` — Tauri desktop plan, the 2026-12-07 evidence
  (native release build, window and catalog shown; 59/59 model tests, 4/4 Rust
  tests, TypeScript/Vite; a 196-device copy micro-check: 30 recomputations
  2370 `wireRoute` calls / 16.4 ms vs 79 / 0.54 ms with result reuse — a
  measurement of one computation, **not** FPS and **not** final UI speed; the
  actual FPS on a large board was not measured).
- `docs/perf-large-boards.md` (load-research branch) — 200/500/1000 devices ×
  wires load research; raw outputs are retained under `tools/perf-fixtures/`
  (gitignored, deterministic).
- `docs/research/3d-engines.md`, `docs/integrations/etm.md`,
  `docs/figure-package.md` — formats and checks to perform, not results of
  finished integrations.

## Economics of agent development

The project treats the cost of agent work as a first-class, recorded quantity:

- Token counts, wall time and the requesting channel are written down next to
  each consultation in `docs/` (for example the terminal-ports and
  desktop-foundation records above). That is the observational data.
- Baseline tooling costs are visible from the repository itself: the dependency
  set is small (React, React DOM, PixiJS, lucide-react, Vite, TypeScript — see
  `THIRD_PARTY_NOTICES.md`); the standalone build is one HTML file; tests run
  on `node --test` with no paid services.
- Deterministic fixtures (`tools/perf-gen.mjs`) keep benchmarks reproducible
  without network and without paid runs; a benchmark result is the recorded
  number with its command line, not a comparison chart.

What is **not** claimed: no total project cost, no cost per feature, no
productivity ratio, no comparison with other teams or tools, and no forecast.
Such numbers would be invented. A future `docs/economics.md` may aggregate the
recorded per-task token counts; until it exists with measured data, this file
describes the practice only.

## Verification boundary

- GigaChat checks *algorithms on public examples*; it never receives private
  code, user projects or credentials, and never executes locally.
- Codex review is the acceptance gate for changes; local-model tasks are small
  and come with tests.
- `npm test` (59 passing on the current tree) and `npm run build` (exit 0,
  `dist/index.html` written) are the automated baseline every code change must
  re-run and report.
- Public statements about the project (README, docs, changelog) must match the
  measured state: implemented vs planned vs experimental are three different
  things, and this project does not blur them.
