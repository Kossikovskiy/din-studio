# Отчёт разработчика — INFRA-0008 (Desktop-first: инфраструктура и ADR)

## Метаданные

| Поле | Значение |
| --- | --- |
| ID задачи | `INFRA-0008` (предварительный локальный ID: в доступном реестре базы знаний свободен, резервирование — в `INFRA-0008-kb-sync.md`) |
| Дата | 2026-12-16 |
| Роль агента | разработчик (инфраструктура, документация, ADR) |
| Использованная модель | Hy4 Flash (Polza), `tencent/hy4-flash` |
| Ветка | `alpha8/desktop-first` |
| База (базовый коммит) | `19fec436a7ac8cb40fd432c333b2427cdef0ca4b` (`alpha8/commands-e`, принятый владельцем кандидат) |
| Статус | на ревью; Project Core и визуальная приёмка ожидают решения владельца / отдельной UX/UI-задачи |

## Исходное состояние

- Рабочее дерево на `alpha8/commands-e` проверено: `git status --porcelain` — пусто,
  `git rev-parse HEAD` = `19fec436a7ac8cb40fd432c333b2427cdef0ca4b`.
- Ветка `alpha8/desktop-first` создана из этого SHA в существующей рабочей копии;
  worktree не создавался. Push, merge и rebase не выполнялись.
- Граф Graphify (`graphify-out/graph.json`) использован для ориентации по файлам
  сборки; выводы проверены чтением исходных конфигураций.

## Выполненные работы

1. **Инфраструктура.** Windows Portable — основная сборка; интегрированная
   оболочка Alpha 8 (`dist-shell/shell.html`) — основной frontend-артефакт.
   Автономный редактор переведён в историческую контрольную сборку
   (`build:legacy`), публикация standalone HTML из CI исключена. Дублирующие
   релизные job (`rust-check`, `windows-exe`) объединены в один `portable`.
   NSIS не собирается и не публикуется обязательным сценарием; конфигурация и
   локальная возможность сборки установщика сохранены. Vite dev, preview и
   браузерные smoke-скрипты сохранены. Рабочий код, WASM/IFC и инструменты не
   удалялись.
2. **ADR.** `docs/adr/ADR-Desktop-First.md`: границы TypeScript/React и Rust/Tauri,
   список приоритетных вычислительных модулей, сравнение Project Core A/B/C по
   интеграции, производительности, транзакциям, Undo/Redo, нескольким документам,
   headless и MCP; рекомендован гибрид C. Project Core не реализован, вторая
   авторитетная модель и массовый порт на Rust не создавались.
3. **Документация.** Обновлены `README.md`, `README.ru.md`, `AGENTS.md`,
   `ROADMAP.md`, `BUILD.md`, `ARCHITECTURE.md`, `docs/architecture.md`,
   `docs/ci.md`, `docs/desktop-foundation.md`, `docs/project-core.md`. Добавлены
   `docs/alpha8/desktop-first-transition.md` (инвентарь сценариев, процесс
   Portable, визуальные замечания), `docs/alpha8/acceptance-criteria.md`
   (Alpha 8–11), `docs/alpha8/packages-f-l-requirements.md` (F–L) и
   `docs/reports/INFRA-0008-kb-sync.md` (список изменений внешней базы знаний;
   доступная локальная база не содержит карточек Alpha 8). Исторические отчёты и
   документы не переписаны.

## Изменённые файлы

| Путь | Тип | Комментарий |
| --- | --- | --- |
| `package.json` | изменён | `build` = `build:shell` + `build:legacy`; добавлены `build:shell`, `build:legacy` |
| `vite.config.ts`, `vite.shell.config.ts` | изменены | пометки о роли контрольной/основной сборки |
| `poc/desktop/build.ps1` | изменён | `-Html` по умолчанию = `dist-shell/shell.html` |
| `.github/workflows/ci.yml` | изменён | `html-build` → `frontend-build` без публикации HTML |
| `.github/workflows/desktop.yml` | изменён | один job `portable`, артефакт ZIP, без NSIS |
| `README.md`, `README.ru.md`, `AGENTS.md`, `ROADMAP.md` | изменены | статус и процесс desktop-first |
| `BUILD.md`, `ARCHITECTURE.md`, `docs/architecture.md`, `docs/ci.md`, `docs/desktop-foundation.md`, `docs/project-core.md` | изменены | сборка, CI, границы, ссылки на ADR |
| `docs/adr/ADR-Desktop-First.md` | добавлен | ADR с вариантами A/B/C |
| `docs/alpha8/desktop-first-transition.md` | добавлен | инвентарь сценариев, Portable, визуальные замечания VIS-01…VIS-03 |
| `docs/alpha8/acceptance-criteria.md` | добавлен | критерии Alpha 8–11 |
| `docs/alpha8/packages-f-l-requirements.md` | добавлен | требования F–L |
| `docs/reports/INFRA-0008-kb-sync.md` | добавлен | синхронизация базы знаний |
| `docs/reports/INFRA-0008-developer.md` | добавлен | этот отчёт |

## Фактические результаты тестов

Все команды выполнялись в этой ветке на Node.js 26.14.0, Rust 1.100.1,
PowerShell 5.1 (`npm.cmd` из-за локальной политики для `npm.ps1`).

