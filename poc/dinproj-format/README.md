# DINPROJ container — proof of concept

> **Status: proof of concept, format NOT approved.** Isolated experiment for the
> research item in `../../docs/desktop-foundation.md`. Nothing here is wired into
> the editor's save/open flow; the browser build and existing JSON projects are
> unchanged. The on-disk format may still change.

## Goal

A portable single-file archive for a panel project plus its non-JSON payload
(drawings, documents, snapshots), keeping full backward compatibility with the
current `panel-workbench` JSON project.

## Container layout

A `.dinproj` file is a ZIP archive with a fixed top-level layout:

```
manifest.json          # envelope: format id, container version, project version, metadata
project.json           # the project, identical schema to the current JSON save
architecture/          # placeholder for architecture drawings/data (PoC: empty)
electrical/            # placeholder for electrical diagrams/data
panels/                # placeholder for panel/panel-part data
catalog/               # placeholder for a catalog snapshot
assets/                # binary assets referenced by the project (SVG, images)
documents/             # generated/attached documents (PDF, etc.)
```

`project.json` is exactly the current serialization
(`JSON.stringify(project, null, 2)`), so an old `.json` project can be embedded
verbatim and still opens through the existing `parseProject` (v1→v4 migration).
Only `manifest.json` and `project.json` are required; the directory entries are
written so the intended structure exists.

### manifest.json

```jsonc
{
  "format": "din-studio-dinproj", // fixed container id
  "version": 1,                    // container (envelope) version
  "projectVersion": 4,             // stored project schema version before migration
  "createdAt": "2026-12-08T00:00:00.000Z",
  "generator": "panel-workbench/dinproj-poc"
}
```

## API (`src/dinproj.ts`)

- `packDinproj(project, options?) -> { bytes, manifest }` — validates the project
  (via injected `parseProject`), writes the archive, enforces limits.
- `unpackDinproj(bytes, options?) -> { project, manifest, entries, preserved }` —
  validates the envelope and entry names, inflates only `manifest.json` and
  `project.json` under a hard byte budget, then validates/migrates the project.
- `inspectDinproj(bytes, options?) -> { manifest, entries, projectBytes, totalUncompressedBytes }`
  — reads the central directory and manifest only; the project body is never
  inflated (safe preview of untrusted files).
- `validateEntryPath(name, limits?)` — standalone entry-name guard.
- `preserved` / `options.preserve` — unknown-but-allowed entries carried as raw
  compressed payload so a re-pack does not lose them.
- `crc32`, `DINPROJ_FORMAT`, `DINPROJ_VERSION`, `DINPROJ_DIRECTORIES`,
  `defaultLimits`, `DinprojError`.

The project validator is **injected** (`options.parseProject`) so the container
module has no dependency on the editor model. The application would pass
`parseProject` from `src/model.ts`.

## Why not JSZip

The first PoC used JSZip and the review showed it cannot provide the required
guarantees for untrusted input:

| JSZip behaviour | Consequence |
|---|---|
| `checkCRC32: true` decompresses every entry (`lib/load.js` → `checkEntryCRC32`) | limits are applied after the whole archive has been expanded |
| entry names are normalized by `utils.resolve` before the caller sees them | `assets/../project.json` is collapsed to `project.json` and accepted |
| entries are stored in an object keyed by name | duplicate names are silently merged, last one wins |
| no bounded-inflate API; declared size compared only after decompression | a lying size header still allocates the full output |

Verified with the pre-fix code: duplicate names and `assets/../project.json` were
accepted, and corrupting one byte of an **unused** entry made opening fail —
proof that every entry had been inflated.

The container therefore uses a small built-in reader/writer limited to a strict
ZIP subset (single-disk, no ZIP64, no encryption, `store` and `deflate` only).
JSZip remains a **devDependency**, used by the tests to cross-check that our
archives are readable by a third-party implementation and to build hostile
fixtures.

