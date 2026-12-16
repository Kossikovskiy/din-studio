# Отчёт разработчика — ALPHA8-H

**Alpha 8 · пакет H — первый рабочий Project Core на Rust и хранилище DINPROJ v2.**

## Метаданные

| Поле | Значение |
| --- | --- |
| ID задачи | `ALPHA8-H` (предварительное обозначение поручения; постоянной карточки в реестре базы знаний от 12.12.2026 нет) |
| Дата | 2026-12-16 |
| Роль агента | разработчик (`din-developer`) |
| Использованная модель | Hy4 Flash (Polza), `tencent/hy4-flash` |
| Ветка | `alpha8/project-core-h` |
| База (базовый коммит) | `4420b13b73726316f7496540b6b005bb067f46f4` |
| SHA коммита | итоговый локальный коммит этой ветки; отчёт включён в тот же коммит (`git log -1`) |
| Статус | готово к ревью; push, merge, rebase и дополнительное комплексное ревью не выполнялись |

## Источники и инструменты

Прочитаны: `AGENTS.md`, `docs/adr/ADR-Desktop-First.md`, `docs/specs/DINPROJ-v2.md`,
`docs/reports/ALPHA8-F-developer.md`, `docs/project-core.md`,
`docs/fixtures/dinproj-v2/README.md`, `docs/reports/_template.md`,
`src/session.ts`, `src/model.ts`, `src/adapter/contract.ts`,
`src/adapter/panel-adapter.ts`, `src/panel/editor-bridge.ts`,
`src/dinproj-integration.ts`, `poc/desktop/src-tauri/src/{main.rs,portable.rs,build.rs}`,
`poc/desktop/src-tauri/Cargo.toml`, `tools/dinproj-v2-verify.mjs`, `BUILD.md`.

Использован локальный граф Graphify: целевой запрос для ориентации в мосте
`panel-adapter`/`dinproj.ts`, затем `graphify extract . --code-only` и
`graphify cluster-only .` после изменений (2868 узлов, 6963 рёбер, 122 сообщества).
Graphify Updates не коммитятся согласно `AGENTS.md`. Ponytail — уровень full.
Субагенты, платные модели, дополнительные worktree и смена модели не применялись.

## Выполненные работы

1. **Архитектурное направление.** Project Core реализован на Rust как две
   автономные библиотеки без Tauri, GUI, DOM, WebView и файловой системы в ядре.
   React/TypeScript и действующая Щитовая не переписаны; TypeScript Core и вторая
   изменяемая модель не созданы; Undo/Redo остаётся у редактора. Пакеты I/J/K не
   начинались.
2. **Cargo workspace.** Корневой `Cargo.toml` объединяет `crates/din-core` и
   `crates/din-storage`; `poc/desktop/src-tauri` намеренно исключён (`exclude`)
   и сохраняет собственный `Cargo.lock`, но использует обе библиотеки через
   локальные path-зависимости. Сетевых/серверных зависимостей не добавлено.
3. **din-core.** Реализованы `ProjectId`, `DocumentId`, `LocalId`, `ObjectRef`,
   `CommandId`, `Generation`, `ProjectRevision`, `DocumentRevision`, реестр
   документов, типы документов (`Board`/`Building`/`Points`), ссылки с областью
   `documentId`, состояние открытого проекта, неизменяемые снимки, типизированные
   `Query`/`Command`, результаты `Applied`/`Rejected`, события только после
   фиксации, проверки ожидаемой ревизии и generation, дедупликация `CommandId`
   по отпечатку, жизненный цикл open/close. Откат неуспешной операции обеспечен
   за счёт мутации копии состояния. `MutateLink` заблокирован.
