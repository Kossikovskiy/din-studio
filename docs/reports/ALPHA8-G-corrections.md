# ALPHA8-G — исправления по независимому ревью REV-ALPHA8-G

| Поле | Значение |
| --- | --- |
| ID задачи | `REV-ALPHA8-G` / пакет исправлений `ALPHA8-G` |
| Дата | 2026-12-16 |
| Роль / модель | din-developer, Hy4 Flash (Polza), `tencent/hy4-flash` |
| Ветка | `alpha8/commands-e` |
| Проверенный ревью SHA | `df0955de1afaf3b85d45480a3d3cfe72b2008642` |
| Коммит архивации отчёта ревью | `f898ecd8c75865bd264dc64d8b2b2a0bef0e21f8` (содержимое не изменено) |
| Коммит исправлений | `b6c07dadaed82f2b6bb9504015bbbc34489f9f86` |
| Окружение | Windows, Node.js `v26.14.0`, npm 11.21.3, cargo 1.100.1, headless Chrome (`playwright-core`) |
| Статус | исправления внесены и проверены; GUI Portable не запускался, официальный релиз не объявлялся |

Вердикт ревью — PASS WITH CORRECTIONS. Исправлены подтверждённые дефекты G-01…G-07,
проверены архитектурные риски R-01…R-05, обновлена документация по Node.js.
Пакеты F и H не начинались, визуальный редизайн и переписывание предметной модели не выполнялись.

## 1. Статус замечаний

| ID | Статус | Исправление | Подтверждающая проверка |
| --- | --- | --- | --- |
| G-01 | Исправлено | В оболочке autosave заблокирован до завершения чтения локальной копии (`localReady`). Добавлен `readLocalProject()` с отдельным признаком `corrupted`: найденный проект устанавливается через `installProject`, повреждённые данные не перезаписываются и показывается сообщение. `installProject` (открытие/создание/восстановление) явно включает autosave. `boot()` автономной сборки сохранил прежний сценарий загрузки. | `tools/alpha8-g-smoke.mjs`: запись автосохранения, рестарт оболочки (1 → 1 устройство), восстановление проекта, отсутствие перезаписи. 17/17 проверок. Дополнительно `alpha7-composite-smoke` (recovery/reopen). |
| G-02 | Исправлено | В `guards.ts` добавлен `existingLocalId()`: принимает унаследованные ID с пробелами/кириллицей (до 128 символов, без управляющих символов) без перенумерации. Строгий `localId()` и однозначность составного ключа (`projectId`/`documentId`/`kind` + `encodeURIComponent`) сохранены. Оболочка использует новый конструктор при выборе из дерева, поиска и холста. | `tests/alpha8-g.test.mjs` (ID `QF 1`, кириллица, 128 символов, разделение по kind, отказ на пустом/слишком длинном/с `\n`); `tools/alpha8-g-smoke.mjs` — выбор через дерево, поиск и холст с проектом, где `devices[0].id = "QF 1"`, без ошибок страницы. |
| G-03 | Исправлено | `routeKey(event, paletteOpen, modalOpen)` блокирует все сочетания при открытом диалоге, кроме Escape; оболочка не переключает fullscreen по Escape при модалке. Обработчик редактора также проверяет `[role="dialog"], .overlay` до Ctrl+O/Ctrl+S, Ctrl+Z/Y и Delete. Палитра оболочки сохраняет собственную навигацию. | `tests/alpha8-g.test.mjs` (Delete, Ctrl+Z/Y/O/S/K → `none`; Escape → `escape`); `tools/alpha8-g-smoke.mjs` — при открытой справке состав документа не меняется, Ctrl+S не создаёт скачивание, Escape закрывает диалог. `package-e-smoke` 24/24. |
| G-04 | Исправлено (без публикации) | `tauri.conf.json`: version `0.8.0-alpha.8`, title «DIN Studio — Alpha 8»; `Cargo.toml` и `Cargo.lock` — та же версия; `<title>` в `index.html` — Alpha 8 (`shell.html` уже содержал Alpha 8). `PORTABLE.txt` и имена ZIP/EXE формируются из версии конфигурации. | `package-portable.ps1`: `ARCHIVE_VERIFY=OK version=0.8.0-alpha.8`; сборка `cargo build --release --locked` создала `din-studio-desktop-poc v0.8.0-alpha.8`; ZIP `DIN Studio_0.8.0-alpha.8_portable_x64.zip`, внутри `PORTABLE.txt` — «DIN Studio 0.8.0-alpha.8». См. §4. |
| G-05 | Исправлено | `tools/shell-smoke.mjs` переведён с удалённых демо-документов (`ЩР-2`) на реальный каталог, борд Щитовой и палитру. Обновлены устаревшие ожидания: доки скрываются атрибутом `hidden`, контур фокуса в интегрированной сборке задаётся токеном редактора `#6c57da`. Тест не отключался. | `node tools/shell-smoke.mjs file:///…/dist-shell/shell.html` — `RESULT 31/31`, exit 0 (было 12/13 с TimeoutError). |
| G-06 | Исправлено | Неиспользуемый проп `generation` удалён из `PanelEditorProps` и вызова `<PanelEditor>`; поколение по-прежнему берётся из `getSession().generation` и синхронизируется адаптером. Гарантии пакета B не изменены. | `tsc --noEmit` exit 0; `npm test` 232/232; `package-e-smoke` 24/24; `alpha8-g-smoke` 17/17. |
| G-07 | Исправлено в продуктовых файлах | Убраны лишние пустые строки в конце `src/adapter/panel-adapter.ts` и `src/panel/editor-bridge.ts`, trailing whitespace в `docs/alpha8/adapter-contract-handoff.md`. Файл `poc/desktop/src-tauri/tauri.conf.json` нормализован к LF при правке версии. | `git diff --check` (HEAD) — exit 0, замечаний нет. Отчёты `REV-DIN-0023.md` и `REV-DIN-0023-R2.md` **не изменялись** по условию задачи; их замечания «new blank line at EOF» в историческом diff сохранены. |

