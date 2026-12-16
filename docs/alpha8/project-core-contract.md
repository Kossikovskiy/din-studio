# Project Core — граница Rust/TypeScript и типизированный контракт (пакет H)

Статус: реализовано в виде автономных библиотек `din-core`/`din-storage`; новый
путь записи в Portable **не включён** до регрессионных проверок. Основание:
`docs/adr/ADR-Desktop-First.md`, `docs/specs/DINPROJ-v2.md`, контракт пакета B
(`src/adapter/contract.ts`).

## 1. Граница ответственности

| Слой | Владеет | Не владеет |
| --- | --- | --- |
| TypeScript / React (`src/model.ts`, `src/session.ts`, `src/panel/`) | изменяемое содержимое активного документа Щитовой, локальная Undo/Redo-история, generation сессии, UI | реестр проектов, глобальные ревизии, формат файла |
| `PanelAdapter` (`src/adapter/panel-adapter.ts`) | согласованный снимок, проверка generation/revision, публикация событий после фиксации | предметная модель и запись файла |
| `din-core` (Rust) | `ProjectId`/`DocumentId`/`ObjectRef`, реестр документов, ссылки, ревизии, дедупликация `CommandId`, жизненный цикл, неизменяемые снимки | Undo/Redo, файловая система, Tauri, UI, изменяемая модель Щитовой |
| `din-storage` (Rust) | байты контейнера DINPROJ v2, manifest, CRC/SHA-256, временные файлы, lock, `.bak` | предметная модель, команды редактора |
| Tauri | транспорт (IPC, диалоги, portable-каталог) | предметная логика |

Tauri-проект подключён через локальные зависимости
(`poc/desktop/src-tauri/Cargo.toml`) и изолированную read-only команду
`dinproj_v2_inspect`. Существующие `project_open*` / `project_save*` не изменены.

## 2. Типизированный контракт

Идентификаторы и ревизации в Rust — новые типы, а не строки из имени файла:

| TypeScript (пакет B) | Rust (`din-core`) | Правило |
| --- | --- | --- |
| `ProjectId` | `ProjectId` | `^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$` |
| `DocumentId` | `DocumentId` | тот же алфавит, уникален в проекте |
| `LocalId` | `LocalId` | непустой, ≤ 100 байт; уникален только внутри документа |
| `CommandId` | `CommandId` | дедупликация по отпечатку команды |
| `Generation` | `Generation` | растёт при смене проекта; 0 допустим |
| `ProjectRevision` / `DocumentRevision` | одноимённые типы | ≥ 1, монотонно |
| `ObjectRef` | `ObjectRef { project_id, document_id, kind, local_id }` | area — документ, не глобальный ID |
| `PanelSnapshot` | `DocumentSnapshot` | неизменяемая глубокая копия `content` |

Типы документов: `Board` ≡ `panel` контракта B, плюс `Building` и `Points`.
Ссылки: `Link { id, kind, from, to }`, конец — `Document(id)` или `Object(ObjectRef)`.

### Запросы

`Query::{Describe, ListDocuments, Snapshot(DocumentId), Links, SaveGuard(DocumentId)}` →
`QueryResult::{Description, Documents, Snapshot, Links, SaveGuard, Unavailable}`.

### Команды и результаты

```
Command::ConfirmSnapshot { command_id, document_id, generation, expected_revision, content }
Command::SwitchGeneration { command_id, generation }
Command::MutateLink { command_id, link }        // всегда Forbidden
Command::Close { command_id }
```

`CommandOutcome<T> = Applied { value, project_revision, document_revision, events }
                   | Rejected { status, error, current_revision }`.

`status` сохраняет исходы контракта B: `applied | unavailable | forbidden |
cancelled | conflict`. Коды ошибок: `stale-revision`, `stale-generation`,
`wrong-document`, `command-id-reused`, `dedup-window-exhausted`,
`forbidden` (междокументные мутации), `not-available`, `invalid-arguments`.

`Event` публикуется **только после фиксации**: `ProjectOpened`,
`DocumentCommitted`, `GenerationSwitched`, `ProjectClosed`. Повторная доставка
`CommandId` с тем же отпечатком возвращает сохранённый результат и `events: []`.

## 3. Порядок передачи и подтверждения изменений

1. Редактор меняет документ; `PanelAdapter` публикует `documentChanged` **после**
   commit редактора, не до него. Undo/Redo остаётся у редактора.
2. Host запрашивает `PanelAdapter.snapshot()`: создаётся независимая копия
   содержимого с парой `(generation, projectRevision, documentRevision)`.
3. Host вызывает `din_core::ProjectCore::execute(ConfirmSnapshot{ expected_revision =
   documentRevision из снимка, content }, apply)`. Core сверяет generation и
   ревизию; при расхождении возвращает `conflict` и **не мутирует** состояние.
4. Только при `Applied` host собирает байты документа из снимка и вызывает
   `din_storage::rebase(containers, expected_revision, updates)` → байты ревизии N+1.
5. `din_storage::save(path, bytes, SaveOptions{ expected_revision, expected_hash,
   expected_len, owner, allow_replace })`; по умолчанию `allow_replace = false`
   и создаётся новая копия рядом. Успех = `Saved`; всё остальное — не успех.
6. Host проверяет `din_core::is_save_current(SaveGuard)` **после** записи и только
   тогда вызывает `mark_saved(guard)`. Если пока шла запись пришла ревизия N+1,
   `dirty` не сбрасывается и файл не перепривязывается (R-03).
7. При любой ошибке передачи изменение не объявляется ни синхронизированным,
   ни сохранённым: Core остаётся на прежней ревизии, событий нет.

## 4. Надёжность записи

- `save` проверяет контейнер до записи, пишет temp рядом с назначением,
  `sync_all`, перечитывает temp и повторяет полную проверку, затем либо
  `persist` (при явном `allow_replace`, Windows `MoveFileExW(REPLACE_EXISTING)`),
  либо новую копию.
- Эксклюзивный lock рядом с файлом: параллельная запись или оставшийся lock —
  `CONFLICT`; молча удалять чужой lock запрещено (`recover` / `recover_from_backup`).
- Сверка хеша/длины открытого файла → `EXTERNAL_CHANGE`; сверка ревизии →
  `STALE_REVISION`. Запись поверх существующего файла без открытия — `CONFLICT`
  (защита G-01).
- **Атомарный compare-and-swap файла не обещается**: проверка и замена — разные
  операции. При отсутствии гарантий платформы используется новая копия.
- Проект открывается только после `verify`; при неизвестной версии/возможности
  доступна лишь сводка `probe` (имена записей, `format`, `version`, `projectId`).

## 5. Известный блокер

Междокументные мутации с участием действующей Щитовой заблокированы
(`MutateLink` → `forbidden`). Для них нужен отдельный транзакционный контракт
(пакет I): две системы истории не должны одновременно владеть одним изменением.
По этой причине новый путь записи в-running Portable не включён: реализован и
проверен headless-сценарий (`crates/din-storage/tests/vertical.rs`), а Tauri
подключён только read-only командой. Переключение `project_save*` потребует
регрессионных проверок и отдельного решения владельца.