4. **din-storage.** Чтение и проверка DINPROJ v2 в порядке §4 спецификации с теми
   же кодами диагностики, `probe` для сводки при неизвестной версии/возможности,
   `inventory`, миграция прежнего JSON и DINPROJ v1 только в отдельную копию, `rebase`
   для пересборки контейнера новой ревизии из подтверждённых снимков. ZIP-профиль
   реализован минимально (store + deflate на чтение, store на запись) с проверкой
   EOCD, каталога, локальных заголовков, CRC-32, SHA-256, лимитов и имён.
   Байты IFC и `customFigures` сохраняются; общая библиотека не копируется.
5. **Надёжность записи.** `open` только после `verify`; `save` с lock, проверкой
   G-01, свекрой хеша/длины (`EXTERNAL_CHANGE`) и ревизии (`STALE_REVISION`),
   temp рядом, `sync_all`, повторной проверкой прочитанного temp, `.bak`,
   `persist` или новой копией по умолчанию; `recover`/`recover_from_backup`.
   Атомарный CAS не обещается. R-03 обработан в `din-core` через `SaveGuard`
   и `mark_saved`.
6. **Интеграция.** Тauri подключён изолированной read-only командой
   `dinproj_v2_inspect`; существующие open/save-команды и файловые пути не
   изменены. Headless-сценарий целиком покрыт тестом `tests/vertical.rs`.
   Граница и порядок передачи зафиксированы в `docs/alpha8/project-core-contract.md`.
7. **Готовность к headless/MCP.** Предметные команды и запросы не зависят от
   Tauri; это подтверждено Rust-тестами без запуска GUI. MCP, CLI, сеть и внешний
   API не реализовывались.

## Изменённые файлы

| Путь | Тип изменения | Комментарий |
| --- | --- | --- |
| `Cargo.toml` | добавлен | корневой workspace двух библиотек, общие зависимости |
| `Cargo.lock` | добавлен | lock workspace |
| `.gitignore` | изменён | добавлен `target/` |
| `crates/din-core/Cargo.toml`, `crates/din-core/src/lib.rs` | добавлены | ядро и 11 тестов |
| `crates/din-storage/Cargo.toml`, `src/{lib,zip,verify,migrate,rebase,fileops}.rs` | добавлены | хранилище |
| `crates/din-storage/tests/{dinproj_v2,fileops,migration,vertical}.rs` | добавлены | 8+8+4+1 тест |
| `poc/desktop/src-tauri/Cargo.toml`, `Cargo.lock`, `src/main.rs` | изменены | path-зависимости и изолированная команда |
| `docs/alpha8/project-core-contract.md` | добавлен | граница и типизированный контракт |
| `docs/README.md` | изменён | строка в индекс документации |
| `docs/reports/ALPHA8-H-developer.md` | добавлен | настоящий отчёт |

Рабочий код `src/`, существующие JSON v1–v4, DINPROJ v1 и синтетические фикстуры
не изменены (детерминированная перегенерация фикстур побайтно совпала).

## Фактические результаты тестов

| Команда | Результат | Примечание |
| --- | --- | --- |
| `cargo test --offline` | `11 + 0 + 8 + 8 + 4 + 1 = 32 passed; 0 failed` | din-core и din-storage, включая вертикальный сценарий |
| `cargo test --locked --offline --manifest-path poc/desktop/src-tauri/Cargo.toml` | `44 passed; 0 failed` | существующие Rust-тесты Tauri |
| `cargo check --offline` (src-tauri) | `Finished dev profile`, `EXIT=0` | сборка с новыми path-зависимостями |
| `node --test tests/dinproj-v2.test.mjs` | `tests 20 / pass 20 / fail 0` | регрессия формата пакета F |
| `node tools/dinproj-v2-fixtures.mjs` | `DINPROJ v2 fixtures: 12 files` | без изменений содержимого |
| `npm.cmd test` | `tests 252 / pass 252 / fail 0`, `duration_ms 5088.8683` | все тесты репозитория |
| `npm.cmd run build` | `EXIT=0`, `✓ built in 4.28s` | shell + историческая контрольная сборка; `dist/index.html` не принимается как продукт |
| `npm.cmd run build:shell` | `EXIT=0`, `✓ built in 4.54s` | frontend для Portable |
| `poc/desktop/build.ps1 -Html .\dist-shell\shell.html` | `EXIT=0`, `Verified embedded HTML`, `Finished release profile in 2m 06s` | EXE |
| `poc/desktop/package-portable.ps1` | `ARCHIVE_VERIFY=OK`, `Size: 5804105 bytes`, `SHA-256: 573EE23C15018251430CA2A82F579DF5ED01668ABF7E11E91BB7087F8A39B72B`, `EXIT=0` | Portable собран |
| `uv tool run --from graphifyy graphify extract . --code-only` | `2868 nodes, 6963 edges, 122 communities`, `EXIT=0` | граф обновлён |
| `uv tool run --from graphifyy graphify cluster-only .` | `Done - 122 communities`, `EXIT=0` | GRAPH_REPORT обновлён |
| `git diff --check` | `EXIT=0` | только предупреждения о конвертации LF→CRLF, пробельных ошибок нет |

