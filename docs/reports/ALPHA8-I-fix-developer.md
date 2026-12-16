# ALPHA8-I-FIX · отчёт разработчика

| Поле | Значение |
| --- | --- |
| ID задачи | `ALPHA8-I-FIX` (карточка `DIN-0025`) |
| Отчёт ревью | `docs/reviews/REV-ALPHA8-I.md`, коммит `c034840` |
| Ветка | `alpha8/project-structure-i` |
| База | `bf4eb10`, отчёт ревью `c034840` |
| Коммит исправлений | `7d3f336` |
| Модель | DeepSeek V4.1 Flash (polza, `deepseek/deepseek-v4.1-flash-1017`) |
| Дата | 16.12.2026 |

Merge, rebase и push не выполнялись.

## Замечания ревью

| ID | Решение | Где | Проверка |
| --- | --- | --- | --- |
| I-01 | Исправлено. Перед `ConfirmBatch` снимается снимок `PendingSave`; любая ошибка после подтверждения (describe, guard, links, rebuild, persist) откатывает Core к состоянию файла. `confirmation` при сбое не фиксируется, поэтому повтор с тем же `commandId` проходит; Save As остаётся доступным | `poc/desktop/src-tauri/src/core_session.rs` (`PendingSave`, `capture`, `restore`, `persist`) | `failed_write_rolls_back_and_allows_retry`, `failed_write_keeps_save_as_available` |
| I-02 | Исправлено. Отказ в операции ядра: `delete_documents` отклоняет набор, после которого не остаётся ни одного щита (включая каскад через здание); `save` отклоняет контейнер без щита. UI не отправляет такой запрос и показывает сообщение; кнопка удаления единственного щита `disabled` | `core_session.rs` (`LAST_BOARD_DOCUMENT`, `NO_BOARD_DOCUMENT`), `src/main.tsx` (`deleteDocument`), `src/shell/components/LeftDock.tsx` | `deleting_the_last_board_is_refused`, `cascade_deletion_cannot_leave_the_project_without_board`, `tests/project-documents.test.mjs` |
| I-03 | Исправлено. Обезличенные smoke-материалы перенесены в `tests/smoke/` (`alpha8-i-smoke.mjs`, `dialog.ps1`), запуск и предусловия описаны в `docs/alpha8/desktop-smoke.md`. Пять дефектов smoke закреплены источник-уровневыми регрессиями | `tests/smoke/`, `docs/alpha8/desktop-smoke.md`, `tests/project-documents.test.mjs` | `node --test tests/project-documents.test.mjs` — 8/8; smoke — 21/21 |
| I-04 | Исправлено. ID документа — пространство имён сессии + монотонный счётчик с проверкой реестра Core (`describe`) и manifest; `commandId` в UI — `uid()` вместо `Date.now()` | `core_session.rs` (`unique_document_id`, `document_id_namespace`), `src/main.tsx` | `rapid_document_creation_gets_unique_ids`, регрессия `I-04` в `tests/project-documents.test.mjs` |
| I-05 | Исправлено. Ошибка `core_select_document` возвращает UI к прежнему согласованному документу и восстанавливает выделение, затем показывает ошибку | `src/main.tsx` (`selectDocument`) | регрессия `I-05` в `tests/project-documents.test.mjs` |
| H-1 | Не дефект: `din_storage::verify` отклоняет висячие связи (`RELATION_INVALID`), такой файл не доходит до `ProjectCore::open`. Воспроизведения нет, регрессия не добавлена | `crates/din-storage/src/verify.rs` | анализ кода |
| H-2 | Дефект подтверждён исполнением и исправлен, см. ниже | `poc/desktop/src-tauri/src/main.rs` | `v2_copy_opens_by_the_path_that_was_written`, сценарий миграции 15/15 |
| H-3 | Не дефект: Core и UI выбирают первый щит в одном порядке (`BTreeMap`/`state.documents`). Воспроизведения нет | `core_session.rs`, `src/main.tsx` | анализ кода |

## Дефект, найденный при исполнении сценария миграции (H-2)

Симптом: `Не удалось создать копию v2: IO_ERROR: Не удалось открыть <каталог>\Квартирный щит.dinproj: Не удается найти указанный файл. (os error 2)`.

Установлено:

