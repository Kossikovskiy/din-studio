# Отчёт разработчика — ALPHA8-H2 (исправление файловых операций Portable)

**Устранение дефекта ручной проверки Portable: «Открыть проект» показывал только JSON-фильтр и не открывал DINPROJ v1/v2. Единые открытие и сохранение, удаление дублирующих команд.**

## Метаданные

| Поле | Значение |
| --- | --- |
| ID задачи | `ALPHA8-H2` (продолжение пакета H; отдельной карточки в реестре базы знаний нет) |
| Дата | 2026-12-16 |
| Роль агента | разработчик (`din-developer`) |
| Использованная модель | DeepSeek V4.1 Flash (Polza), `deepseek/deepseek-v4.1-flash-1017` |
| Ветка | `alpha8/project-core-h` |
| Базовый коммит | `ceca073026b9d6c74efca2fe29080ebb3588967b` |
| SHA коммита | итоговый локальный коммит этой ветки; отчёт включён в тот же коммит (`git log -1`) |
| Статус | готово к ревью; push, merge, rebase не выполнялись |

## Причина дефекта

- Rust `project_open` (единственная команда, которую вызывала кнопка «Открыть проект») имел фильтр только `.json`, а `project_open_dinproj` был отдельной пользовательской командой с отдельным фильтром.
- В интерфейсе существовали дубли: «Открыть DINPROJ», «Сохранить DINPROJ», «Сохранить копию в DINPROJ v2» в верхней панели, меню «Ещё», стартовом экране, реестре команд и мосте редактора.
- `nativeFiles.coreSave` не передавал обязательный параметр `suggested`, хотя Rust `core_save` требует его в сигнатуре: сохранение v2 падало бы на десериализации аргументов.
- Локальный обработчик клавиш редактора и глобальный обработчик оболочки оба реагировали на Ctrl+O/Ctrl+S.

## Что изменено

### Rust (Portable)

- `poc/desktop/src-tauri/src/main.rs`:
  - `project_open` — единая команда открытия с фильтром «Проекты DIN Studio (JSON, DINPROJ)» и дополнительными фильтрами JSON/DINPROJ; формат определяется по содержимому (`classify_open_bytes`): ZIP-подпись + манифест `din-studio-dinproj` v2 → v2, иной ZIP → DINPROJ v1, иначе UTF-8 JSON с `validate_project`.
  - Результат типизирован: `#[serde(tag="format", rename_all="lowercase")] enum OpenedProject { Json { name, text }, Dinproj { name, data }, V2 { name } }`. Для v2 байты через IPC не копируются: путь остаётся в `pending`, сессию открывает существующий `core_open`.
  - Удалена дублирующая команда `project_open_dinproj` из `invoke_handler`, `build.rs` и `capabilities/main.json`.
  - Обновлено пользовательское сообщение `ensure_no_v2_session` («используйте „Сохранить как“»).
  - `read_project` оставлен только для тестов (`#[cfg(test)]`).
  - Добавлены Rust-тесты: `open_format_is_detected_by_content_not_extension`, `opened_project_serializes_tagged_format_for_ui`.

### TypeScript / UI

- `src/dinproj-v2.ts`: типы `ProjectFormat`, `OpenedProject`; `isZipBytes`; чистая функция `saveRoute`.
- `src/nativeFiles.ts`: `open` возвращает `OpenedProject`; возвращены `save` и `saveDinproj` для сохранения в прежнем формате; `coreSave` принимает и передаёт `suggested`; удалены `openDinproj` и прочие дубли.
- `src/main.tsx`:
  - один `chooseOpen`: v2 → `coreOpen()` + `applyV2`, JSON → `parseProject` + `accept`, DINPROJ v1 → `unpackUnifiedDinproj` + `accept`;
  - один `openFile` для автономной сборки с определением формата по байтам и одним file input (`.json,.dinproj`);
  - один `saveCurrent(saveAs)` для меню, Ctrl+S/Shift+S и палитры:
    - открытая v2-сессия → `coreSave` (та же ревизия / копия);
    - открытый JSON или DINPROJ v1 → сохранение в прежнем формате на месте (`saveLegacy`), без миграции;
    - новый проект и «Сохранить как» → новая v2-копия через `coreCreateV2`; исходный JSON/DINPROJ v1 не изменяется;
  - удалены `chooseOpenDinproj`, `openDinprojFile`, `saveFile`, `saveDinproj`, `saveV2`, меню «Ещё», второй file input, дублирующие кнопки/пункты;
  - формат текущего файла хранится в `formatRef` и сбрасывается при новом проекте/возврате на старт;
  - локальные Ctrl+O/Ctrl+S в редакторе работают только при `!embedded`; в оболочке Alpha 8 остаётся единый реестр команд.
