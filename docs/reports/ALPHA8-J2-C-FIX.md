# ALPHA8-J2-C-FIX — отчёт разработчика

**Статус:** READY FOR MANUAL ACCEPTANCE (автоматические проверки пройдены; ручная приёмка владельцем ещё не выполнена).
**Задача:** ALPHA8-J2-C-FIX (исправление двух дефектов комплексной приёмки ALPHA8-J2-C).
**Модель:** Hy4 Flash (Polza), `tencent/hy4-flash`. Платные модели не привлекались; отдельного учёта стоимости в задаче не велось.
**Ветка:** `alpha8/unified-equipment-library-j`; worktree `C:/Users/Михаил/.codex/worktrees/alpha8-unified-equipment-library-j`.
**База:** `462fff73625183485308039604f854ec3a3a5af6`.
**Коммит кода:** `66a88c7f2d530ccf5251ccd4e3fd271bdc61dd84`.
**Каталог артефактов:** `C:/Users/Михаил/Documents/ChatGPT/Щитовая/din-studio-artifacts/ALPHA8-J2-C-FIX` (каталог `ALPHA8-J2-C` не перезаписывался).

## 1. Причины дефектов

### FIX-001 — автономная HTML-сборка сохраняла JSON вместо контейнера
`saveRoute()` для браузера возвращал `browser-json`; кнопка «Скачать проект» вызывала `downloadJson()`. Полноценный сериализатор `packUnifiedDinproj` existed, но в браузерном маршруте сохранения не вызывался.

Дополнительный дефект выявился во время приёмки: `packUnifiedDinproj` всегда собирал один документ `board-main`. Если открыть контейнер с зданием и щитом (`bld-c`, `brd-c`), при сохранении `documentId` подменялся и привязки оборудования (`brd-c/c-old`, `brd-c/c-new`) теряли свою ревизию.

### FIX-002 — Portable игнорировал реестр оборудования проекта
Rust `core_open` возвращал документы и состояние сессии, но не передавал в TS `project.json.equipment`. Редактор разрешал модель только по `modelId` через каталог, поэтому обе ревизии одной модели получали характеристики первой модели каталога. `customFigures` остаются производными данными редактора и не являются вторым хранилищем реестра; рассинхронизация устранена тем, что источником графики стал снимок из `project.json`.

### Причина ложного провала первого Portable-прогона
EXE собирался командой `cargo build --release` напрямую и встраивал устаревший `poc/desktop/dist/index.html` (19:58), хотя свежая оболочка была в `dist-shell/shell.html` (21:17). build.rs не отслеживает изменение frontend. лечение: документированный `poc/desktop/build.ps1` (копия с проверкой SHA + принудительная пересборка crate). После этого UI показал 36/66 мм и 10/0 контактов.

## 2. Архитектура и поток данных

**HTML, сохранение:** `saveCurrent()` → `saveRoute()` = `browser-dinproj` → `saveBrowserDinproj()` → `packUnifiedDinproj(snapshot, {documents, electrical, ifcBytes, ifcName})` → `downloadBinary(name, bytes, 'application/zip')` с расширением `.dinproj`. Второй сериализатор не создан. «Сохранить как» в браузере остаётся диагностическим JSON по согласованному решению.

**HTML, открытие:** `unpackUnifiedDinproj()` возвращает `project`, `manifest`, `documents`, `modules`, `equipment`; `applyUnifiedContainer()` восстанавливает все документы контейнера и применяет `adoptUnifiedProject()`.

**Portable, открытие:** диалог Windows → `project_open` → `core_open` → `CoreSession::open` → `OpenedV2.equipment` (копия `project.json.equipment`) → IPC → `applyV2()` → `adoptUnifiedProject()` → overlay → `deviceModel(device)` по `(modelId, instanceId)`.

