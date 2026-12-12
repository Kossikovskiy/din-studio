# Third-party notices and release clearance

The original DIN Studio code is licensed under Apache-2.0 (see [LICENSE](LICENSE)).
Third-party works retain their own licenses and notices. This inventory is not
a grant of rights or a complete redistribution clearance. Keep the repository
private until the release gates below are resolved.

## Source and scope

The historical dependency inventory is recorded in
[THIRD_PARTY_NOTICES.md at the Alpha 7 integration branch](https://github.com/Kossikovskiy/din-studio/blob/integration/alpha-7/THIRD_PARTY_NOTICES.md).
It describes the older main baseline fa96d74, not the current complete
integration dependency tree. Reconcile this file with that inventory when
integrating Alpha 7; do not overwrite the license decision with the old
candidate wording.

### Preliminary software inventory

| Component | Previously recorded version | Previously recorded license |
| --- | --- | --- |
| React | 19.3.1 | MIT |
| React DOM | 19.3.1 | MIT |
| lucide-react | 1.87.0 | ISC |
| PixiJS (declared; not accepted renderer) | 8.23.0 | MIT |
| Vite | 8.4.1 | MIT |
| vite-plugin-singlefile | 2.3.4 | MIT |
| TypeScript | 7.0.2 | Apache-2.0 |
| React type declarations | 19.3.3 | MIT |
| React DOM type declarations | 19.3.0 | MIT |
| Tauri / Tauri build | 2.13.0 / 2.8.0 (historical PoC) | Apache-2.0 OR MIT |
| rfd | 0.17.2 (historical PoC) | MIT |
| tempfile | 3.27.0 (historical PoC) | MIT OR Apache-2.0 |
| serde / serde_json | 1.0.229 / 1.0.156 (historical PoC) | MIT OR Apache-2.0 |

These are historical observations from the linked inventory, not newly
verified metadata. The integration branch also uses Three.js, web-ifc,
jszip and playwright-core. Resolve their exact versions and licenses,
including WASM/native components and bundled transitive dependencies,
from the actual release snapshot. Review each artifact's applicable license
texts, attribution and notices, rather than relying on manifest labels alone.

## Graphics, catalog data and models

| Material | Redistribution status |
| --- | --- |
| Original project-authored schematic artwork | Review provenance; license only rights the project can grant |
| 73 imported and legacy SVG figures in the base equipment library (including three embedded PNGs identified by AUD-0001) | Rights not established; must be audited, removed or replaced before public distribution if not cleared |
| External Visio library, 1,372 figures | Local only; redistribution rights not established |
| DKC/EKF terminal dataset, 926 entries | Dataset redistribution rights not established; factual specifications do not automatically clear rights to a compiled dataset |
| Manufacturer CAD/STEP-derived visuals | Local only; redistribution rights not established |
| Raw Visio property exports | Local only; not cleared |
| IFC examples and other third-party sample projects | Check exact files, origin, licenses and permissions; do not assume public availability grants redistribution rights |
| Private user and customer projects | Not for public distribution |

Source: [AUD-0001 acceptance and scope](https://github.com/Kossikovskiy/din-studio/blob/integration/alpha-7/docs/audits/AUD-0001-ACCEPTANCE.md).
The audit's technical results are not a copyright clearance. The optional
local assets selected through DIN_STUDIO_LIBRARY, DIN_STUDIO_VISIO_RAW and
DIN_STUDIO_TERMINAL_VISUALS must not be included in public artifacts unless
individually cleared. This applies to the base catalog too: using only the
base catalog does not establish that all its graphics are redistributable.

## Public release gates

- [x] Owner selected Apache-2.0 for original code; standard license and NOTICE prepared.
- [ ] Verify rights and attribution for original contributions, including any imported or AI-assisted code with third-party origins.
- [ ] Generate full applicable license texts and notices from the exact npm and Cargo dependency trees, including target-specific artifacts, WASM and bundled assets.
- [ ] Complete AUD-0002 and review imported/legacy base figures, embedded images, catalog datasets, CAD and IFC resources.
- [ ] Remove or replace uncleared materials in the public source tree, reachable Git history and all release artifacts as needed; retain private backups separately.
- [ ] Audit reachable history, branches, tags, attachments and builds for credentials, private paths, customer projects and other non-public data.
- [ ] Check LICENSE, NOTICE and required third-party notices in the actual HTML, source and Windows distributions.
- [ ] Obtain explicit owner approval for public visibility and release.

No repository visibility change, public release, security audit or complete
license clearance is performed by this documentation change.
