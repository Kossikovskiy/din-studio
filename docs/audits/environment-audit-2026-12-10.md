# Аудит рабочих окружений — 2026-12-10

Документ сохраняет результаты аудита рабочих окружений от 10.12.2026 и повторную проверку, выполненную в рамках INFRA-0001. Исходные выводы использованы как входные; все числа ниже подтверждены повторными командами в тот же день. Отчёт является частью DIN-Docs, а не заменяется историей чата.

## Метаданные

| Поле | Значение |
| --- | --- |
| ID | INFRA-0001 / ENV-2026-12-10 |
| Дата | 2026-12-10 |
| Роль агента | разработчик (инфраструктура), проверка состояния окружений |
| Использованная модель | Hy4 flash Free (OpenCode) |
| Ветка и базовый коммит | `docs/development-workflow` @ `3bb2654` (база `integration/alpha-5`) |
| Объект | 11 worktree, 14 локальных веток, неотслеживаемые файлы, локальные коммиты |
| Статус | warning — наработки сохранены, очистка и интеграция не выполнялись |

## 1. Повторная проверка состояния

Команды: `git worktree list --porcelain`, `git status --short`, `git diff --stat`, `git log --oneline --decorate` в каждом worktree.

### 1.1. Ключевые находки

| Объект | Состояние на 2026-12-10 | Подтверждение |
| --- | --- | --- |
| `fix/portable-distribution` | 4 изменённых файла, `278 insertions(+), 70 deletions(-)`: `poc/desktop/src-tauri/src/main.rs`, `portable.rs`, `tauri.conf.json`, `src/nativeFiles.ts` | `git diff --stat` в worktree `portable-distribution/din-studio` |
| `perf/large-boards` | Локальный коммит `abf2a17` (предыдущий `0bd9355`), не в `origin` | `git log perf/large-boards`, `git branch -a` |
| Отчёт OSS-аудита | Неотслеживаемый `docs/audit-oss-01.md`, 614 строк, в worktree `review-dev` | `git status --short`, чтение файла |
| Неотслеживаемые тестовые данные | `tools/perf-fixtures/` (12 файлов), `tools/_debug-webview.mjs`, `tools/verify-*.tmp.mjs` (3), `poc/pixi-renderer/` (7 авторских файлов без `node_modules`), `poc/ifc-viewer/dist/index.html` | `git status --short` в каждом worktree |
| Ветки исправлений | `fix/alpha-5-ifc-ux` @ `04d1557`, `fix/alpha-5-panel-interaction` @ `659fa9c` не интегрированы в `integration/alpha-5` | `git log integration/alpha-5..<ветка>` |
| Worktree | 11 рабочих копий, включая 2 detached worktree OpenCode и один detached `review-dev` | `git worktree list --porcelain` |

### 1.2. Полный перечень worktree

| Worktree (логическое имя) | Ветка/HEAD | Наработки | Решение |
| --- | --- | --- | --- |
| `din-studio` (основная копия) | `main` @ `fa96d74` | `tools/__pycache__/`, `tools/terminal-cad/__pycache__/`, 3 `verify-*.tmp.mjs` | сохранить, не очищать |
| `deepseek-dev` | `deepseek/ifc-viewer` @ `d429134` | `poc/pixi-renderer/` (не отслеживается) | сохранить до переноса PoC в отдельную задачу |
| `fix-alpha-5-ifc-ux/din-studio` | `fix/alpha-5-ifc-ux` @ `04d1557` | коммиты, скриншоты в `docs/screenshots/` | сохранить, ветка не интегрирована |
| `gigachat-dev/din-studio` | `gigachat/oss-documentation` @ `66130d0` | `tools/perf-fixtures/` | сохранить, тестовые данные скопированы в Archive |
| `integration-alpha-5/din-studio` | `integration/alpha-5` @ `3bb2654` | `tools/_debug-webview.mjs` | сохранить как интеграционную базу |
| `integration-alpha-5/worktrees/pixi-poc` | `research/pixi-renderer-poc` @ `3bb2654` | чистая | сохранить до ADR |
| `panel-fix-01` | `fix/alpha-5-panel-interaction` @ `659fa9c` | чистая | сохранить, ветка не интегрирована |
| `portable-distribution/din-studio` | `fix/portable-distribution` @ `3bb2654` | 4 незакоммиченных файла | сохранить, patch и копии созданы |
| `review-dev` | detached @ `abf2a17` | `docs/audit-oss-01.md`, `poc/ifc-viewer/` | сохранить; отчёт перенесён в `docs/audits/` |
| `hidden-wizard` | detached @ `fa96d74` | чистая | временная копия, кандидат на удаление после проверки |
| `neon-moon` | была detached @ `fa96d74`, сейчас `docs/development-workflow` @ `3bb2654` | данная задача | активная рабочая копия, не удалять |