| Команда | Результат |
| --- | --- |
| `git diff --check` | exit 0 (только notice о LF→CRLF в рабочих копиях новых файлов) |
| `npm.cmd test` | `tests 232`, `pass 232`, `fail 0`, `duration_ms 5066.2565` |
| `npm.cmd run build` | exit 0; `dist-shell/shell.html` 17 882 627 байт, `dist/index.html` 17 806 981 байт; два предупреждения Rollup `MODULE_LEVEL_DIRECTIVE` (не фатальны) |
| `cargo test --locked --manifest-path poc/desktop/src-tauri/Cargo.toml` | `test result: ok. 44 passed; 0 failed; 0 ignored`, exit 0 |
| `node tools/alpha8-g-smoke.mjs` | `RESULT 17/17 проверок пройдено`, exit 0 |
| `node tools/panel-shell-smoke.mjs file:///.../dist-shell/shell.html` | `RESULT 25/25 проверок пройдено`, exit 0 |
| `node tools/smoke-browser.mjs file:///.../dist/index.html` | `Итого: 30/30 пройдено`, exit 0 (подтверждение, что контрольный редактор не сломан) |
| `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\poc\desktop\build.ps1 -Html .\dist-shell\shell.html` | `Verified embedded HTML: 17882627 bytes`; `Finished release profile in 1m 30s`; exit 0 |
| `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\poc\desktop\build.ps1 -PrepareOnly` (без параметра) | `Verified embedded HTML: 17882627 bytes`, exit 0 — подтверждено, что `-Html` по умолчанию указывает на оболочку |
| `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\poc\desktop\package-portable.ps1` | `ARCHIVE_VERIFY=OK version=0.8.0-alpha.8 entries=din-studio-desktop-poc.exe,portable.flag,PORTABLE.txt`, exit 0 |

Скриншоты, перезаписанные браузерными смоуками (`docs/screenshots/alpha8-d-device-inspector.png`,
`alpha8-g-final.png`), возвращены/удалены: в diff они не входят. Локальный граф
Graphify обновлён (`graphify extract . --code-only --allow-dedup-shrink`, 2516 узлов);
`graphify-out/` не коммитится.

## Windows Portable

- Путь: `poc/desktop/src-tauri/target/release/bundle/portable/DIN Studio_0.8.0-alpha.8_portable_x64.zip`
- Размер: 5 683 683 байт
- SHA-256: `BAF0DC3769E26440FBF0E4C630B01BB5AEC397D0B9E8A9C116CA6C85C3A5F80F`
  (подтверждён отдельно командой `Get-FileHash`)
- frontend внутри EXE — `dist-shell/shell.html` (оболочка Alpha 8), версия и
  заголовок окна из `tauri.conf.json`: `0.8.0-alpha.8` / «DIN Studio — Alpha 8».
- Данные и профиль WebView2 — в `DINStudioPortable\` рядом с EXE; обязательной
  записи в AppData нет. Старый NSIS-файл в локальном `target/` — остаток прошлых
  сборок, этим сценарием не создавался и не публикуется.

## Обнаруженные проблемы и открытые замечания

- Визуальные недостатки интегрированной оболочки подтверждены владельцем;
  вынесены в будущую UX/UI-задачу: VIS-01 (компоновка в Portable), VIS-02
  (проверка логических размеров и физического DPI 150%), VIS-03 (перенос
  замечаний из `REV-ALPHA8-G.md` и скриншотов). Не блокируют эту передачу,
  но блокируют визуальную приёмку.
- Доступная база знаний не содержит карточек Alpha 8 и не доступна на запись;
  подготовлен отдельный список синхронизации. ID `INFRA-0008` предварительный.
- В `target/release/bundle/nsis/` присутствует старый установщик предыдущих
  сборок; он не является артефактом этой задачи.

## Незавершённые работы

- Project Core: выбор варианта A/B/C и реализация — только после решения владельца.
- Пакеты F и H не начинались (явное ограничение задачи).
- Синхронизация базы знаний и резервирование постоянного ID — DIN-Docs/Codex.
- Визуальная UX/UI-задача по оболочке — отдельный исполнитель.
- Independent review и приёмка — не выполнялись в этой задаче.

## Итоговый статус

Инфраструктура и документация обновлены, тесты и сборка Portable выполнены с
положительным результатом. Готово к ревью. Merge, push и rebase не выполнялись.

## Контроль передачи

- ID: `INFRA-0008` (предварительный); роль: разработчик; модель: Hy4 Flash (Polza);
  дата: 2026-12-16; ветка: `alpha8/desktop-first`; база: `19fec43`.
- Результат: изменения инфраструктуры и документации; все перечисленные проверки
  выполнены и зафиксированы выше; SHA Portable указан.
- Независимое ревью: не проводилось (по ограничению задачи); вердикт владельца
  ожидается. Решение о Project Core — отдельно.
- Состояние: код/инфраструктура — «в работе, на ревью»; документация — «внесена в
  репозиторий, ожидает синхронизации с базой знаний».
- Публикация: push не выполнялся; GitHub SHA и синхронизация базы знаний —
  блокер публикации. Ответственный: Codex/владелец; следующий шаг — ревью
  SHA коммита и синхронизация по `INFRA-0008-kb-sync.md`.
