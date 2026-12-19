# Отчёт разработчика — ALPHA8-H2

**Alpha 8 · пакет H (H2) — подключение Rust Project Core к Windows Portable и рабочий сценарий DINPROJ v2.**

## Метаданные

| Поле | Значение |
| --- | --- |
| ID задачи | `ALPHA8-H2` (продолжение пакета H; отдельной карточки в реестре базы знаний нет) |
| Дата | 2026-12-16 |
| Роль агента | разработчик (`din-developer`) |
| Использованная модель | DeepSeek V4.1 Flash (Polza), `deepseek/deepseek-v4.1-flash-1017` |
| Ветка | `alpha8/project-core-h` |
| База (базовый коммит) | `f664c50ecff5be56230e7a0884ce2843bde895d8` |
| SHA коммита | итоговый локальный коммит этой ветки; отчёт включён в тот же коммит (`git log -1`) |
| Статус | готово к ревью; push, merge, rebase не выполнялись |

## Источники и инструменты

Прочитаны: `AGENTS.md`, `docs/alpha8/project-core-contract.md`, `docs/specs/DINPROJ-v2.md`,
`docs/reports/ALPHA8-H-developer.md`, `crates/din-core/src/lib.rs`,
`crates/din-storage/src/{lib,fileops,rebase,migrate,verify,zip}.rs`,
`crates/din-storage/tests/vertical.rs`, `poc/desktop/src-tauri/src/main.rs`,
`src/{main.tsx,nativeFiles.ts,dinproj-integration.ts,session.ts}`,
`src/panel/editor-bridge.ts`, `src/shell/{App.tsx,integration.ts}`,
`src/shell/commands/definitions.ts`, `src/shell/components/TopBar.tsx`,
`tools/dinproj-v2-verify.mjs`, `tests/{dinproj-v2,package-e,panel-adapter}.test.mjs`,
`poc/desktop/{build.ps1,package-portable.ps1}`.

Использован локальный граф Graphify для ориентации в существующих мостах; после
изменений выполнен `graphify extract . --code-only` (2959 узлов, 7226 рёбер,
126 сообществ). Graphify Updates не коммитятся согласно `AGENTS.md`. Ponytail —
уровень full. Субагенты, дополнительные worktree и смена модели не применялись.

## Выполненные работы

1. **Типизированный транспорт Project Core.** Новый модуль
   `poc/desktop/src-tauri/src/core_session.rs` связывает `din-core` и
   `din-storage` без владения предметной моделью. Редактор присылает проект как
   данные, Core подтверждает неизменяемый снимок, хранилище пересобирает
   контейнер и пишет новую ревизию. Undo/Redo и изменяемое содержимое Щитовой
   остаются в TypeScript; снимок не отправляется на каждое движение мыши.
2. **Реестр и ревизии в Rust.** Обнаружение контейнера v2 — по manifest
   (`din_storage::probe`); открытие сессии — через `ProjectCore::open` после
   полной проверки `din_storage::open`. Контейнер без документа Щитовой
   отклоняется понятной ошибкой `NO_BOARD_DOCUMENT`. Повреждённый архив —
   `ARCHIVE_INVALID` до открытия Core. Generation нумеруется хостом.
3. **Сохранение v2.** Команда `core_save` принимает только `project` и
   `electrical`; Rust подставляет их в сохранённый content документа, поэтому
   неизвестные `extensions`, IFC и прочие данные не теряются. Порядок:
   `guard` → `ConfirmSnapshot` → `rebase` новой ревизии → запись → повторное
   открытие → `mark_saved` по guard. Проект не считается сохранённым до
   подтверждённой записи; при появлении ревизии N+1 `dirty` остаётся.
4. **Надёжность.** Повторная доставка той же команды идемпотентна (кэш
   результата, сверка ревизии файла). При `ExternalChange`/`Conflict` исходный
   файл не перезаписывается — создаётся новая уникальная копия с отчётом.
   `SaveAs` никогда не заменяет существующий файл. Ошибки записи и устаревшей
   ревизии возвращаются стабильными кодами.