## 2. Созданные резервные копии

Локальный Archive размещён вне всех Git-рабочих копий; в Git сохраняется только логическое имя `<ARCHIVE_ROOT>`, не абсолютный путь. Состав:

- `changes/fix-portable-distribution.diff` и копии 4 файлов — незакоммиченная работа `fix/portable-distribution`.
- `changes/perf-large-boards.patch` — локальный коммит относительно `fa96d74`.
- `changes/fix-alpha-5-ifc-ux.patch`, `changes/fix-alpha-5-panel-interaction.patch` — неинтегрированные ветки.
- `changes/unintegrated-branches.bundle` — полная история трёх веток.
- `reports/audit-oss-01.md` — копия OSS-аудита.
- `untracked/` — 29 авторских файлов/фикстур и скриптов.

Исключено намеренно: `poc/ifc-viewer/fixtures/external/AC20-FZK-Haus.ifc` имеет пометку «do not redistribute»; файл не копировался и не публиковался. Каталоги `node_modules/`, `target/`, `__pycache__/` не являются уникальными наработками и не архивировались.

## 3. Проверка пригодности к восстановлению

| Проверка | Фактический результат |
| --- | --- |
| `git bundle verify changes/unintegrated-branches.bundle` | `bundle is okay`, `complete history`, 3 ref'а: `perf/large-boards`, `fix/alpha-5-ifc-ux`, `fix/alpha-5-panel-interaction` |
| `git apply --check` для `fix-portable-distribution.diff` на базе `3bb2654` | exit 0 |
| `git apply --check` для `perf-large-boards.patch` на базе `fa96d74` | exit 0 |
| `git apply --check` для `fix-alpha-5-ifc-ux.patch` на базе `3bb2654` | exit 0 (после повторной генерации с `--full-index --binary`; первая версия без бинарных данных была отклонена) |
| `git apply --check` для `fix-alpha-5-panel-interaction.patch` на базе `3bb2654` | exit 0 |
| SHA-256 всех 29 скопированных файлов | `TOTAL=29 MISMATCH=0` |

Проверки выполнялись во временных каталогах вне репозитория. Рабочие копии и ветки не изменялись и не удалялись.

## 4. Обнаруженные проблемы

- Уникальные наработки распределены по 11 worktree; часть изменений не закоммичена и не защищена историей Git.
- OSS-аудит от 2026-12-08 оставался неотслеживаемым; его выводы (отсутствие LICENSE, права на графику, Prima-данные) требуют отдельного решения владельца.
- В `poc/ifc-viewer/fixtures/external/` присутствует файл с запретом распространения; риск случайного коммита до сих пор не устранён.
- Исходный текстовый файл аудита окружений от 10.12.2026 в репозитории отсутствует; настоящий документ фиксирует его результаты и повторную проверку.
- Единого стандарта имён задач, веток, worktree и отчётов до INFRA-0001 не было.

## 5. Незавершённое

- Согласовать и выполнить переход к структуре Main / Integration / Tasks / Archive / Artifacts (план — [docs/development-workflow.md](../development-workflow.md)).
- После ревью и разрешения пользователя: push ветки `docs/development-workflow`, интеграция, перенос уникальных наработок в новые задачи, очистка временных worktree.
- Закрыть вопросы OSS-аудита до любой публикации.

## 6. Итоговый статус

Наработки сохранены вне репозитория и проверены на восстановимость. Очистка, перенос, merge, reset, prune, force-push и push не выполнялись. Статус: **готово к ревью**.