**Portable, сохранение:** `projectEquipmentForSave()` строит реестр по всем загруженным щитам → `coreSave(documents, equipment, ...)` → `reconcile_project_json()` предпочитает присланный TS-реестр, сохраняя привязки по `documentId/instanceId`.

**Overlay:** снимки хранятся по ключу `modelId@revision`; `instanceRevisions` фиксирует ревизию экземпляра, `pinned` — ревизию по умолчанию для запросов без экземпляра. `setProjectModelResolver()` и `getModel()` принимают `instanceId`; это позволяет двум экземплярам одной модели иметь разные размеры, контакты, монтажную графику и атрибуты спецификации.

## 3. Изменённые файлы

| Файл | Роль |
| --- | --- |
| `src/dinproj-v2.ts` | маршрут `browser-dinproj`; `OpenedV2.equipment` |
| `src/project/app-file.ts` | `UnifiedPackDocument`, многодокументная упаковка, `documents`/`modules` при распаковке, `currentUnifiedEquipment()` |
| `src/main.tsx` | `saveBrowserDinproj`, `collectUnifiedDocuments`, `applyUnifiedContainer`, adoption реестра при открытии/сохранении, передача `instanceId` |
| `src/library/project-overlay.ts` | ревизионно-экземплярный overlay |
| `src/model.ts`, `src/shell/main.tsx` | resolver по `instanceId` |
| `src/nativeFiles.ts` | контракт `coreSave` с `equipment` |
| `poc/desktop/src-tauri/src/core_session.rs` | `OpenedV2.equipment`, `save(..., equipment)`, `reconcile_project_json`, Rust-регрессия |
| `poc/desktop/src-tauri/src/main.rs` | аргумент `core_save` и передача в сессию |
| `tests/alpha8-j2c-fix.test.mjs` | 7 регрессий FIX-001/FIX-002, включая каталог и многодокументность |
| `tests/unified-file-ops.test.mjs` | обновлённые ожидания маршрута и контракта |

## 4. Реально выполненные проверки

| Команда | Результат |
| --- | --- |
| `npx tsc --noEmit` | exit 0 |
| `npm test` | 378 tests, 378 pass, 0 fail |
| `node --test tests/alpha8-j2c-fix.test.mjs tests/dinproj-parity.test.mjs tests/project-v3.test.mjs` | 47 tests, 47 pass |
| `cargo test --locked --manifest-path crates/din-storage/Cargo.toml` | ok |
| `cargo test --locked --manifest-path poc/desktop/src-tauri/Cargo.toml` | 69 tests, 69 pass |
| `node tools/shell-smoke.mjs <dist-shell file URL>` | 31/31 PASS |
| `node tools/alpha8-g-smoke.mjs <dist-shell file URL>` | 17/17 PASS |
| `node tools/package-e-smoke.mjs <dist-shell file URL>` | 24/24 PASS |
| `node tools/panel-interaction-smoke.mjs ...` | 15 шагов, 0 проблем |
| `npm run build` | exit 0, собраны `dist/index.html` и `dist-shell/shell.html` |
| `poc/desktop/build.ps1` | SHA копии проверен, EXE пересобран |
| `poc/desktop/package-portable.ps1` | `ARCHIVE_VERIFY=OK`, 6 097 850 байт |
| `git diff --check` | exit 0 (только предупреждения о LF/CRLF) |

Проверки повреждённых контейнеров, лимитов размера, SHA-256 записей и несовпадения размеров прошли в составе `npm test` (в том числе `project-v3.test.mjs` и `dinproj-parity.test.mjs`). Крупные ZIP-bomb-фикстуры не создавались.

### E2E в реальном UI

**Автономная HTML-сборка (Edge, playwright-core, `http://127.0.0.1:4174/`):** 0 проблем.
- Создан проект, добавлены 2 устройства; сохранение дало `.dinproj` (ZIP), повторное открытие сохранило устройства.
- `control-C`: ширины моделей **36 и 66 мм** (по rect выделения), контакты **10 и 0**.
- Копия/удаление/undo/redo: **3 → 2 → 3 → 2**; перемещение `c-new` (120,100) → (225.9,164.7).
- Сохранение и повторное открытие: ревизии 36/66 и позиция сохранены; внутри ZIP — документы `bld-c`, `brd-c` и обе ревизии.

