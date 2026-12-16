# Отчёт разработчика — ALPHA8-I

## Метаданные

| Поле | Значение |
| --- | --- |
| ID задачи | `ALPHA8-I` |
| Дата | 2026-12-16 |
| Роль агента | разработчик |
| Использованная модель | DeepSeek V4.1 Flash (polza / `deepseek/deepseek-v4.1-flash-1017`) |
| Ветка | `alpha8/project-structure-i` |
| База (базовый коммит) | `51dd2dfda718659c82d2cb65569ca7740e6b6cb0` |
| Статус | на ревью |

Проверяемый SHA — итоговый коммит ветки `alpha8/project-structure-i`; отчёт входит
в тот же коммит (`git log -1`). Push, merge и rebase не выполнялись.

## Выполненные работы

Пакет I «Многодокументная структура проекта» реализован поверх существующих
контрактов (`TreeNode`, `ObjectRef`, `PanelSnapshot`, `DocumentKind`/`DocumentMeta`/`Link`);
параллельная предметная модель не создавалась.

1. Core (`crates/din-core`): структурные команды реестра документов отделены от
   изменения содержимого — `CreateDocument`, `DeleteDocuments`, `MutateLink`,
   `RemoveLink` не повышают ревизию проекта, а выставляют флаг `structure_dirty`;
   содержимое фиксируется одной пачкой `ConfirmBatch` (одна ревизия проекта на
   пачку). Добавлен `RefTarget::Local`, дедупликация детерминированных
   `command_id`/fingerprint, `max_document_revision`.
2. Storage (`crates/din-storage`): `rebuild`/`RebuildDocument` — согласованное
   добавление и удаление документов вместе с `relations.json` без полной
   перепаковки контейнера.
3. Desktop-сессия (`poc/desktop/src-tauri/src/core_session.rs`): сессия держит
   весь реестр (`active`, `names`, `documents`), `OpenedV2.documents`,
   `SaveDocument`, `StructureResult`, `select_document`, `create_document`,
   `delete_documents`, `save` через `ConfirmBatch` + `rebuild`; связь
   «щит → здание» читается из связей `building-board`. Добавлен тест
   `multi_document_structure_round_trip`.
4. Tauri-команды: `core_save` (набор документов), `core_select_document`,
   `core_create_building`, `core_create_board`, `core_delete_document`;
   все объявлены в `generate_handler!`, `build.rs` и `capabilities/main.json`,
   проверяются тестом ACL.
5. TS-редактор: карта документов и активный документ в `src/main.tsx`
   (`stashActiveDocument` выгружает несохранённые правки в снимок документа,
   `selectDocument` переключает проект, историю, вид и выделение),
   новые обёртки в `src/nativeFiles.ts`, типы в `src/dinproj-v2.ts`,
   контракт оболочки в `src/panel/editor-bridge.ts` и `src/adapter/contract.ts`.
6. Дерево проекта: `src/shell/project-tree.ts` (здание → щиты, щиты без здания,
   fallback на дерево активного документа) и переписанный
   `src/shell/components/LeftDock.tsx` (выбор щита, активный документ,
   inline-переименование и inline-подтверждение удаления, кнопки создания
   здания/щита, пустое состояние). Визуальный редизайн не выполнялся.

Правки Rust и TS не коммитились вне этой ветки; `src/shell/demo.ts`,
`App.tsx`-константы `SHELL_PROJECT`/`PANEL_DOCUMENT` и старые проекты не менялись.

## Изменённые файлы