Среда: `rustc/cargo 1.100.1`, Node.js `v26.14.0`. `npm ci` не запускалось:
зависимости не менялись, окружение установлено. Сборка автономной HTML-версии как
пользовательского продукта не выполнялась и не принималась.

## Путь к Portable

`poc/desktop/src-tauri/target/release/bundle/portable/DIN Studio_0.8.0-alpha.8_portable_x64.zip`

## Известные ограничения

- Новый путь записи v2 не подключён к рабочим `project_save*` / `project_open*`:
  Tauri имеет только read-only команду. Переключение потребует регрессионных
  проверок и решения владельца.
- Междокументные мутации с участием Щитовой заблокированы до транзакционного
  контракта (пакет I).
- `save` не обещает атомарный compare-and-swap: проверка и замена разделены;
  при отсутствии гарантий платформы создаётся новая копия.
- ZIP без ZIP64/шифрования; запись только методом `store`.
- `migrate_v1` помещает `electrical.json` в `extensions.electrical` документа
  щита; IFC получает отдельное здание-контейнер. Инвентарь и хеши сравниваются,
  но полная семантическая верификация предметных данных — вне пакета H.
- SHA-256 обеспечивает целостность, но не авторство.
- Постоянного ID пакета H в реестре базы знаний нет.
- Геометрия и спецификация не являются проверкой электрической безопасности.

## Незавершённые работы

- Подключение подтверждённого снимка от реального `PanelAdapter` в работающем
  Portable (сейчас сценарий проверен headless).
- Мигратор v1/v2 в пользовательском интерфейсе и явный выбор новой копии.
- Реализация пакетов I/J/K, ревью ревьюером, публикация карточки DIN-Docs.

## Итоговый статус

- Готово к ревью и консолидации DIN-Docs. Новый путь изолирован; рабочие
  пользовательские операции не переключены.
- push, merge, rebase, удаление worktree и изменение других проектов не выполнялись.

## Контроль передачи

- ID: `ALPHA8-H`; роль: разработчик; модель: Hy4 Flash (Polza), `tencent/hy4-flash`;
  дата: 2026-12-16; ветка: `alpha8/project-core-h`; база: `4420b13`.
- Результат: две рабочие Rust-библиотеки, типизированный контракт, headless-сценарий
  открытия/сохранения, 32+44 Rust-теста, 252 TS-теста, собранный Portable SHA-256
  `573EE2…B72B`.
- Независимое ревью: не проводилось по условию задачи.
- Состояние кода: отдельная ветка, локальный коммит, без публикации; состояние
  документации: контракт и отчёт ожидают консолидации.
- Публикация базы знаний и подтверждение GitHub: не выполнялись; блокер — отсутствие
  разрешения на push и отсутствие карточки задачи; ответственный — DIN-Docs/Codex;
  следующий шаг — завести ID, выполнить ревью и решить вопрос об интеграции.