## Threat model and enforcement

Limits are enforced on **bytes actually produced**, not only on ZIP metadata:

| Limit | Default | Enforced how |
|---|---|---|
| `maxArchiveBytes` | 200 MB | input length before parsing |
| `maxProjectBytes` | 150 MB | shared budget during inflate |
| `maxManifestBytes` | 1 MB | shared budget during inflate |
| `maxTotalBytes` | 256 MB | one budget for all inflated entries |
| `maxEntries` | 2000 | central-directory count |
| `maxNameBytes` | 512 | per-record name length |

The inflater counts output chunks and cancels the stream as soon as the budget is
exceeded, so peak memory is bounded by the limit (plus one chunk) even when the
declared uncompressed size is a lie. Besides that, the reader:

- rejects names that are absolute, contain a drive letter, backslash, NUL/control
  characters, `.`/`..`/empty segments, or trailing dots/spaces (Windows strips
  them, turning distinct names into one file);
- rejects any entry outside the fixed layout and any service file not at the root;
- rejects duplicate names **and** names that collide only by case (Windows FS);
- rejects names without the UTF-8 flag that contain non-ASCII bytes (avoids
  CP437/UTF-8 ambiguity);
- requires the local header name to match the central-directory name (smuggling);
- rejects multi-disk archives, ZIP64 markers, encrypted entries and compression
  methods other than `store`/`deflate`;
- verifies CRC32 per inflated entry, and reports truncated DEFLATE streams.

Payload entries (anything except `manifest.json`/`project.json`) are **never
inflated**. Their CRC is therefore not verified on open: checking it would
require exactly the decompression the budget is meant to prevent. If a consumer
needs verification, it must do so explicitly with its own limit.

## Atomic save and recovery (`host-write.mjs`)

Atomicity belongs to the host file layer, not to the JS container:

- write the whole archive to a uniquely named temp file in the **same directory**,
  `fsync`, then `rename` over the target — a crash or full disk never truncates
  the previous archive;
- on any failure the temp file is removed and the target is untouched
  (covered by a regression test);
- the previous version is copied to `<target>.bak` before the rename so a bad
  save can be recovered explicitly.

Windows: `rename` uses `MoveFileExW(REPLACE_EXISTING)` and replaces atomically on
the same volume; it can fail with `EPERM`/`EBUSY` while another process (indexer,
antivirus, open editor) holds the file — retry instead of truncating the target.
Temp and target must stay on one volume, otherwise the rename degrades to
copy+delete. The production host is Rust (`project_save` already uses
temp file + `sync_all` + persist); `host-write.mjs` is the executable reference
used by the PoC tests.

## Browser / Tauri compatibility

- No Node-only imports in `src/dinproj.ts` (asserted by a test); only
  `TextEncoder`/`TextDecoder` and `CompressionStream`/`DecompressionStream`.
- WebView2 (Chromium) supports `deflate-raw`; browsers without it can still read
  and write `store`-only archives (the writer falls back to storing entries).
- `host-write.mjs` and `demo.mjs` are Node-only and must not be bundled into the
  browser entry point.

## Limits of the PoC / open questions (for the ADR)

- Format is not approved; envelope versioning and payload directory semantics are
  provisional.
- No ZIP64: archives ≥4 GB or with ≥65535 entries are rejected by design.
- Catalog/assets embedding policy (snapshot vs reference, licensing) is undecided.
- Signing/encryption of the archive is out of scope.
- UI integration (open/save, `.dinproj` association) is intentionally absent.

## Run

```bash
npm test                              # includes tests/dinproj.test.mjs
node poc/dinproj-format/demo.mjs      # pack → atomic write → read → verify
```

`tests/dinproj.test.mjs` builds hostile archives (duplicates, traversal, ZIP64,
wrong CRC, ZIP bombs with lying headers, truncated streams) with small controlled
limits — no test allocates more than a few megabytes.
