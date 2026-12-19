## Description

<!-- What this change does and why. Link the issue it addresses. -->

## Type of change

- [ ] Bug fix
- [ ] Feature (requires a linked, accepted feature request)
- [ ] Documentation
- [ ] CI / infrastructure / tooling (no application behaviour change)
- [ ] Refactor (no behaviour change)

## Scope

- [ ] Browser build (`npm run build`, standalone HTML) — the supported build
- [ ] Desktop PoC (`poc/desktop`) — isolated experiment, not a release
- [ ] Tests / tooling only
- [ ] No application code changed

## Verification

Record the commands you actually ran and their real output. Do not claim a
check that did not run.

- `npm ci` — (ran / not applicable)
- `npm test` — (result, for example `tests 59, pass 59, fail 0`)
- `npm run build` — (result: `dist/index.html` written, exit code)
- Rust/Tauri PoC: `cargo check` / `cargo test` / EXE build — (ran / not part of this change)
- Manual check performed: (what, on which data — no private data)

## Security and privacy

- [ ] No new secrets, tokens or user data are committed or logged
- [ ] No new network endpoints or permissions are granted to untrusted content
- [ ] Any file-format change keeps existing projects opening without loss
- [ ] No unreviewed electrical-safety or normative claims are added

## Checklist

- [ ] Only files relevant to this change are touched
- [ ] `tools/perf-fixtures/` and other local-only data are not committed
- [ ] No dependencies were added or upgraded without agreement (Dependabot handles version bumps)
- [ ] No auto-merge, release publishing, or repository setting changes are included
- [ ] The diff is small enough to review; unrelated changes belong in their own PR
