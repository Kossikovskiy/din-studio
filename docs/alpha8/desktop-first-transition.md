# Alpha 8 · desktop-first: переход и сценарии сборки

2026-12-16 · решение владельца · задача `INFRA-0008` (предварительный ID) ·
ветка `alpha8/desktop-first` от `19fec436a7ac8cb40fd432c333b2427cdef0ca4b`.

Документ фиксирует состояние инфраструктуры после решения «DIN Studio —
настольное инженерное приложение». Архитектурные границы и варианты Project Core —
в [ADR-Desktop-First.md](../adr/ADR-Desktop-First.md). Исторические документы и
отчёты Alpha 5–8 не переписаны.

## Принципы

1. Windows Portable — единственный обязательный пользовательский формат и
   единственный обязательный релизный артефакт.
2. Интегрированная оболочка Alpha 8 (`dist-shell/shell.html`) — основной
   интерфейс и основной frontend-артефакт для Tauri.
3. Автономный редактор (`dist/index.html`) сохраняется как историческая
   контрольная реализация на период интеграции. Он не публикуется отдельно и не
   является продуктом.
4. React/TypeScript/Vite, dev-сервер и браузерные проверки сохраняются как
   инструменты разработки. Браузер не накладывает ограничений на архитектуру.
5. WASM-поддержка исключительно ради автономной HTML-версии больше не
   требуется; существующий код и PoC не удаляются.
6. Открытие существующих DINPROJ и JSON, стабильные ID и миграции не меняются.
7. Portable хранит данные и профиль WebView2 рядом с EXE (`DINStudioPortable\`),
   без обязательного использования AppData.

## Перечень сценариев сборки

| Сценарий | Статус | Команда / артефакт | Комментарий |
| --- | --- | --- | --- |
| `npm run build:shell` | **оставлен, основной** | `tsc` + Vite (`vite.shell.config.ts`) → `dist-shell/shell.html` | frontend для Portable |
| `npm run build:legacy` | изменён (раньше — `npm run build`) | `tsc` + Vite (`vite.config.ts`) + embed-скрипты → `dist/index.html` | историческая контрольная реализация |
| `npm run build` | изменён | `build:shell` + `build:legacy` | полная локальная проверка обоих frontend |
| `npm run dev`, `npm run dev:shell` | оставлены | Vite 127.0.0.1 / 5174 | быстрый запуск интерфейса |
| `npm run preview`, `npm test`, `npm run test:smoke`, smoke-скрипты | оставлены | см. `BUILD.md` | автоматические и браузерные проверки |
| `poc/desktop/build.ps1 -Html …` | изменён | по умолчанию берёт `dist-shell/shell.html`; `-PrepareOnly` — только подготовка | копирует frontend в `poc/desktop/dist/index.html`, проверяет SHA-256, собирает EXE через `cargo build` |
| `poc/desktop/package-portable.ps1` | **оставлен, основной релизный** | ZIP `bundle/portable/DIN Studio_<version>_portable_x64.zip` | ARCHIVE_VERIFY, portable.flag, PORTABLE.txt |
| `cargo test --locked --manifest-path …` | оставлен | Rust-тесты | уже используется в CI |
| CI `ci.yml`: `type-check`, `test`, `frontend-build` | `frontend-build` изменён | сборка обоих frontend без публикации HTML | вместо прежнего `html-build` с upload standalone-html |
| CI `desktop.yml`: job `portable` | изменён | shell + Rust + EXE + ZIP → artifact `din-studio-windows-portable` | прежние `rust-check` + `windows-exe` объединены, дублирование устранено |
| Публикация отдельного standalone HTML | **исключена** | не выполняется | более не продукт и не критерий приёмки |
| NSIS в обязательных релизных артефактах | **исключён** | не собирается в `desktop.yml` | конфигурация и LOCAL-команда `npx @tauri-apps/cli@^2 build --bundles nsis` сохранены |
| packages F и H | **не начаты** | — | требуют отдельного решения владельца |

## Актуальный процесс сборки Portable

1. `npm.cmd ci`
2. `npm.cmd test` — основные тесты TypeScript/модели.
3. `npm.cmd run build:shell` — основной frontend (оболочка Alpha 8). Для полной
   проверки вместе с контрольной сборкой: `npm.cmd run build`.
4. `cargo test --locked --manifest-path poc/desktop/src-tauri/Cargo.toml`
5. `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\poc\desktop\build.ps1 -Html .\dist-shell\shell.html`
6. `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\poc\desktop\package-portable.ps1`

Скрипт package-portable печатает `ARCHIVE_VERIFY=OK`, путь к ZIP и SHA-256.
На Windows используется `npm.cmd`: `npm.ps1` заблокирован локальной политикой
выполнения. Node.js 26.14.0 согласован; отсутствие Node 24 в окружении не является
ограничением (Node 24 также поддерживается проектом).

## Открытые визуальные замечания по оболочке (для будущей UX/UI-задачи)

Зафиксированы владельцем как существующие до этого обновления; инфраструктурной
задачей не устраняются:

- VIS-01 — недостатки компоновки интегрированной оболочки Alpha 8 при запуске
  Windows Portable (точные проявления и размеры окна уточняются в UX/UI-задаче).
- VIS-02 — визуальная выверка панелей/доков на логических размерах 1366×768,
  1920×1080 и 4K@150% не завершена; физический монитор с DPI 150% не проверялся.
- VIS-03 — перенос замечаний из `docs/reviews/REV-ALPHA8-G.md` и скриншотов
  `docs/screenshots/alpha8-*.png` в отдельный UX-отчёт; не переписывать ревью.

Эти пункты не блокируют передачу инфраструктуры, но блокируют объявление
визуальной приёмки оболочки.