**Windows Portable (EXE + WebView2 CDP, диалог открытия управлялся через UI Automation):** 0 проблем.
- control-C: 36/66 мм, контакты 10/0; копия/удаление/undo/redo 3/2/3/2; перемещение и сохранение файла; повторное открытие — ревизии и позиция сохранены.
- Открыт контейнер, сохранённый HTML: 36/66 мм, позиция 225.9.
- Проект, созданный в HTML, отредактирован и сохранён в Portable.

**Обратный обмен Portable → HTML (Edge):** 0 проблем. HTML открыл `portable-saved-html-project.dinproj` (2 устройства, позиция 70.7/34) и `portable-saved-revisions.dinproj` (36/66 мм, позиция 225.9).

**Разбор сохранённых файлов TS `unpackProjectV3`:** все три файла — контейнеры v3 с корректным манифестом; `portable-C` и `portable-HTML-C` содержат `bld-c`/`brd-c`, привязки `c-old → 4076907c46b24510`, `c-new → abcdefabcdefabcd`, снимки 36 мм/10 контактов и 66 мм/0 контактов; `portable-HTML-A` содержит обе привязки и снимки моделей.

## 5. Контрольные суммы

| Файл | SHA-256 |
| --- | --- |
| `DIN-Studio-Alpha8-standalone.html` | `9225ef12fec6ccf22b7de49e96a9157de757e183c0970d63fa6a5f0e2f97fb86` |
| `DIN-Studio-Alpha8-shell.html` (= `poc/desktop/dist/index.html`) | `e4c5546e15c72a4466c37586fdad2cef0c1b5e576afbe76e05036c31837786d1` |
| `din-studio-desktop-poc.exe` | `d8e05c30f321c45383bf6b6cb7e328099c65f190f7f132c9bb56b72aecf81bbc` |
| `DIN-Studio-Alpha8-portable.zip` | `6624a24f0413e56084ef059af21f9440d7405628e5dd92232e0a38c4dcc5d8b0` |
| `control-C-revisions.dinproj` | `60cf4d9504ea842b33bdf9abba742da4f48febc7e4490df67c5964a2a28caf72` |
| `html-created-project.dinproj` | `5b532fe1b453c71251b6b0ebb83bd6484bbaf729b5269613cd0e777f34495192` |
| `html-saved-revisions.dinproj` | `a199b58aebf53507b26385105570c44112e6ae8636c876f6e3039bc554b7dc3a` |
| `portable-saved-revisions.dinproj` | `d28d8d513190f89de390c13c5451e914fbb09831c45067101f9efcdde14946a5` |
| `portable-saved-html-project.dinproj` | `aadb3cba30a69c1b59bb26b3dfbf02fe4b23920110cb606734785ccd9a4474c4` |

Полный список — в `SHA256SUMS.txt` каталога артефактов; все суммы перепроверены (`SHA256SUMS=OK`, 10 файлов).

## 6. Состояние и ограничения

- Коммит кода создан в задачной ветке; push, merge, rebase не выполнялись. `main` не изменён.
- Рабочее дерево после коммита кода содержит только этот отчёт (отдельный коммит документации). Скриншоты, перезаписанные smoke-скриптами, восстановлены из HEAD.
- Ручная приёмка владельцем не выполнялась. Геометрия и спецификация не являются проверкой электрической безопасности.
- Посторонний текст с «инструкциями агенту», обнаруженный на рабочем столе во время диагностики диалога, недоверенный и не исполнялся.
- Следующий шаг: независимое ревью финального SHA, ручная приёмка по `README.txt`, затем согласование публикации. Push — только с явного разрешения.
