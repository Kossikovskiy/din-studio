# DIN Studio

**English** | [Русский](README.ru.md)

**Offline CAD for electrical design in private homes and small buildings.**

From switchboard layouts to electrical points, spatial cable routing, electrical schematics and complete project documentation — in a single application.

The project is developed by a domain specialist with a team of AI agents. Priorities include accurate data, everyday usability, offline operation, reproducible verification and project data integrity.

[Current roadmap](https://github.com/Kossikovskiy/din-studio-knowledge/blob/main/02%20%E2%80%94%20%D0%94%D0%BE%D1%80%D0%BE%D0%B6%D0%BD%D0%B0%D1%8F%20%D0%BA%D0%B0%D1%80%D1%82%D0%B0/%D0%94%D0%BE%D1%80%D0%BE%D0%B6%D0%BD%D0%B0%D1%8F-%D0%BA%D0%B0%D1%80%D1%82%D0%B0.md) · [Knowledge base](https://github.com/Kossikovskiy/din-studio-knowledge) · [Architecture](https://github.com/Kossikovskiy/din-studio-knowledge/blob/main/01%20%E2%80%94%20%D0%90%D1%80%D1%85%D0%B8%D1%82%D0%B5%D0%BA%D1%82%D1%83%D1%80%D0%B0/%D0%9E%D0%B1%D0%B7%D0%BE%D1%80.md) · [Documentation requirements](docs/output-documentation.md)

## Project status · December 13, 2026

> **Active development, alpha.** The switchboard editor is the main working module. Alpha 6 has been accepted by the project owner for practical use; no official public release has been announced. Alpha 7 is a candidate for further stabilization, not an accepted version. Subsequent stages are plans, not implemented functionality.

| Branch | Purpose |
| --- | --- |
| [main](https://github.com/Kossikovskiy/din-studio/tree/main) | Historical v0.4.17 editor baseline; not the current integration build |
| [integration/alpha-6](https://github.com/Kossikovskiy/din-studio/tree/integration/alpha-6) | Accepted Alpha 6 working build; Windows 0.6.0-alpha.6 |
| [integration/alpha-7](https://github.com/Kossikovskiy/din-studio/tree/integration/alpha-7) | Alpha 7 infrastructure candidate based on Alpha 6; final acceptance pending |
| Research and backup branches | Isolated experiments and recovery; not automatically part of the accepted version |

For practical use, refer to the accepted Alpha 6 rather than the npm package version or the contents of main. Before development, verify the task's current baseline and commit SHA in the knowledge base.

## Features of the accepted Alpha 6

### Switchboard editor

- Parametric enclosures, frames, DIN rails, mounting plates and cable ducts.
- Equipment catalog, custom shapes, product variants and contact position editing.
- Terminal block assemblies, busbars, comb busbars, distribution blocks and accessory selection.
- Internal switchboard wiring: manual waypoints, orthogonal routes, segment editing, labels and length calculation.
- Grouping, selection, alignment, equal spacing, copy and paste, layers, locking and undo/redo.
- Configurable side panels, property inspector, context menus and precise positioning in millimeters.
- Bill of materials and print view.

### Files and working environment

- Standalone HTML and Windows Portable based on Tauri 2 / WebView2.
- Project opening and saving, support for legacy JSON v1–v4, local recovery and portable data mode.
- Integrated initial IFC/3D module and DINPROJ container for storing switchboard data, electrical workspace data and IFC together. This is an early integration, not a finished Project Core or a finalized file format standard.
- No mandatory server, cloud account or internet connection.

### Catalog and limitations

The Alpha 6 base library audit identified 412 models (410 visible in the panel after filtering two duplicates) and 926 unique terminal product records. The audit was accepted with corrections; discrepancies in graphical dimensions and gaps in source documentation still need attention.

The external Visio library (1,372 shapes) and CAD visuals are stored outside Git. Do not distribute third-party graphics without verifying usage rights. Geometry, contact positions and bills of materials do not certify electrical compatibility.

Known limitations include an open group-to-DIN-rail binding defect, pending acceptance of smart guides and the Alpha 7 interface, and the absence of complete building-scale spatial routing and electrical validation. Switchboard cable ducts are not an automatic building routing graph.

[Alpha 6 report](https://github.com/Kossikovskiy/din-studio/blob/integration/alpha-6/docs/integration/alpha-6.md) · [Alpha 7 candidate scope and verification](https://github.com/Kossikovskiy/din-studio/blob/integration/alpha-7/docs/integration/alpha-7.md) · [AUD-0001: acceptance report](https://github.com/Kossikovskiy/din-studio/blob/integration/alpha-7/docs/audits/AUD-0001-ACCEPTANCE.md)

## Target application structure

Workspaces will use a shared project model rather than separate, disconnected files.

| Module | Intended purpose |
| --- | --- |
| Project / Project Core | Buildings, storeys, spaces, multiple switchboards, identifiers, relationships and persistence |
| Architecture | Import of existing IFC models, 2D and 3D views |
| Electrical points | Sockets, switches, lighting, automation, multi-gang assemblies and dimensional constraints |
| Routing | Manual and semi-automatic routing of individual cables along shared permitted paths |
| Switchboards | Mounting layouts and internal connections |
| Schematics | Single-line and multi-line diagrams, conductor connections in junction and device boxes |
| Bill of materials | Equipment, installation products, cables and connection accessories |
| Documents | Consistent plans, wall elevations, diagrams, schedules and drawing sheets |

Standalone switchboard design, independent schematic editing without IFC, and comprehensive building design are planned. All modules will use one shared product catalog. DINPROJ is the selected direction for a portable project format; its precise specification and compatibility between shared catalog versions still require architecture decision records (ADRs). Catalog updates must not silently alter existing projects.

## Roadmap

The scope of Alpha 7–11 was provisionally agreed by the project owner on December 13, 2026. Dates and specific technical decisions have not been finalized.

| Stage | Outcome | Status |
| --- | --- | --- |
| Alpha 6 | Working switchboard editor | Accepted |
| Alpha 7 | Stabilization, UI, smart guides, binding fixes, independent audit and acceptance | Candidate; scope provisionally agreed |
| Alpha 8 | Project Core, multiple buildings and switchboards, DINPROJ, shared catalog, Windows Portable + HTML, minimal electrical-point prototype | Provisionally agreed |
| Alpha 9 | IFC-based electrical points, 2D/3D, multi-gang assemblies, circuits linked to switchboards, plans, elevations and BOM | Provisionally agreed |
| Alpha 10 | Manual and semi-automatic 2D/3D routing, shared route graph, star/daisy-chain/junction-box layouts, allowances, cable lengths, schedules and plans | Provisionally agreed |
| Alpha 11 | Electrical schematics, automatic generation and manual editing, conductors/contacts, connection diagrams, labeling and logical checks | Provisionally agreed |
| Alpha 12 | Complete electrical project documentation | To be agreed |
| Beta 1 | End-to-end practical validation on a residential project | Proposed stage |
| Beta 2 | Engineering calculations and automation | Calculations deferred to this stage; scope under discussion |
| Release 1.0 | Stable product | Future objective |

Development strategy: complete Alpha 7 stabilization, then move to the shared core and electrical points. Continue using the switchboard editor on a real project and improve it as needed without blocking development of other modules.

Alpha 9 will use IFC imports only, without manual architectural modeling. Fully automatic routing and engineering calculations are outside the immediate scope. Electrical diagrams and geometric routes have distinct models: crossing lines or a shared path do not imply an electrical connection.

Detailed criteria, dependencies and decisions: [knowledge base roadmap](https://github.com/Kossikovskiy/din-studio-knowledge/blob/main/02%20%E2%80%94%20%D0%94%D0%BE%D1%80%D0%BE%D0%B6%D0%BD%D0%B0%D1%8F%20%D0%BA%D0%B0%D1%80%D1%82%D0%B0/%D0%94%D0%BE%D1%80%D0%BE%D0%B6%D0%BD%D0%B0%D1%8F-%D0%BA%D0%B0%D1%80%D1%82%D0%B0.md). The local [ROADMAP.md](ROADMAP.md) in main is a historical plan, not the current source of project status.

## Build and run

Target environment: Node.js 24 and npm. To build the accepted Alpha 6 from source:

```powershell
git clone https://github.com/Kossikovskiy/din-studio.git
cd din-studio
git switch integration/alpha-6
npm ci
npm run build
```

Open `dist/index.html` in a browser. For development, run `npm run dev`.

In the verified Alpha 7 candidate, the standard `npm test` command with the `tests/` argument has a known incompatibility with the Node 24 environment used. INFRA-0006 ran the tests by explicitly listing 12 files. In PowerShell, from the root of the corresponding branch:

```powershell
$tests = Get-ChildItem tests -Filter '*.test.mjs' -File | ForEach-Object { $_.FullName }
node --test $tests
```

The latest candidate report records 184/184 editor tests, 44/44 Rust tests and 30/30 IFC smoke-test steps. The HTML was byte-identical to the accepted Alpha 6 build, and the Portable package was launch-tested. NSIS was not rebuilt. These results apply to the verified snapshot, not every subsequent change.

Windows Portable requires WebView2 Runtime. The native host is in `poc/desktop`; use the relevant integration branch's instructions and lockfiles. Subject to usage rights, external libraries can be configured through `DIN_STUDIO_LIBRARY`, `DIN_STUDIO_VISIO_RAW` and `DIN_STUDIO_TERMINAL_VISUALS`. Without the full package, the build uses the base catalog.

## Technologies and principles

- React, TypeScript and Vite; the current editor uses SVG.
- Three.js and Web-IFC for the initial architecture workspace in the integration branch.
- Tauri 2, Rust and WebView2 for the existing native shell; the final architecture choice will be refined through an ADR.
- JSON v4 and the ZIP-based DINPROJ container; extend the shared core without rewriting the working switchboard editor from scratch.
- PixiJS remains a separate research effort, not the renderer of the accepted build.
- Offline-oriented architecture, shared catalog, verifiable migrations, backups, stable identifiers and no mandatory server.

## Development and documentation

Tasks are carried out in isolated branches/worktrees, with testing, independent review and manual acceptance. Research results do not become part of the working version without separate verification. Significant architectural changes require an ADR first.

| Resource | Purpose |
| --- | --- |
| [din-studio](https://github.com/Kossikovskiy/din-studio) | Source code, tests and integration branches |
| [din-studio-knowledge](https://github.com/Kossikovskiy/din-studio-knowledge) | Main knowledge base, roadmap, tasks, decisions and development log |
| [Alpha 7 architecture and build](https://github.com/Kossikovskiy/din-studio/tree/integration/alpha-7/docs) | Technical documentation and verified candidate reports |
| [Editor history v0.1–v0.4.17](https://github.com/Kossikovskiy/din-studio/blob/fa96d74a660f3ba3f9c03f7ca7d6fe278eb9ac6b/README.md) | Complete former README, preserved in Git history |

## Security and licensing

Do not commit tokens, passwords, private libraries or private projects to Git. Imported files are untrusted data and require validation. Usage rights for third-party shapes, CAD and IFC resources must be verified separately.

The project owner has selected [Apache License 2.0](LICENSE) (SPDX: Apache-2.0) for original source code and contributions that the project has the authority to license. See [NOTICE](NOTICE), [third-party notices and release gates](THIRD_PARTY_NOTICES.md) and [contribution rules](CONTRIBUTING.md). Third-party assets and data retain their own terms; uncleared materials are not covered by this grant. The repository remains private pending release clearance and is not yet a published open-source release.

DIN Studio does not yet perform comprehensive engineering verification of electrical safety. Geometry, routes, bills of materials and future logical checks do not replace review by a qualified designer. Engineering calculations and standards-based validation are reserved for later stages.