5. **Миграция в копию.** `core_create_v2` принимает контейнер, собранный
   действующим редактором (проект + electrical + IFC), переводит его
   `din_storage::migrate_v1` и записывает **новую** копию; исходник не
   изменяется. Инвентарь `migrate` сверяется, при расхождении — отказ.
6. **Защита старого писателя.** Пока открыта v2-сессия, `project_save`
   (JSON) и `project_save_dinproj` (v1) возвращают понятный отказ
   `ensure_no_v2_session`; `project_open_dinproj` не передаёт v2-байты через
   IPC, а `core_open` обнуляет `Files.current`, чтобы путь v2 не мог быть
   перепривязан к JSON/v1.
7. **Маршрутизация UI.** «Открыть DINPROJ» определяет формат по флагу `v2` и
   открывает сессию Core; Ctrl+S/«Сохранить» при v2 идёт в `core_save`,
   «Сохранить DINPROJ» (v1) при v2 блокируется. Добавлена команда палитры и
   пункт меню «Сохранить копию в DINPROJ v2» (`file.saveV2`); она сохраняет
   открытую v2-сессию либо создаёт v2-копию текущего проекта.
8. **Идентификатор команды.** `saveCommandId` строится из поколения, ревизии
   редактора и FNV-хеша содержимого: неизменённый проект даёт тот же ID
   (идемпотентность), изменённый — новый.
9. **Синтетическая фикстура.** Пример `crates/din-storage/examples/make_editor_fixture.rs`
   создаёт `docs/fixtures/dinproj-v2/editor-sample.dinproj` из пустого проекта,
   проходящего `parseProject`. Вымышленных SKU нет, файл детерминирован по
   содержимому проекта.

## Изменённые файлы

| Путь | Тип изменения | Комментарий |
| --- | --- | --- |
| `poc/desktop/src-tauri/src/core_session.rs` | добавлен | мост Core ↔ хранилище, 11 тестов |
| `poc/desktop/src-tauri/src/main.rs` | изменён | `CoreState`, `core_open/save/create_v2/close/state`, защита старых писателей, тесты |
| `src/dinproj-v2.ts` | добавлен | типы сессии и чистые помощники транспорта |
| `src/nativeFiles.ts` | изменён | обёртки `core_*`, флаг `v2` |
| `src/main.tsx` | изменён | v2-сессия, маршрутизация открытия/сохранения, `saveV2` |
| `src/panel/editor-bridge.ts` | изменён | `saveV2` в контракте моста |
| `src/shell/commands/definitions.ts` | изменён | команда `file.saveV2` |
| `src/shell/App.tsx` | изменён | действие и пункт верхней панели |
| `src/shell/components/TopBar.tsx` | изменён | «Сохранить копию в DINPROJ v2» |
| `crates/din-storage/examples/make_editor_fixture.rs` | добавлен | генератор синтетического v2 |
| `docs/fixtures/dinproj-v2/editor-sample.dinproj` | добавлен | образец для ручной проверки |
| `tests/dinproj-v2-fixture.test.mjs` | добавлен | 6 тестов H2-01…H2-06 |
| `tests/package-e.test.mjs` | изменён | stub действий дополнен `saveV2` |
| `docs/reports/ALPHA8-H2-developer.md` | добавлен | настоящий отчёт |

Существующие JSON v1–v4, DINPROJ v1, рабочие команды открытия/сохранения
JSON/v1 и синтетические фикстуры пакета F не переписаны.

## Фактические результаты проверок