## 2. Архитектурные риски

| ID | Результат |
| --- | --- |
| R-01 | Отложен до измерений производительности. Изменений в построении индекса и статических команд нет. |
| R-02 | **Риск подтверждается кодом и исправлен.** `pendingSelection` хранил только `origin`; повторный выбор уже выбранного объекта оставлял флаг, и следующее событие с холста подавлялось. Теперь хранится ключ `kind:id`, флаг сбрасывается при смене generation/документа, при несовпадении ключа и при завершении выбора. Проверено в `tools/alpha8-g-smoke.mjs`: повторный выбор узла дерева, затем выбор на холсте — без ошибок и потерь события. UI-выделение продолжает оставаться за редактором. |
| R-03 | **Дефект подтверждается и исправлен.** `dirty.current=false` и `setNativeFile()` после `await` могли пометить чистым и перепривязать файл к ревизии N+1. Добавлен `isSaveCurrent()` (`src/session.ts`): сверка объекта проекта и номера ревизии после записи в `saveFile` и `saveDinproj`; при расхождении dirty не сбрасывается, проект не откатывается, выдаётся сообщение о повторном сохранении. Тест: `tests/alpha8-g.test.mjs` (R-03). Ограничение: нативный IPC в headless-браузере недоступен, поэтому проверка логики выполнена на чистой функции; браузерный путь использует скачивание файла без `await native.save`. |
| R-04 | Зафиксировано для пакета H: команды UI по-прежнему идут в `PanelEditorHandle`, а не через `adapter.execute`. Архитектура редактора не переписывалась. |
| R-05 | Без изменений: подтверждённой проблемы роста `commandLedger` нет. |

## 3. Node.js

`AGENTS.md`: «Node.js 24 и 26 … Совместимость с Node.js 24 проверяется на отдельном
этапе подготовки релиза; отсутствие Node 24 в окружении не является ограничением,
блокером или замечанием ревью.» Системное окружение не менялось; проверки выполнялись
на Node.js 26.14.0. Проверка на Node.js 24 не выполнялась и не является блокером.

## 4. Проверки и артефакты

