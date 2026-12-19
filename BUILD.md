# Build

Desktop-first (решение владельца 16.12.2026, `INFRA-0008`). **Windows Portable —
единственный обязательный пользовательский формат и релизный артефакт.** Основной
frontend — интегрированная оболочка Alpha 8 (`dist-shell/shell.html`). Автономный
редактор `dist/index.html` остаётся исторической контрольной реализацией: он
собирается для проверки отсутствия регрессий, но не публикуется как продукт и не
требуется для приёмки. Архитектурные границы —
[ADR-Desktop-First.md](docs/adr/ADR-Desktop-First.md), перечень сценариев —
[docs/alpha8/desktop-first-transition.md](docs/alpha8/desktop-first-transition.md).

Примеры команд ниже записаны для Windows PowerShell. Используйте `npm.cmd`:
`npm.ps1` заблокирован локальной политикой выполнения.

## Prerequisites

- **Node.js 24 или 26**; согласовано окружение **Node.js 26.14.0**. Отсутствие
  Node 24 в окружении не является ограничением. Tests use the built-in Node test
  runner and TypeScript type stripping.
- npm (входит в Node). Глобальных установок нет, зависимости project-local.
- Для Portable: Rust stable MSVC (`x86_64-pc-windows-msvc`), MSVC build tools с
  Windows SDK, WebView2 Runtime (системный или локальная папка
  `WebView2Runtime` рядом с EXE). Tauri CLI нужен только для необязательного
  NSIS-сценария.
- Приватные локальные пакеты (опционально): Visio figure library
  (`DIN_STUDIO_LIBRARY`), raw property exports (`DIN_STUDIO_VISIO_RAW`), terminal
  CAD visuals (`DIN_STUDIO_TERMINAL_VISUALS`). В Git не входят. WASM-поддержка
  исключительно ради автономной HTML-версии больше не требуется; существующий
  WASM/IFC-код не удалён.

## Основные команды

```powershell
npm.cmd ci
npm.cmd test
npm.cmd run build:shell        # основной frontend: dist-shell/shell.html
npm.cmd run build              # shell + историческая контрольная сборка dist/index.html
```

`npm run build:shell` — `tsc` (strict, noEmit, ES2022) и Vite по конфигу
`vite.shell.config.ts` → `dist-shell/shell.html`. `npm run build` дополнительно
выполняет `npm run build:legacy`: Vite по `vite.config.ts` → `dist/index.html`
плюс `tools/embed-visio.mjs` и `tools/embed-terminal-visuals.mjs`. Оба конфига
используют `vite-plugin-singlefile`; так получаются frontend-артефакты, которые
Tauri загружает как локальный файл. Известное предупреждение Rollup о
`"use client"` в `lucide-react` не прерывает сборку.

`npm run dev` — быстрый Vite-сервер редактора на 127.0.0.1; `npm run dev:shell`
— оболочка Alpha 8 на 127.0.0.1:5174. `npm run preview` — предпросмотр
контрольной сборки. Браузерный запуск — инструмент разработки интерфейса, не
ограничение архитектуры приложения.

## Сборка Windows Portable (основной релизный процесс)

```powershell
npm.cmd ci
npm.cmd test
npm.cmd run build:shell
cargo test --locked --manifest-path poc/desktop/src-tauri/Cargo.toml
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\poc\desktop\build.ps1 -Html .\dist-shell\shell.html
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\poc\desktop\package-portable.ps1
```

1. `build.ps1` копирует выбранный frontend в `poc/desktop/dist/index.html`,
   сверяет SHA-256 копии и (без `-PrepareOnly`) собирает EXE командой
   `cargo build --release --locked` из `poc/desktop/src-tauri`. По умолчанию
   параметр `-Html` уже указывает на `dist-shell/shell.html`.
2. `package-portable.ps1` читает версию из `tauri.conf.json` (единый источник),
   собирает ZIP из EXE, `portable.flag` и `PORTABLE.txt`, проверяет состав
   (`ARCHIVE_VERIFY=OK`), размер EXE и печатает путь и SHA-256 архива.
   Опционально `-WebView2Runtime <папка>` добавляет фиксированный WebView2.
