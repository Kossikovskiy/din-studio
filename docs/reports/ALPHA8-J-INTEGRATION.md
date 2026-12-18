# ALPHA8-J-INTEGRATION — отчёт разработчика

**Статус:** READY FOR INTEGRATION APPROVAL.
**Задача:** ALPHA8-J-INTEGRATION (завершение интеграции ALPHA8-J и подготовка базы для ALPHA8-UX).
**ID:** ALPHA8-J-INTEGRATION. **Модель:** Hy4 flash Free (`hy4-flash-free`).
**Ветка отчёта:** `alpha8/ux-redesign`; worktree `C:/Users/Михаил/.codex/worktrees/alpha8-ux-redesign`.
**База worktree (интеграционный SHA):** `15739c55ef4f5687651c73d7d7a1fa9ddb2941ed`.

Интеграция в общую ветку **не выполнялась**: слияние изменяет опубликованную историю и требует
явного решения владельца. Контрольная сборка выполнена на принятом владельцем SHA, нормально
не совпадающем с результатом слияния только по техническим метаданным ZIP/EXE.

## 1. Фактическое состояние PR и SHAs

| Объект | Значение |
| --- | --- |
| Принятый владельцем SHA J (17.12.2026) | `15739c55ef4f5687651c73d7d7a1fa9ddb2941ed` |
| Локальная и удалённая ветка J | `alpha8/unified-equipment-library-j` = `15739c5` (совпадают) |
| PR №4 | open, не draft, не merged; head J `15739c5`, base `alpha8/adapter-contract-b` `669e678`; `mergeable: true`, `mergeable_state: clean`, 29 commits, 76 файлов |
| PR №3 | open, draft; **head — `alpha8/adapter-contract-b` `669e678`** (текст описания устарел: в нём указан `alpha8/project-structure-i`), base `integration/alpha-7-final` `ea78a07` |
| `origin/alpha8/adapter-contract-b` | `669e678` = head PR №3 = base PR №4 |
| Локальная `alpha8/adapter-contract-b` | `1685929` — устаревшая, на 18 коммитов позади origins; не использовалась |
| `main` / `origin/main` | `f7093d50c6ea086d10a0b20b1d760b37224d22f1`, совпадают, не изменялись |
| Родство | `669e678` — прямой предок `15739c5`; `git merge-base` = `669e678`; ровно 29 коммитов, конфликтов нет; `main` не является предком `669e678` |

Проверка опубликованного SHA: локальный и удалённый ref J, `head.sha` PR №4 и принятый владельцем
SHA совпадают побайтово. Повторного независимого ревью J не проводилось по прямому запрету задачи.

### CI на контрольных SHA (GitHub Actions API)

| SHA | Проверка | Результат |
| --- | --- | --- |
| `15739c5` (J) | Tests (node --test), run 50137045717 | success |
| `15739c5` | TypeScript check, run 50137045717 | success |
| `15739c5` | Frontend builds (shell + control), run 50137045717 | success |
| `15739c5` | Build and package Windows Portable, run 50137045993 | success |
| `15739c5` | CodeRabbit | skipped (reviews disabled for base branch) |
| `669e678` (PR №3) | Tests / TypeScript / Frontend / Portable, runs 49905696947, 49905696946 | success |
| `669e678` | CodeRabbit | skipped (321 файл > лимита 100) |

## 2. Интеграция: точное предложение владельцу

Общей веткой Alpha 8 является `alpha8/adapter-contract-b`: она одновременно служит head PR №3
и base PR №4. Безопасная интеграция — принять PR №4 **в эту ветку**; это не создаёт новых веток,
дублей коммитов и не трогает `main`.

**Рекомендуемое действие (GitHub UI):** «Merge pull request #4» в base `alpha8/adapter-contract-b`
типом «Create a merge commit» (fast-forward через UI недоступен); результат — те же 29 коммитов
в истории ветки.

**Эквивалент через CLI (только после явного разрешения):**

