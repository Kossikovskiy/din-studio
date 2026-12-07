# DINPROJ container — proof of concept

> **Status: proof of concept, format NOT approved.** This is an isolated
> experiment for the research item in `../../docs/desktop-foundation.md`. It is
> not wired into the editor's save/open flow, the browser build and existing
> JSON projects are unchanged, and the on-disk format may still change. Treat it
> as input for review and a future ADR, not as a stable file format.

## Goal

A portable single-file archive for a panel project plus its non-JSON payload
(drawings, documents, snapshots), keeping full backward compatibility with the
current `panel-workbench` JSON project.

## Container layout

A `.dinproj` file is a ZIP archive (DEFLATE) with a fixed top-level layout:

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
verbatim and still opens through the existing `parseProject`. Only `manifest.json`
and `project.json` are required right now; the directory entries are created so
the intended structure exists.

### manifest.json

```jsonc
{
  "format": "din-studio-dinproj", // fixed container id
  "version": 1,                    // container format version (envelope)
  "projectVersion": 4,             // project schema version inside project.json
  "createdAt": "2026-12-08T00:00:00.000Z",
  "generator": "panel-workbench/dinproj-poc"
}
```

`version` is the archive envelope version; `projectVersion` mirrors
`project.version` and is informational. Migration of the embedded project is
delegated to `parseProject` (which already migrates v1→v4).

## API (`src/dinproj.ts`)

- `packDinproj(project, options?) -> { bytes, manifest }` — validates the project
  (via injected `parseProject`), writes the archive, enforces size limits.
- `unpackDinproj(bytes, options?) -> { project, manifest, entries }` — validates
  the envelope and entry paths, reads `project.json`, then validates/migrates the
  project via injected `parseProject`.
- `inspectDinproj(bytes, options?) -> { manifest, entries, projectBytes }` —
  reads the envelope and file list without parsing the project body (useful for a
  preview before opening).
- `validateEntryPath(name) -> { name, directory }` — the standalone entry-name
  guard (exported for testing).
- `DINPROJ_FORMAT`, `DINPROJ_VERSION`, `DINPROJ_DIRECTORIES`, `defaultLimits`.

The project validator is **injected** (`options.parseProject`) so the container
module has no hard dependency on the editor model and is easy to test. The real
application would pass `parseProject` from `src/model.ts`.

## Validation and security

The current JSON loader only sanitizes content; a ZIP adds path and size attack
surface, so the container enforces:

- **ZIP-slip / smuggling guard:** entry names may not be absolute, contain a drive
  letter or backslash, contain `.`/`..`/empty segments, or fall outside the fixed
  layout (`manifest.json`, `project.json`, and the six known directories).
  Service files are only allowed at the archive root.
- **Duplicate entries** with the same normalized name are rejected.
- **Entry count limit** (`maxEntries`, default 2000).
- **Archive size limit** (`maxArchiveBytes`, default 200 MB).
- **project.json size limit** (`maxProjectBytes`, default 150 MB, matching the
  existing HTML open limit) using the ZIP central-directory size when available
  to avoid blind decompression of a bomb.
- **CRC check** on load (`JSZip.loadAsync(..., { checkCRC32: true })`).
- Only `manifest.json` / `project.json` are inflated by default; other payload is
  not parsed unless explicitly requested.

Not handled here (host responsibility): atomic write/rename, fsync, backups,
filesystem permissions, and signing/encryption of the archive.

## Atomic save and recovery

Atomic and recovery guarantees belong to the host file layer, not the JS
container:

- Write the whole archive to a temp file in the **same directory**, flush
  (`fsync`), then rename over the target — a partially written file never
  replaces a good one. The existing Tauri `project_save` already does temp file +
  `sync_all` + persist for JSON; the same path can carry `.dinproj` bytes.
- Keep a `.bak` of the previous archive for recovery; on startup offer explicit
  restore rather than silently overwriting the original (consistent with the
  existing "local copy" recovery behavior).
- `poc/dinproj-format/demo.mjs` demonstrates the write-temp → fsync → rename
  pattern on Node for illustration only.

## Limits (defaults)

| Limit | Default | Purpose |
|---|---|---|
| `maxArchiveBytes` | 200 MB | compressed archive size |
| `maxProjectBytes` | 150 MB | `project.json` uncompressed size |
| `maxEntries` | 2000 | file count (zip-bomb by count) |

## Not done / open questions (for the ADR)

- Format is not approved; versioning policy for the envelope and payload dirs is
  provisional.
- Catalog/assets embedding policy (snapshot the catalog? reference by SKU/version?
  licensing) is undecided.
- Compression level, optional integrity/signing, encryption.
- How/when to embed large assets and whether to store duplicate artwork.
- UI integration (open/save/associate `.dinproj`) is intentionally **not**
  implemented — pending the desktop ADR and PoC acceptance.

## Run

```bash
npm test                                   # includes tests/dinproj.test.mjs
node poc/dinproj-format/demo.mjs           # pack → atomic write → read → verify
```

Tests live in `tests/dinproj.test.mjs` and exercise the real `parseProject`
(validation + legacy migration), ZIP-slip rejection, size limits and corruption.
