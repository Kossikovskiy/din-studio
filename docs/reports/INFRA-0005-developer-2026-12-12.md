# INFRA-0005 · developer · 12.12.2026

Модель: Hy4 flash Free. Ветка `docs/INFRA-0005-knowledge-sync`, база `b19b170`.
Итоговый SHA — по `git log -1 -- docs/reports/INFRA-0005-developer-2026-12-12.md`.
Изменён только app worktree; база знаний читалась, не правилась.

## Фактические проверки

| Команда | Результат |
| --- | --- |
| `python tools/test_audit_knowledge.py --auto` | отказ argparse: `unrecognized arguments: --auto` (авто — режим разрешений, не флаг скрипта) |
| `python tools/test_audit_knowledge.py` | `Ran 12 tests ... OK`, exit 0 |
| `python tools/test_audit_knowledge.py` после регрессионного теста | `Ran 13 tests ... OK`, exit 0 |
| `python tools/audit-knowledge.py "<Obsidian DIN Studio>"` | `errors: 1, warnings: 11`, exit 1 |
| `git diff --check` | exit 0 (только предупреждения LF→CRLF) |
| `git diff --name-only` | только `AGENTS.md`, `docs/development-workflow.md`, `.opencode/agents/*.md`, `tools/audit-knowledge.py`, `tools/test_audit_knowledge.py` и этот отчёт; исходников приложения нет |

## Исправления

- `tools/test_audit_knowledge.py`: фикстура писала карточки и входящие не в ту структуру; приведена к реальному vault (`03 — Задачи/Задачи/`, `03 — Задачи/Входящие отчёты/`). Добавлен тест границы ID (`DIN-0011A` не закрывает `DIN-0011`).
- `tools/audit-knowledge.py`: поиск отчёта/ревью теперь требует точной границы ID (`has_artifact`), а не совпадения префикса.
- Регламент (AGENTS.md, workflow, 5 агентов): локальная Qwen4 — одна задача за раз, контекст ≤32k, бесплатные модели параллельно по явному выбору, источники ревью — по итоговому SHA.

## Шесть обязательных сценариев (проверки аудита 1–6)

1. Удалённый SHA интеграции against vault main/HEAD — `test_actual_base_has_no_errors_or_warnings`, `test_unreachable_*_origin_is_an_error`.
2. STATUS.md (ветка, полный SHA, дата) — `test_stale_status_sha_is_an_error`, `test_old_status_date_is_an_error`.
3. Грязный/неопуlished vault — `test_dirty_vault_is_an_error`, `test_unpublished_vault_commits_are_an_error`.
4. Дубли ID — `test_duplicate_ids_are_an_error`.
5. Необработанные входящие — `test_unprocessed_inbox_is_a_warning`.
6. Исторические WARN против новых ISSUE — `test_historical_gaps_are_warnings_only`, `test_new_task_without_report_is_an_error`, `test_similarly_named_report_does_not_cover_new_task`.

## Разбор ISSUE реального аудита

Единственное ISSUE — `vault has uncommitted changes`: параллельная консолидация DIN-Docs (журнал `2026-12-12-консолидация-INFRA-0005`, карточки DIN-0020/21, правки реестра). Проверено read-only, нашими действиями не вызвано. 11 WARN — все `[review pending]` и все исторические (DIN-0007, 0011A–0018); новых ID в среза нет, то есть критичных пропусков нет. Публикация и ревью итогового diff — за DIN-Docs и ревьюером. Merge/push не выполнялись.
