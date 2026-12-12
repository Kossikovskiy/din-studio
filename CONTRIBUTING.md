# Contributing to DIN Studio

DIN Studio is an offline-oriented electrical CAD project in active alpha
development. This repository is currently private; public contributions
will become available after release clearance.

## Workflow

- Agree on the task, baseline branch and commit SHA before starting.
  Use an isolated branch/worktree and a pull request.
- Keep changes focused. Major architecture, file-format or dependency
  changes require a prior architecture decision record (ADR).
- Run the applicable tests and build for the selected baseline. Report actual
  commands, environment, results and limitations. Do not invent verification.
- Independent review and owner acceptance precede integration. Do not
  force-push, delete protected experimental branches or merge unrelated work.
- See the [knowledge base](https://github.com/Kossikovskiy/din-studio-knowledge)
  for current tasks, roadmap and development rules.

## Licensing and provenance

Original contributions intentionally submitted for inclusion are governed by
[Apache License 2.0](LICENSE), including section 5, unless explicitly stated
otherwise in accordance with that section. Submit only material you have the
right to contribute. Preserve existing copyright and attribution notices,
identify third-party origins and licenses, and disclose applicable restrictions.
Do not relicense third-party work or treat AI-generated output as automatic
proof of originality or permission. No separate CLA or DCO is introduced
by this document.

Equipment graphics, CAD, catalog datasets and IFC samples require documented
provenance and redistribution rights. Do not add uncleared third-party
assets, invented SKUs or dimensions. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Privacy and safety

Do not commit passwords, tokens, private projects, customer data or local
licensed asset packs. Report security issues privately to the maintainer,
without exposing secrets. Preserve project compatibility, stable identifiers
and offline operation. Geometry and logical checks are not certification of
electrical safety.

## AI-assisted contributions

AI-assisted work is welcome only when the contributor checks the output,
documents relevant provenance and verifies the result. Do not send private
code or customer data to unapproved services. Record reproducible tests and
known limitations; experimental work stays isolated until accepted.