| Команда | Результат | Примечание |
| --- | --- | --- |
| `cargo test --workspace --offline` | `32 passed; 0 failed`, EXIT=0 | din-core и din-storage |
| `cargo test --offline` (в `poc/desktop/src-tauri`) | `58 passed; 0 failed`, EXIT=0 | включая новые тесты моста |
| `node_modules/.bin/tsc.cmd --noEmit` | без вывода, EXIT=0 | проверка типов |
| `npm.cmd test` | `tests 258 / pass 258 / fail 0`, EXIT=0 | +6 тестов H2 |
| `npm.cmd run build` | EXIT=0, `✓ built in 4.80s` | shell и историческая контрольная сборка |
| `node tools/dinproj-v2-verify.mjs docs/fixtures/dinproj-v2/editor-sample.dinproj` | `ok: true`, `projectRevision: 1`, board `board-1` | фикстура валидна |
| `poc/desktop/build.ps1` | EXIT=0, `Verified embedded HTML: 17886658 bytes`, `Finished release profile in 2m 14s` | EXE |
| `poc/desktop/package-portable.ps1` | `ARCHIVE_VERIFY=OK`, `Size: 5943203 bytes`, `SHA-256: CCC6B968C693AFCB6B652E0B5451D1E1E912F2D9DC61A64ADAC8D9F5D09EE95F`, EXIT=0 | Portable собран |
| Запуск `din-studio-desktop-poc.exe` | процесс жив 10 с, затем остановлен | только smoke-проверка запуска |
| `uv tool run --from graphifyy graphify extract . --code-only` | `2959 nodes, 7226 edges, 126 communities`, EXIT=0 | граф обновлён |

Среда: `rustc/cargo 1.100.1`, Node.js `v26.14.0`, Windows, PowerShell 7.7.1.
`npm ci` не запускалось: зависимости не менялись. Node.js 24 на этом этапе не
проверялся (согласован отдельный этап релиза).

## Путь к Portable

`poc/desktop/src-tauri/target/release/bundle/portable/DIN Studio_0.8.0-alpha.8_portable_x64.zip`

## Известные ограничения

- Редактируется только документ Щитовой. Прочие документы контейнера
  сохраняются без изменений; выбора среди нескольких board-документов нет —
  берётся первый, остальные отражаются предупреждением.
- `saveCommandId` использует FNV-1a 32 бита и ревизию редактора как компромисс
  между идемпотентностью и отсутствием новых зависимостей; криптографической
  уникальности не обещает.
- При внешнем изменении или конфликте сохраняется новая копия; автоматического
  выбора «перезаписать/слить» в UI нет.
- Автоматического восстановления из `.bak` в интерфейсе нет (используется
  существующий `recover`/`recover_from_backup` хранилища).
- Полный ручной сценарий «открыть v2 → править → сохранить → закрыть →
  открыть v2 → продолжить» в реальном приложении **не пройден**: выполнены
  headless-проверки транспорта (Rust) и smoke-запуск EXE.
- Формат v2 без ZIP64/шифрования; запись методом `store`; SHA-256 подтверждает
  целостность, но не авторство.
- Геометрия и спецификация не являются проверкой электрической безопасности.

## Незавершённые работы

- Ручная проверка сценария v2 в Portable владельцем (или агентом с доступом к
  диалогам ОС) на `editor-sample.dinproj`.
- Независимое ревью пакета H2 и консолидация DIN-Docs.
- Пакеты I/J/K не начинались.

## Контроль передачи

- ID: `ALPHA8-H2`; роль: разработчик; модель: DeepSeek V4.1 Flash (Polza);
  дата: 2026-12-16; ветка: `alpha8/project-core-h`; база: `f664c50`.
- Результат: подключён типизированный транспорт Core, v2 открывается и
  сохраняется, миграция в копию работает, старые писатели защищены;
  32 workspace + 58 Tauri Rust-тестов, 258 TS-тестов, Portable SHA-256
  `CCC6B968…E95F`.
- Независимое ревью: не проводилось по условию задачи.
- Состояние кода: отдельная ветка, локальный коммит, без публикации.
- push, merge, rebase, удаление worktree и изменение других проектов не
  выполнялись.
