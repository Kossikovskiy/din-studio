# AI-assisted development

How DIN Studio is actually developed: one project owner, several AI agents,
separate worktrees, independent review, task hand-off between models, tests and
cost records. This file separates **confirmed practice** (visible in commits,
branches and recorded notes) from **assumptions** and from things that are
**not claimed**. No statistics, user counts, popularity or productivity numbers
are invented here.

## 1. Roles

| Role | Who | What it does (confirmed) |
| --- | --- | --- |
| Project owner | one electrical-engineering specialist | Sets direction and priorities, owns product decisions, license decision, distribution and public release. Accepts results. |
| Leading architect / reviewer | Codex | Designs, reviews the diff, checks tests and build, accepts or rejects changes. Works in its own worktree (`review-dev`). |
| Consulting agent (GigaChat) | GigaChat Free via Cherry Studio / local API; `GigaChat-4-708B-A41` via a public-only MCP gateway | Independent verification of algorithms **on public examples**, architectural questions, small code-reading tasks. Never receives private source, user projects or credentials; no local models executed. |
| Isolated-task agents (DeepSeek) | DeepSeek Flash and DeepSeek Pro sessions | Independent PoC branches (`deepseek/dinproj-format`, `deepseek/pixi-renderer`, `deepseek/ifc-viewer`), each with its own scope, tests and review fixes. |
| Other | `gptoss/dev` branch exists | Contains no commits of its own relative to `main`; no result to report. |

Confirmed by repository state: branch names and commit history (`deepseek/*`,
`gigachat/*`, `gptoss/dev`), worktrees under `.codex/worktrees/`
(`deepseek-dev`, `gigachat-dev`, `review-dev`), and fix commits whose subjects
state that review findings were addressed
(`fix(dinproj): address independent review findings`,
`fix(pixi): address review and benchmark findings`,
`fix(ifc): address security and geometry review findings`,
`fix(portable): improve storage and migration reliability`).

What is **not** confirmed: which exact model version produced each commit,
per-agent output volumes, or any ranking of the models.

## 2. Isolation: one task, one branch, one worktree

- Every independent task gets its own branch from the current `origin/main` and
  its own Git worktree, so parallel agents never share a working tree.
- A task is not a merge request by itself: the branch carries the commit(s) and
  a Draft PR for review. No agent merges, force-pushes, rebases shared history or
  deletes working branches; `main` is not edited directly.
- Prototypes are isolated by directory as well: `poc/desktop`, `poc/dinproj-format`,
  `poc/pixi-renderer`, `poc/ifc-viewer`. Research documents live on their branch
  (see `docs/research/branches.md`) and enter `main` only with the work.
- Local, non-distributable material (figure libraries, raw Visio exports, CAD
  visual packs, user projects) is selected by environment variable and never
  committed, so an agent working in a worktree cannot leak it into a branch.

## 3. Independent review

- Codex reviews the diff of every branch; fixes arrive as separate commits that
  name the review outcome in the subject line (examples in §1). The reviewed
  claims stay in the branch documentation, e.g. the v2 benchmark methodology in
  `docs/research/pixi-renderer.md`, which lists the defects of its own first
  version and their corrections.
- Review is also done by the owner against the task text: documentation tasks are
  checked for "implemented vs planned" separation, privacy, and license
  statements.
- GigaChat consultations are advisory. When a suggestion conflicts with a
  recorded constraint it is declined **and the refusal is recorded** — for
  example, the advice to change the semantics of hidden obstacles and demand
  per-wire cache invalidation was not accepted because routing groups by the
  whole project (`docs/desktop-foundation.md`, 2026-12-07).

## 4. Hand-off between models (including HTTP 429)

The agents run on different providers and quotas, so task hand-off is a normal
part of the process, not an exception:

- A model that returns **HTTP 429** (rate limit) does not block the task: the
  work is either retried as a smaller task or handed to another model, and the
  outcome is written into the task notes.
- Confirmed example: with GigaChat Free the first request returned 429; the
  retried, reduced task on regression scenarios succeeded (1092 tokens recorded
  in `docs/desktop-foundation.md`).
- Hand-off rule: the receiving agent gets the task statement, the constraints
  and the acceptance commands — not a private transcript, private code or user
  data. A hand-off never widens access: public-example-only stays
  public-example-only, and a PoC branch stays isolated.
- Confirmed example of cross-model continuation: the large-board performance
  research is a GigaChat-led branch (`perf/large-boards`), while the renderer
  comparison that answers the same performance question is a DeepSeek-led branch
  (`deepseek/pixi-renderer`) — two independent results on one problem, neither
  merged into `main`.

## 5. Tests and acceptance

- Baseline for any code change: `npm test` (59 model tests on the current tree)
  and `npm run build` (exit 0, `dist/index.html` written). Desktop changes add
  `cargo test --locked` (4 Rust tests in the PoC).
- Tests must be added for changed behaviour; catalog and geometry changes need
  data-level checks (unique SKUs, complete dimensions, stable IDs, preserved
  connections).
- Acceptance is factual: commands and their observed output are pasted into the
  report (`tests 59, pass 59, fail 0`, build size, browser checks). A check that
  was not run is not claimed; the FPS of large boards, for example, is explicitly
  marked as not measured.
- Deterministic fixtures keep benchmarks reproducible offline and without paid
  runs: `tools/routing-fixture.mjs` is in `main`; `tools/perf-gen.mjs` and the
  other load-measurement tools live in the `perf/large-boards` branch.

## 6. Cost control and recorded economics

- Token counts of consultations are recorded next to the task, with the channel
  that produced them: 1092, 3513, 4879 tokens (GigaChat Free via Cherry Studio),
  1683 tokens / 20.92 s with a gateway estimate of 0 ₽ (public-only gateway),
  8097 tokens by API data (local API). These are observations, not a budget.
- Cost discipline is structural: free tiers and public-only gateways are used
  for consultation, deterministic local fixtures replace paid benchmark runs, the
  dependency set is small, and the whole browser build is one offline HTML file.
- There is **no** aggregated cost-per-feature figure, no total project cost, no
  comparison with other teams, and no forecast. Producing such numbers would
  require measured data that does not exist in the repository; when an aggregate
  is written, it must cite the recorded per-task entries it sums.

## 7. Confirmed vs assumed vs not claimed

**Confirmed (in commits, files, recorded notes):** owner/Codex/agent split of
roles; worktree isolation; branch-per-task; review-fix commits; the 429 case and
its retry; recorded token counts; passing test/build baseline; isolation of PoCs
and private assets; declines of unsuitable advice.

**Assumed (stated as working hypotheses, not verified):** that independent
agents catch different classes of defects (observed in individual cases, not
measured systematically); that small isolated tasks are cheaper than one large
session (plausible from recorded usage, not proven by a controlled experiment).

**Not claimed:** model superiority, productivity multipliers, user or adoption
figures, contribution statistics, commercial outcomes, or that AI output is
accepted without human decision — the owner decides, Codex reviews, and every
public statement is checked against measured state.