- `src/panel/editor-bridge.ts`, `src/shell/commands/definitions.ts`, `src/shell/App.tsx`, `src/shell/components/TopBar.tsx`: удалены `openDinproj`/`saveDinproj`/`saveV2`; `file.open` описывает JSON, DINPROJ v1/v2; `file.saveCopy` переименована в «Сохранить как» (копия в DINPROJ v2).

### Тесты

- Добавлен `tests/unified-file-ops.test.mjs`: сигнатура и маршрутизация открытия по содержимому, отсутствие дублирующих команд в реестре/меню/UI, матрица `saveRoute` (формат сохраняется, «Сохранить как» и новый проект → v2-копия), передача `suggested` в `coreSave`, единый обработчик клавиш в оболочке.
- Обновлены `tests/package-e.test.mjs`, `tests/panel-adapter.test.mjs`, `tests/project-isolation.test.mjs` под новую сигнатуру `installProject` и единый `chooseOpen`/`openFile`.

## Фактические результаты проверок

| Команда | Результат |
| --- | --- |
| `cargo test --offline` (в `poc/desktop/src-tauri`) | успешно, 61 pass, 0 fail |
| `npm.cmd test` | успешно, 264 pass, 0 fail |
| `npm.cmd run build` (`tsc`, shell + legacy Vite) | успешно; `dist-shell/shell.html` 17 883,02 КБ, `dist/index.html` 17 808,49 КБ |
| `powershell -NoProfile -ExecutionPolicy Bypass -File poc/desktop/build.ps1` | успешно без предупреждений; embedded HTML 17 883 022 байта, release-сборка завершена |
| `powershell -NoProfile -ExecutionPolicy Bypass -File poc/desktop/package-portable.ps1` | успешно; `ARCHIVE_VERIFY=OK version=0.8.0-alpha.8 entries=din-studio-desktop-poc.exe,portable.flag,PORTABLE.txt` |
| `git diff --check` | успешно, без ошибок пробелов/конфликтов |

Portable ZIP после пересборки:
- `poc/desktop/src-tauri/target/release/bundle/portable/DIN Studio_0.8.0-alpha.8_portable_x64.zip`
- размер: 5 950 916 байт
- SHA-256: `10EAA673E9E40B749A2545A4055496B8B2AA238BA87DFCCA3374A2CD52628B6D`

## Ограничения и невыполненные проверки

- Ручной прогон нативного диалога в Windows Portable (клики «Открыть проект», выбор файлов JSON/DINPROJ v1/v2, «Сохранить»/«Сохранить как», проверка ревизий v2) **не выполнялся** — проверены автотесты, типы, сборка и артефакт Portable.
- Автономная браузерная сборка по-прежнему не открывает v2 (показывает сообщение о необходимости Windows-приложения); это прежнее согласованное поведение исторической контрольной сборки.
- В рабочем дереве присутствуют посторонние untracked-каталоги/файлы окружения (`.agents/`, `.claude/`, `skills-lock.json`); они в коммит не включены.

## Следующий шаг

Независимое ревью итогового SHA ветки и ручная проверка файловых сценариев в собранном Portable. Push/merge — только по разрешению владельца.