```powershell
git fetch origin
git worktree add --detach C:/Users/Михаил/.codex/worktrees/alpha8-j-merge origin/alpha8/adapter-contract-b
git -C C:/Users/Михаил/.codex/worktrees/alpha8-j-merge merge --ff-only origin/alpha8/unified-equipment-library-j
git -C C:/Users/Михаил/.codex/worktrees/alpha8-j-merge push origin HEAD:refs/heads/alpha8/adapter-contract-b
```

**Ожидаемый результат:** `origin/alpha8/adapter-contract-b` переходит с `669e678` на `15739c5`
fast-forward без конфликтов; PR №4 автоматически закрывается как merged; head PR №3
(`alpha8/adapter-contract-b`) начинает включать J, CI PR №3 перезапускается; `main` и
`integration/alpha-7-final` не меняются. Force push и rebase не применяются. После этого
достаточно повторить контрольный минимум на новом head PR №3 и статус становится
**READY FOR UX DEVELOPMENT**.

Локальную ветку `alpha8/adapter-contract-b` (`1685929`) обновлять напрямую нельзя без
предварительного `--ff-only` от origin: она отстаёт на 18 коммитов.

## 3. Контрольная сборка

Все команды выполнялись в worktree J на SHA `15739c5`, Node `v26.14.0`. Каталог артефактов —
`C:/Users/Михаил/Documents/ChatGPT/Щитовая/din-studio-artifacts/ALPHA8-J-INTEGRATION`;
каталог `ALPHA8-J2-C-FIX` не перезаписывался.

| Проверка | Фактический результат |
| --- | --- |
| `npm test` | 378 tests, 378 pass, 0 fail (68,66 с) |
| `npx tsc --noEmit` | exit 0 |
| `node --test tests/dinproj-parity.test.mjs tests/project-v3.test.mjs tests/alpha8-j2c-fix.test.mjs` | 47/47, exit 0 |
| `cargo test --locked --manifest-path crates/din-storage/Cargo.toml` | ok: 4 + 1 тест, 0 fail |
| `cargo test --locked --manifest-path poc/desktop/src-tauri/Cargo.toml` | 69 passed, 0 failed |
| `npm run build` | exit 0; `dist-shell/shell.html` и `dist/index.html` |
| `node tools/shell-smoke.mjs <dist-shell file URL>` | RESULT 31/31 |
| `node tools/alpha8-g-smoke.mjs` | RESULT 17/17 |
| `node tools/package-e-smoke.mjs <dist-shell file URL>` | RESULT 24/24 |
| `node tools/panel-interaction-smoke.mjs` (HTTP preview `127.0.0.1:4173`) | 15 шагов, 0 проблем, exit 0 |
| `poc/desktop/build.ps1 -Html .\dist-shell\shell.html` | exit 0, `Verified embedded HTML: 17924708 bytes` |
| `poc/desktop/package-portable.ps1` | `ARCHIVE_VERIFY=OK version=0.8.0-alpha.8`, 6 097 850 байт |
| `git diff --check` (в worktree J) | exit 0 |

Контрольный минимум достигнут полностью: Node 378/378, Portable Rust 69/69, Shell Smoke 31/31,
Alpha 8 G 17/17, Package E 24/24.

### Актуальность встроенного frontend

- `dist-shell/shell.html`: SHA-256 `E4C5546E15C72A4466C37586FDAD2CEF0C1B5E576AFBE76E05036C31837786D1`.
- `poc/desktop/dist/index.html` после `build.ps1`: тот же SHA — совпадение подтверждено.
- Оба HTML-артефакта побайтово совпадают с контрольными суммами отчёта `ALPHA8-J2-C-FIX`, то есть
  frontend детерминирован. `build.rs` не отслеживает frontend, поэтому использован только
  документированный `build.ps1 -Html`; устаревшая встроенная сборка исключена.

### Артефакты и контрольные суммы