| Команда | Фактический результат |
| --- | --- |
| `npm.cmd test` | `tests 232`, `pass 232`, `fail 0`, exit 0 |
| `node --test tests/alpha8-g.test.mjs` | `tests 3`, `pass 3`, `fail 0` |
| `node node_modules/typescript/bin/tsc --noEmit` | exit 0, вывода нет |
| `npm.cmd run build` | exit 0; `dist/index.html` 17 806 981 байт |
| `npm.cmd run build:shell` | exit 0; `dist-shell/shell.html` 17 882 627 байт |
| `cargo test --locked` (`poc/desktop/src-tauri`) | `44 passed; 0 failed; 0 ignored` |
| `cargo build --release --locked` | `Finished release profile … in 3m 08s`, `v0.8.0-alpha.8` |
| `node tools/shell-smoke.mjs …/dist-shell/shell.html` | `RESULT 31/31`, exit 0 |
| `node tools/panel-shell-smoke.mjs …` | `RESULT 25/25`, exit 0 |
| `node tools/package-e-smoke.mjs …` | `RESULT 24/24`, exit 0 |
| `node tools/alpha7-composite-smoke.mjs` | legacy v4 и сценарий Alpha 7 — PASS, exit 0 |
| `node tools/alpha8-g-smoke.mjs …` | `RESULT 17/17`, exit 0 |
| `git diff --check` | exit 0 |

SHA-256 актуальных сборок:

| Артефакт | Путь | Байты | SHA-256 |
| --- | --- | --- | --- |
| Автономный редактор | `dist/index.html` | 17 806 981 | `C7D3395A005FF89BA90F7A039A56E3F0512F2A7F3114498EF3525B390C549750` |
| Оболочка с редактором | `dist-shell/shell.html` | 17 882 627 | `FC202122B36A8602E0B456B1C17C67A26D1DD0D92C7BB62ACC14A1F1F67C0AA8` |
| Windows Portable ZIP | `poc/desktop/src-tauri/target/release/bundle/portable/DIN Studio_0.8.0-alpha.8_portable_x64.zip` | 5 683 682 | `7B52E053D487257B3537552AE89956CE2176A29A3ABBA4860DC449D2326D807B` |
| Portable EXE | `poc/desktop/src-tauri/target/release/din-studio-desktop-poc.exe` | 12 469 248 | `5EF9CDFCB381A5DD03A09C1D061EDFE9284F8866DEB8AF59A5095F65A2C5A2E5` |

Фронтенд для Portable подготовлен `build.ps1 -Html …\dist-shell\shell.html -PrepareOnly`:
копия `poc/desktop/dist/index.html` проверена по SHA и совпадает с `dist-shell/shell.html`.
`PORTABLE.txt` внутри архива содержит «DIN Studio 0.8.0-alpha.8».

Версионирование: `package.json` и `package-lock.json` оставлены на `0.4.17` — это
версия стабильной автономной Щитовой, зафиксированная в README/SECURITY/CHANGELOG;
перевод её на `0.8.0-alpha.8` создал бы противоречие с документацией выпущенного
редактора. Текущая интеграционная (альфа-)линия версионируется Tauri/Cargo и сборками
в `0.8.0-alpha.8`. Старый ZIP `DIN Studio_0.6.0-alpha.6_portable_x64.zip` остаётся
в каталоге сборки как исторический артефакт и не является частью новой сборки.

Graphify обновлён: `uv tool run --from graphifyy graphify extract . --code-only` —
12 файлов переиндексировано, граф `graphify-out/graph.json`: 2524 узла, 6097 рёбер.

## 5. Ограничения

- GUI Portable не запускался: successful `cargo build`/`package-portable.ps1` подтверждает
  сборку и содержимое архива, но не полную GUI-приёмку. Требуется ручной прогон сценария
  из `docs/reviews/REV-ALPHA8-G.md` (п. 1–8) на Windows.
- NSIS-установщик не пересобирался; обновлена только конфигурация версии/заголовка.
- Производительность на больших документах не измерялась (R-01).
- Проверка на Node.js 24 не выполнялась (не блокер согласно AGENTS.md).
- Исходные отчёты независимых ревью не изменялись.
- Push, merge и rebase не выполнялись.

Подпись: din-developer, Hy4 Flash (Polza), 2026-12-16.