3. Итог: `poc/desktop/src-tauri/target/release/bundle/portable/DIN Studio_<version>_portable_x64.zip`.
   Данные, настройки и профиль WebView2 пишутся в `DINStudioPortable\` рядом с
   EXE; AppData не используется. Portable проверен на запуск распакованным в
   каталог с кириллицей и пробелом. Старый профиль `<exe>.WebView2` не удаляется;
   процедура восстановления — [docs/portable-mode.md](docs/portable-mode.md).

В CI этот путь реализован одним job `portable` в
[`.github/workflows/desktop.yml`](.github/workflows/desktop.yml): тесты, shell,
Rust-тесты, EXE, ZIP и upload-artifact `din-studio-windows-portable`. Отдельные
прежние job `rust-check`/`windows-exe` объединены, дублирование устранено.
[`.github/workflows/ci.yml`](.github/workflows/ci.yml) проверяет типы, тесты и
сборку обоих frontend без публикации standalone HTML.

## Автоматические браузерные проверки (инструмент разработки)

```powershell
npm.cmd run build:shell
node tools/alpha8-g-smoke.mjs                 # по умолчанию file://dist-shell/shell.html
node tools/panel-shell-smoke.mjs              # dev-сервер 127.0.0.1:5174/shell.html
npm.cmd run test:smoke                        # исторический редактор, нужен preview на :4173
```

Нужны `playwright-core` (dev dependency) и Chrome/Edge по одному из путей скрипта
или через `CHROME_PATH`; браузер запускается headless, без сети и учётной записи.
`alpha8-g-smoke.mjs` проверяет оболочку Alpha 8 на принятом срезе (G-01…G-03),
`panel-shell-smoke.mjs` — подключение действующего редактора в оболочку. Эти
проверки подтверждают отсутствие регрессий интерфейса, но не заменяют проверку
Portable и не являются критерием архитектуры.

## NSIS — необязательный локальный сценарий

NSIS исключён из обязательных релизных артефактов и не собирается в
`desktop.yml`. Возможность сборки установщика сохранена: конфигурация `nsis` в
`poc/desktop/src-tauri/tauri.conf.json` осталась, при необходимости локально:

```powershell
cd poc\desktop
npx.cmd --yes @tauri-apps/cli@^2 build --bundles nsis
```

Полученный установщик не является обязательным артефактом приёмки и не
публикуется основным сценарием.

## Environment variables (все опциональны)

| Variable | Purpose | Default |
| --- | --- | --- |
| `DIN_STUDIO_LIBRARY` | Visio figure library JSON for the control embed step | `<repo-parent>/DIN Studio — библиотека Visio.json` |
| `DIN_STUDIO_VISIO_RAW` | Raw local Visio property export directory | `<repo-parent>/Visio-import/raw` |
| `DIN_STUDIO_TERMINAL_VISUALS` | Local terminal CAD visual pack (never distributed) | none |

## Историческая справка (не обязательные требования)

Ранее `npm run build` давал один автономный `dist/index.html` (observed on
`origin/main` @ `fa96d74`: 5 754.52 kB, gzip 1 189.52 kB, `built in 3.98s`), а
альфа-5 сценарий INFRA-0004 дополнительно собирал NSIS (302 669 660 bytes) и
Portable ZIP (4 854 668 bytes, SHA-256
`1CC13E21870977E88CDA15A3C516FED77B3B53BF15267F6C6589736C045C568F`). На принятом
срезе `19fec43` контрольная сборка `dist/index.html` — 17 805 958 байт,
оболочка `dist-shell/shell.html` — 17 882 627 байт. Эти числа — факты о прошлых
деревьях, не обещания о текущем; актуальные результаты этой задачи —
[docs/reports/INFRA-0008-developer.md](docs/reports/INFRA-0008-developer.md).

## Not part of the build

- No updater, signing or telemetry step.
- Никакой обязательной публикации автономного HTML и NSIS-установщика.
- Project Core и пакеты F/H реализованы в ветке Alpha 8
  `alpha8/adapter-contract-b` (`crates/din-core`, `crates/din-storage`,
  `poc/desktop/src-tauri`); в `main` не влиты.
- Электроточки, 3D-ядро, пространственная трассировка, схемы и выходная
  документация не реализованы.
- Геометрия и спецификации не являются проверкой электрической безопасности.