Каталог: `C:/Users/Михаил/Documents/ChatGPT/Щитовая/din-studio-artifacts/ALPHA8-J-INTEGRATION/`

| Файл | Размер | SHA-256 |
| --- | --- | --- |
| `DIN Studio_0.8.0-alpha.8_portable_x64.zip` | 6 097 850 | `0DEF0921DA46E5C28D70619496CE82EA28A3B59911FF812F93115D93840E2F21` |
| `shell.html` | 17 924 708 | `E4C5546E15C72A4466C37586FDAD2CEF0C1B5E576AFBE76E05036C31837786D1` |
| `index.html` | 17 845 680 | `9225EF12FEC6CCF22B7DE49E96A9157DE757E183C0970D63FA6A5F0E2F97FB86` |

`SHA256SUMS.txt` перепроверен: 3 файла, `verify=True`. Состав ZIP: `din-studio-desktop-poc.exe`
(13 597 184; SHA `D13335BB87337FBC995EC0DC200F93F0F2E33775C2830100B8111B8265F28324`),
`portable.flag`, `PORTABLE.txt`. Отдельно сохранены отчёты `panel-interaction-4173/`;
промежуточные неудачные прогоны `panel-interaction/` и `panel-interaction-http/` оставлены как
свидетельство диагностики.

SHA ZIP и EXE отличаются от значений `ALPHA8-J2-C-FIX` из-за пересборки release и времени в
ZIP; это не расхождение исходников — HTML-артефакты совпадают побайтово.

### Ограничение воспроизведения panel-interaction

При запуске `panel-interaction-smoke.mjs` с `APP_URL=file://…/dist/index.html` сценарий падает на
шаге «wire created and selected» (`endpoint handles are missing`), 7 шагов, 2 проблемы. При
использовании документированного HTTP-preview (`http://127.0.0.1:4173/`, its SHA совпадает со
свежей сборкой) тот же сценарий даёт 15 шагов и 0 проблем. Это особенность вызова, а не
регрессия продукта; в отчёте J использовался HTTP-путь.

## 4. Карта архитектуры интерфейса (для ALPHA8-UX)

### Точка входа и сборка

- `shell.html` → `vite.shell.config.ts` (`rollupOptions.input: shell.html`, singlefile) →
  `src/shell/main.tsx` → `src/shell/App.tsx` → `dist-shell/shell.html` (`npm run build:shell`).
- Historical control editor: `index.html` → `src/main.tsx` → `dist/index.html`.
- `poc/desktop/build.ps1` копирует `dist-shell/shell.html` в `poc/desktop/dist/index.html` →
  Tauri/WebView2 Portable. UI-слой — React 19 + TypeScript, рендер SVG в редакторе.

### Компоненты оболочки (`src/shell/components/`)

`TopBar.tsx` (шапка, файловое `<details>`-меню, dirty-индикатор) · `ModuleNav.tsx` (левая навигация
по рабочим пространствам, compact-режим) · `LeftDock.tsx` (вкладки tree/catalog, поиск, дерево,
слот каталога, resize) · `CenterArea.tsx` (заголовок, toolbar-слот, board-слот, zoom/fullscreen) ·
`RightDock.tsx` (inspector-слот) · `BottomArea.tsx` (статус, координаты, панель проблем) ·
`ResizeHandle.tsx` · `CommandPalette.tsx` (Ctrl+K, группы, навигация, выбор).

### Границы адаптера редактора

- `src/adapter/contract.ts` (версия 1, брендированные ID, `PanelCommandMap`, `ObjectRef`,
  `SelectionOrigin`), `guards.ts`, `panel-adapter.ts`.
- `src/panel/editor-bridge.ts`: `PanelEditorSlots` (`catalog`, `toolbar`, `board`, `inspector`,
  `status`), `PanelEditorInfo`, `EditorCapabilities`, `PanelEditorHandle`, подписка
  `subscribeEditor`.
- `App.tsx` монтирует `<PanelEditor initial={null} slots={editorSlots} />` и общается только через
  bridge + адаптер; `src/shell/integration.ts` — реестр команд и слот адаптера.