| Путь | Тип изменения | Комментарий |
| --- | --- | --- |
| `crates/din-core/src/lib.rs` | изменён | структурные команды, `ConfirmBatch`, `structure_dirty`, `RefTarget::Local`, тесты |
| `crates/din-storage/src/lib.rs` | изменён | экспорт `rebuild` |
| `crates/din-storage/src/rebase.rs` | изменён | `rebuild`/`RebuildDocument`, обновление `relations.json` |
| `poc/desktop/src-tauri/src/core_session.rs` | изменён | многодокументная сессия, сохранение, структурные операции, тест round-trip |
| `poc/desktop/src-tauri/src/main.rs` | изменён | пять Tauri-команд, ACL-тест |
| `poc/desktop/src-tauri/build.rs` | изменён | объявление новых команд |
| `poc/desktop/src-tauri/capabilities/main.json` | изменён | ACL новых команд |
| `src/adapter/contract.ts` | изменён | `TreeNode.kind`: `project`/`building`/`board`/`document` |
| `src/dinproj-v2.ts` | изменён | `CoreDocumentInfo`, `activeDocumentId`, `documents`, `SaveDocumentPayload`, `StructureResult` |
| `src/nativeFiles.ts` | изменён | обёртки `coreSave`, `coreSelectDocument`, `coreCreateBuilding`, `coreCreateBoard`, `coreDeleteDocument` |
| `src/panel/editor-bridge.ts` | изменён | `activeDocumentId`, `structureEnabled`, структурные методы |
| `src/main.tsx` | изменён | карта документов, переключение, создание/удаление/переименование, сохранение набора документов, восстановление карты после `installProject` |
| `src/shell/project-tree.ts` | добавлен | построение дерева зданий и щитов |
| `src/shell/components/LeftDock.tsx` | изменён | дерево проекта, выбор щита, inline-действия |
| `src/shell/App.tsx` | изменён | прокидывание пропсов дерева и структурных обработчиков |
| `src/shell/shell.css` | изменён | стили действий, переименования и подтверждения |
| `tests/project-structure.test.mjs` | добавлен | дерево, принадлежность щитов, переименование, удаление здания |
| `tests/unified-file-ops.test.mjs` | изменён | единое меню файловых операций с учётом структуры |
| `docs/reports/ALPHA8-I-developer.md` | добавлен | этот отчёт |

## Фактические результаты тестов

| Команда | Результат | Примечание |
| --- | --- | --- |
| `npx tsc --noEmit` | без вывода, код возврата 0 | проверка типов после последних правок |
| `npm test` | `pass 269`, `fail 0`, `duration_ms 5867` | включая `tests/project-structure.test.mjs` (5 тестов) |
| `npm run build` | успешно (`No local terminal CAD pack; built-in schematic graphics remain available.`) | Vite-сборка оболочки |
| `cargo test -p din-core` | `12 passed; 0 failed` | ядро |
| `cargo test -p din-storage` | `8 passed; 0 failed`, `4 passed; 0 failed` (наборы), пустые наборы `0 passed` | хранилище |
| `cargo test` в `poc/desktop/src-tauri` | `62 passed; 0 failed` | включает `multi_document_structure_round_trip` и ACL-тест |
| `powershell -File poc/desktop/build.ps1` | `Verified embedded HTML: 17892023 bytes`, `Finished release profile` | сборка настольного приложения |
| `powershell -File poc/desktop/package-portable.ps1` | `ARCHIVE_VERIFY=OK version=0.8.0-alpha.8`, `Size: 6036148 bytes`, `SHA-256: 3A8231536800142D839CB3C253CA2F6830612C19A7B4113AB4711814A6C103EC` | Portable ZIP пересобран после правок |

### Smoke-тест настольного приложения (фактический запуск)

Сценарий `smoke.mjs` (вне репозитория, `%TEMP%\opencode\din-alpha8i-smoke`)
запускает Portable EXE, открывает `docs/fixtures/dinproj-v2/editor-sample.dinproj`
через штатный нативный диалог (Ctrl+O), проходит структуру, переключение щитов,
независимость Undo/Redo, удаление зданий, сохранение и повторное открытие после
перезапуска. Итог прогона: **21/21 PASS**.

Ключевые отметки прогона:

- `PASS штатное открытие конверта подтверждено — SUBMITTED`
- `PASS открыт v2-проект с щитом`, `PASS активный щит отмечен в дереве`
- `PASS здание A создано и переименовано`, `PASS второе здание создано, имя первого сохранено`
- `PASS щит создан внутри здания A`, `PASS щит отображается внутри здания A`
- `PASS оборудование добавлено в новый щит — 1`, `PASS базовый щит не получил оборудование нового — 0`
- `PASS оборудование нового щита сохранилось при переключении — 1`
- `PASS Undo отменяет правку активного щита — 0`, `PASS Redo возвращает правку — 1`,
  `PASS Undo/Redo не затронули второй щит — 0`
- `PASS пустое здание B удалено`, `PASS здание A со щитом удалено без потери щита`
- `PASS v2 сохранён на месте без диалога — …\smoke-project.dinproj`, `PASS нет ошибок консоли`
- `PASS повторное открытие восстановило оба щита`, `PASS оборудование сохранилось в файле — 1`,
  `PASS второй щит остался независимым — 0`

