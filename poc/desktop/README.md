# Windows Desktop PoC (v0.5-alpha.1)

Isolated Tauri 2 host of the unchanged v0.4.17 HTML editor. No JS/Rust changes to the main editor; no plugins, native filesystem API, custom IPC commands, updater or installer. The application identifier is separate from any future production version. This is a compatibility experiment, not a release.

## Prerequisites
- Microsoft C++ Build Tools with Desktop development with C++ and Windows SDK
- Rust stable MSVC (x86_64-pc-windows-msvc), Cargo
- WebView2 Runtime (Windows 10/11)
- Existing built standalone HTML, generated from the root browser project. No local private assets in Git.

Official documentation: https://v2.tauri.app/start/prerequisites/ and https://v2.tauri.app/security/csp/

## Build
From repository root in PowerShell, explicitly choose the exact HTML:
```powershell
./poc/desktop/build.ps1 -Html '../DIN Studio v0.4.17.html'
```
Output: poc/desktop/src-tauri/target/release/din-studio-desktop-poc.exe (only if native build succeeds).
Use -PrepareOnly to stage and verify HTML without compiling. The generated dist, target and schemas are ignored. The build script copies bytes and verifies SHA-256; it does not modify the original HTML. A private local CAD build can be chosen only for local testing, never distributed in the EXE without permission.

## Security and acceptance
- No Tauri frontend global API, no permission grants and no registered custom commands; this is not proof that the internal IPC bridge does not exist. Bundled frontend assets only; Tauri CSP processing supplies inline script hashes/nonces, inline CSS required by React, data/blob images allowed, no external network origins granted.
- Native browser file input/download behavior needs verification; do not claim a native save-as API.
- Smoke test: launch without server, inspect catalog, create blank project, add two apparatus, connect contacts, undo/redo, save JSON and reopen, import allowed catalog, print and reload; verify previous project is not modified.
- Compare browser and WebView2 behavior, startup and memory; verify that CSP does not break SVG/PixiJS rendering and user data cannot reach privileged native APIs.
- Record errors and observations before accepting an ADR. Browser build stays supported.

## Alpha 4 update
The original zero-IPC experiment has gained five narrowly scoped project commands. See ../../docs/desktop-foundation.md. No generic file plugin: native state holds paths from dialogs/recent records. The frontend validates project content before accepting the path. Browser fallback remains available.