- Второй модели предмета и второго Undo нет; `setProjectModelResolver()` в `src/shell/main.tsx`
  указывает на `src/library/project-overlay.ts`.

### Каталог оборудования и инспектор

- `src/library/{index,unified-library,project-overlay,app-integration,types}.ts`: единый
  `sharedLibrary()` / `sharedCatalogReader()`, `libraryEquipmentCandidates()` для палитры,
  `window.__dinEquipmentLibrary` — только диагностический мост.
- Инспектор, панель инструментов, каталог и контекстное меню принадлежат редактору: слоты
  `catalogSlot`/`toolbarSlot`/`inspectorSlot` заполняются `src/main.tsx`; контекстное меню —
  `src/ContextMenu.tsx`, вызывается из `src/main.tsx`. У оболочки своё контекстное меню отсутствует.

### CSS и дизайн-токены

- `src/shell/shell.css` — токены UX-0001 (`:root`: `--workspace`, `--surface`, `--ink`,
  `--secondary`, `--divider`, `--control`, `--accent`, `--selected`, `--focus`, `--warning`,
  `--error`, `--disabled-*`), 13 px / 18 px, Segoe UI; классы `.shell-app`, `.shell-topbar`,
  `.shell-body`, `.shell-nav`, `.shell-left`, `.shell-right`, `.dock-*`, `.tree-*`, `.catalog-*`.
- `src/shell/commands/commands.css` — палитра команд.
- `src/styles.css` — стили редактора; `src/ifc/styles.css` — изолированный IFC-прототип.
  CSS-in-JS не используется; `cssCodeSplit: false`.

### Навигация, дерево, сохранение раскладки

- `src/shell/demo.ts`: `WORKSPACES` — 3 доступных (`panel`, `project`, `catalog`) и 5
  недоступных с причиной (`points`, `routing`, `schematics`, `documentation`, `ifc`);
  `activeWorkspaceId` хранится в профиле.
- `src/shell/project-tree.ts` + вкладка tree в `LeftDock.tsx`: данные из `info.tree`, локальные
  `expanded`/`search` в `App.tsx`; выбор уходит через `selectObject(..., 'tree')`.
- `src/shell/profile.ts`: `PROFILE_STORAGE_KEY = 'din-shell.profile.v1'`, schema 1,
  `ShellLayout` (видимость/ширины доков, `compactNav`, панель проблем, workspace, fullscreen),
  нормализация с ограничениями `DOCK_LIMITS`; запись в `localStorage` при каждом изменении layout.

### Горячие клавиши и состояние UI

- `src/shell/commands/{types,registry,definitions,search,hotkeys}.ts`: единый реестр команд,
  палитра Ctrl+K, `SHORTCUT_COMMANDS` (Ctrl+K/O/S/Shift+S/Z/Shift+Z/Y, Delete), приоритет
  «палитра → модалка → поле ввода → документ → глобальные». Инструменты Alpha 7 (V/W/H,
  Ctrl+G/C/X/V/D/A) остаются в редакторе.
- `App.tsx` держит UI-состояние (`layout`, `editorInfo`, `leftTab`, `search`, `expanded`,
  `adapterReady`, `paletteOpen`, `paletteQuery`, `activeIndex`, ref-ы выбора и generation).
  Авторитетное состояние документа — в редакторе; оболочка получает его через подписку bridge
  и синхронизирует generation в адаптере.

### Зависимости компонентов

`App.tsx` импортирует все компоненты оболочки, команды, bridge, адаптер, модель, library и
редактор (`../main.tsx`). Редактор **не импортирует** оболочку. Адаптер зависит только от
`contract.ts`/`guards.ts`. `integration.ts` связывает реестр команд с адаптером. Циклов нет.

## 5. Предлагаемые границы ALPHA8-UX