Дополнительно проверено по содержимому сохранённого контейнера: `manifest.json`
содержит два board-документа (`board-1`, `board-1a28…`), у нового щита в
`document.json` одно устройство и параметры панели; `relations.json` без висячих
ссылок после удаления зданий.

## Обнаруженные проблемы

Дефекты найдены самим smoke-тестом и исправлены в этой же задаче:

1. Переименование здания/щита терялось при следующей структурной операции:
   реестр приходил из Core со старым именем. Введён `mergeDocuments`, который
   сохраняет несохранённое имя в UI; переименование активного щита сначала
   выгружает снимок документа.
2. Новый щит создавался с `layout: 'panel'` без параметров панели, из-за чего
   сохранённый файл не открывался (`Нет параметров щита`). Введён
   `newBoardProject` с `defaultPanel`; документы зданий создаются в layout `free`.
3. `applyV2` заполнял карту документов до `installProject`, который сбрасывает
   многодокументное состояние: после открытия переключение щитов не работало.
   Порядок изменён — карта восстанавливается после `installProject`.
4. При переключении документа сбрасывались `past`/`future`: история теперь
   принадлежит документу и восстанавливается из снимка.
5. Здания в дереве были свёрнуты и скрывали активный щит; здания раскрыты
   по умолчанию.

Открытых дефектов уровня задачи не осталось.

## Незавершённые работы

- Smoke-тест и разовый PowerShell-хелпер диалога лежат вне репозитория
  (`%TEMP%\opencode\din-alpha8i-smoke`) и в задачу не входят.
- Сценарии из списка приёмки, требующие ручного ведения (визуальная проверка
  контекстных действий, отсутствие регрессий Alpha 7 по всему UI), выполнены
  автоматизированно частично; полный ручной проход остаётся за приёмкой.
- IFC-интеграция, библиотека оборудования, электроточки, схемы, MCP и пакеты
  ALPHA8-J/K/L не начинались.

## Сценарии ручной приёмки

| № | Сценарий | Ожидание |
| --- | --- | --- |
| 1 | Создать два здания | В дереве два узла-здания, оба раскрыты |
| 2 | Создать щит в первом и во втором здании | Щиты видны внутри своих зданий, активный выделен |
| 3 | Щит без здания и без IFC | Щит открывается и сохраняется без модели здания |
| 4 | Разное оборудование в двух щитах | Состав оборудования не смешивается |
| 5 | Многократные переключения щитов | Ни одна правка не теряется |
| 6 | Undo/Redo в одном щите | Второй щит не меняется |
| 7 | Переименовать здание и неактивный щит | Имена сохраняются после следующей операции |
| 8 | Удалить пустое здание | Узел исчезает, щиты не затронуты |
| 9 | Удалить здание со щитом | Подтверждение, щит остаётся без здания, висячих ссылок нет |
| 10 | Сохранить многодокументный проект (Ctrl+S) | В файле все здания и щиты, ревизия растёт на одну пачку |
| 11 | Закрыть и открыть файл заново | Восстановлены ID, структура и содержимое всех щитов |
| 12 | Открыть старый однодокументный v2 | Открывается как один щит, структура не ломается |
| 13 | Проверить Alpha 7 (JSON-проекты, копия v2) | Прежние сценарии работают |
| 14 | Файловые операции из единого меню | Открытие/сохранение/копия v2 доступны как раньше |
| 15 | ACL новых Tauri-команд | `core_save`, `core_select_document`, `core_create_building`, `core_create_board`, `core_delete_document` объявлены и разрешены |

## Итоговый статус

- Готово к независимому ревью. Merge, push, rebase и очистка веток — только
  после явного разрешения владельца.
- Portable: `poc/desktop/src-tauri/target/release/bundle/portable/DIN Studio_0.8.0-alpha.8_portable_x64.zip`,
  6 036 148 байт, SHA-256 `3A8231536800142D839CB3C253CA2F6830612C19A7B4113AB4711814A6C103EC`.

## Контроль передачи

- ID: `ALPHA8-I`; роль: разработчик; модель: DeepSeek V4.1 Flash (polza);
  дата: 2026-12-16; ветка: `alpha8/project-structure-i`;
  база: `51dd2dfda718659c82d2cb65569ca7740e6b6cb0`.
- Изменённые файлы, команды и фактические результаты — выше; числа не
  переоценены, незапущенные проверки не указаны как выполненные.
- Требуется независимое ревью конкретного SHA ветки; замечания — отдельным
  отчётом в `docs/reviews/`.
- Документация и карточка задачи обновляются DIN-Docs после приёмки.