1. Отсутствует **целевой** файл Save As, а не исходный: исходный legacy JSON открыт штатным диалогом и загружен («Квартирный щит», 2 устройства).
2. `din_storage::save` с `SaveOptions::default()` (`allow_replace: false`) никогда не пишет в запрошенный путь: он фиксирует временный файл под свободным именем `{stem}-r{revision}-{unix_ms}.{ext}` и возвращает фактический путь (`crates/din-storage/src/fileops.rs:273-292`).
3. `core_create_v2` игнорировал этот путь (`SaveOutcome::Saved{..}=>{}`) и открывал исходный выбор пользователя (`CoreSession::open(&path,1)`), которого на диске нет → `File::open` в `crates/din-storage/src/fileops.rs:46` даёт `IO_ERROR`.
4. Поведение не является регрессией моих правок: на рабочей базе `cb3f5ba` (`ALPHA8-H2`) тот же код — сценарий миграции там не исполнялся, поэтому дефект остался незамеченным.
5. Smoke-скрипт файл не удаляет: каталог чистится только до запуска, а записанная копия существовала после ошибки — значит запись происходила, но под другим именем.

Исправление: `core_create_v2` использует путь из `SaveOutcome::Saved` и для записи в реестр, и для открытия сессии; избыточный предварительный подбор имени `-2` убран, так как `save` сам не перезаписывает файл. Регрессия: `tests::v2_copy_opens_by_the_path_that_was_written` (изолированный тест без запуска приложения).

## Проверки (фактические результаты)

| Команда | Результат |
| --- | --- |
| `npx tsc --noEmit` | успешно, код 0 |
| `npm test` | 277 passed, 0 failed |
| `npm run build` | успешно (`built in 3.84s`); предупреждения Visio/CAD-пака прежние |
| `cargo test --manifest-path crates\din-core\Cargo.toml` | 12 passed, 0 failed |
| `cargo test --manifest-path crates\din-storage\Cargo.toml` | 1 passed, 0 failed |
| `cargo test --manifest-path poc\desktop\src-tauri\Cargo.toml` | 68 passed, 0 failed |
| `tests/smoke/alpha8-i-smoke.mjs` на собранном Portable | 21/21 PASS |
| Сценарий legacy JSON → Save As v2 → правка → Ctrl+S → перезапуск → открытие | 15/15 PASS |

Сценарий миграции подтвердил: копия v2 получает ревизию 1 и содержимое legacy (2 устройства); после правки `Ctrl+S` пишет на месте (ревизия 2, 3 устройства); после перезапуска правка восстанавливается; исходный legacy JSON не изменён побайтово.

## Portable

| Поле | Значение |
| --- | --- |
| Файл | `poc/desktop/src-tauri/target/release/bundle/portable/DIN Studio_0.8.0-alpha.8_portable_x64.zip` |
| Версия | `0.8.0-alpha.8` |
| Размер | 6 043 884 байта |
| SHA-256 | `77FD68752F4013B4727A2738B409DB9CEC3626882130F0111035F54321EB7B63` |

Сборка: `poc\desktop\build.ps1` и `poc\desktop\package-portable.ps1`; `ARCHIVE_VERIFY=OK`.

## Ограничения

- Нативный диалог сохранения (`IFileSaveDialog`, DirectUI) не отдаёт поле имени через `GetDlgItem` и не имеет `ValuePattern`/`InvokePattern` для кнопки в UI Automation. Сценарий подтверждает запись по появлению нового `.dinproj`, поэтому не зависит от точного имени копии.
- H-1 и H-3 проверены анализом кода, без отдельного воспроизведения.
- Сценарий миграции остаётся вне репозитория (временный каталог) и не коммитится: он требует нативного диалога сохранения и ручной настройки окружения.

## Изменённые файлы

- `crates/din-core/src/lib.rs` — `ProjectCore::set_structure_dirty` для отката признака несохранённого реестра.
- `poc/desktop/src-tauri/src/core_session.rs` — откат сохранения, запрет удаления последнего щита, генерация ID документов, новые тесты.
- `poc/desktop/src-tauri/src/main.rs` — открытие v2-копии по фактическому пути, регрессионный тест.
- `src/main.tsx` — защита последнего щита, `uid()` для `commandId`, возврат при ошибке переключения документа.
- `src/shell/components/LeftDock.tsx` — подсчёт щитов и блокировка удаления единственного щита.
- `tests/project-documents.test.mjs`, `tests/smoke/alpha8-i-smoke.mjs`, `tests/smoke/dialog.ps1`, `docs/alpha8/desktop-smoke.md` — новые регрессии и документация запуска.
