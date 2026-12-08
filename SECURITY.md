# Security policy

DIN Studio is offline-first: the editor performs no telemetry, requires no
network and no cloud account. Project files are data, not executables. Treat
this file as a stated policy and a reporting guide, not as a completed security
audit.

## Supported versions

| Version | Status |
| --- | --- |
| `v0.4.17` (browser standalone `dist/index.html`) | Current stable, supported |
| `v0.5-alpha.1` (`poc/desktop`) | Experimental proof of concept, **not** supported, not a release |
| Earlier `v0.4.x` tags | Superseded; historical reference only |

Desktop support beyond the PoC is decided only after the ADR; do not assume it.

## Reporting a vulnerability

- Open an issue for ordinary bugs. For security-sensitive reports, describe the
  issue **without secrets or exploit details** and mark it for the project
  owner; the owner decides the disclosure path.
- Do not include passwords, tokens, real customer projects, credentials
  (`ETM_LOGIN`/`ETM_PASSWORD`), private figure libraries or local CAD packs in
  any report, log or test fixture.
- Fixes follow the normal contribution flow: branch from `origin/main`, tests
  and build must pass, Draft PR for review. No merge to `main`.

## Data handling

- Projects are stored as JSON files (portable) and a local browser copy
  (IndexedDB, localStorage fallback). The desktop PoC additionally keeps up to
  12 recent file paths in Windows app data, held in Rust, never in JavaScript
  or the page.
- Opening validates UTF-8/JSON with a size cap (150 MB in the PoC) before
  accepting the path; saving writes through a temporary file in the same folder
  (`sync_all`, `persist`) and does not change the current path on failure.
- Imported SVG is restricted to a safe subset: scripts, event handlers,
  external references (`image href`, `url(...)`, `use` with external targets),
  entities and foreign content are rejected. The figure package import is
  atomic — a conflict, missing asset or unsafe SVG rejects the entire batch.
- No network permission is granted to imported content, and the desktop PoC
  grants no shell and no arbitrary-path file access from JavaScript.

## Secrets and credentials

- Never commit `.env` files, tokens, passwords or user/customer data. Not in
  Git, not in issues, not in logs, not in Notion, not in the browser.
- ЭТМ (iPRO) access lives only in a protected environment, read-only, until the
  owner explicitly permits more. Do not test it against a real order.
- Environment variables used by the build (`DIN_STUDIO_LIBRARY`,
  `DIN_STUDIO_VISIO_RAW`, `DIN_STUDIO_TERMINAL_VISUALS`) select **local paths**;
  they are not distributed assets and must never be bundled into `dist`.

## Known limitations (not hidden)

- Orthogonal wire lengths do not include installation allowance; routing is not
  guaranteed globally optimal.
- Geometry and BOM output are not electrical safety verification and must not be
  presented as normative confirmation.
- The desktop PoC is a compatibility experiment: its five scoped commands are
  not proof that the internal IPC bridge cannot be reached, and native browser
  file-input/save-as behaviour needs verification. CSP is bundled-assets-only
  with no external network origins, but inline CSS is required by React.
- Load behaviour on very large boards is measured in isolation
  (`docs/perf-large-boards.md` on the research branch); it is not an interface
  FPS claim.

## Fixes and disclosure

Security fixes are developed in the open on a branch like any other change, but
the report itself stays with the owner until fixed. After a fix lands, record
the version and the factual scope in `CHANGELOG.md`.