**Можно менять в рамках UX:** `src/shell/shell.css`, `src/shell/commands/commands.css`,
компоненты `src/shell/components/`, композицию в `src/shell/App.tsx`, визуальные параметры
`src/shell/demo.ts`, при necessity — `src/shell/profile.ts` с сохранением ключа и схемы либо
явной миграцией, smoke-ожидания и документацию.

**Не трогать без отдельного решения/ADR:** `src/adapter/*`, `src/panel/editor-bridge.ts`,
`src/model.ts`, `src/project/*`, `src/library/*`, `poc/desktop/src-tauri/src/*`, DINPROJ v3,
идентификаторы команд, стабильные ID, `data-din-shell`, владельцев слотов, формат профиля без
миграции, пользовательские проекты. Не изменять `main`, не начинать K/L/Alpha 9, не applying
AUD-0003–0005, не подключать 3D-ядро.

**До старта реализации:** согласовать визуальную концепцию с владельцем; сохранить текущие
 smoke-селекторы и проверки (31/31, 17/17, 24/24, 15/0) как регрессионный барьер.

## 6. Технические риски

1. Изменение head PR №3 при слиянии PR №4 — владелец должен понимать, что PR №3 автоматически
   пополнится 29 коммитами J.
2. Локальная `alpha8/adapter-contract-b` отстаёт на 18 коммитов: прямое слияние в ней создаст
   расхождение с origin.
3. `build.rs` не отслеживает frontend: сборка Portable возможна с устаревшим HTML; единственный
   безопасный путь — `build.ps1 -Html` со сверкой SHA (в этой задаче сделано).
4. `panel-interaction-smoke` нестабилен на `file://`; использовать HTTP preview.
5. Отсутствует Node 24 в окружении (`v26.14.0`); по действующим инструкциям это не блокер.
6. Реестр задач `din-studio-knowledge` недоступен через GitHub API (404), а локальная копия
   в `DIN UX — консолидация/kb` не содержит записей ALPHA8-J/UX. ID выдан владельцем; коллизий
   в ветках и отчётах репозитория не найдено.
7. Во время работы основной worktree был параллельно переключён другим агентом на
   `alpha8-ux-b/interactive-concepts` (`72feef2`); данная задача его не изменяла и не трогала
   worktree DIN-UX / DIN-Experiment.
8. ZIP/EXE-суммы не воспроизводятся между пересборками; сравнивать следует HTML-артефакты.
9. Геометрия и спецификации не являются проверкой электрической безопасности.

## 7. Сведения для DIN-Docs

- Записать карточку `ALPHA8-J-INTEGRATION` в реестр задач и журнал; статус —
  **READY FOR INTEGRATION APPROVAL**, владелец должен разрешить merge PR №4.
- Отметить контрольные SHA: принятый `15739c5`, base `669e678`, `main` `f7093d5`.
- Привязать отчёт к PR №4 и successful CI runs 50137045717 / 50137045993.
- После merges зафиксировать новый head `alpha8/adapter-contract-b` и перевести статус в
  **READY FOR UX DEVELOPMENT**; worktree `alpha8/ux-redesign` уже создан от `15739c5`.
- Обновить Links в карточке ALPHA8-J и в разделе «следующее направление» ALPHA8-UX.
- Секретов, пользовательских проектов и машинозависимых путей в Git не добавлялось;
  абсолютные пути артефактов приведены как локальные, не как публичные.

## 8. Состояние и следующий шаг

- Merge, push, rebase, force push не выполнялись; `main` не изменён.
- Повторное ревью J, ALPHA8-K, Alpha 9, пакеты F/H, Project Core не затрагивались; результаты
  AUD-0003–0005 не применялись.
- Worktree `alpha8/ux-redesign` создан, но реализация интерфейса не начиналась.
- **Точный следующий шаг:** владелец разрешает слияние PR №4 в `alpha8/adapter-contract-b`
  (команда в разделе 2); затем повтор контрольного минимума на новом head и передача
  ALPHA8-UX с согласованной визуальной концепцией.
