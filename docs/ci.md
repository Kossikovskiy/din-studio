# CI и шаблоны вклада (OSS-CI-01)

Документ описывает инфраструктуру, добавленную для будущего открытого
репозитория. Он не меняет сборку приложения: все команды ниже — те же, что уже
описаны в `BUILD.md`.

## Workflows

### `.github/workflows/ci.yml` — «CI»

Триггеры: любой `push` и события `pull_request` (`opened`, `synchronize`,
`reopened`). Параллельные запуски на одну ветку отменяются.

| Задача | Что делает | Проверено локально |
| --- | --- | --- |
| `type-check` | `npm ci`, затем `npx tsc --noEmit` | да, `tsc` завершился с кодом 0 |
| `test` | `npm ci`, затем `npm test` | да, `tests 59, pass 59, fail 0` |
| `html-build` | `npm ci`, `npm run build`, проверка автономности, артефакт `dist/index.html` | да, `dist/index.html` 5 720 954 байт |

Проверка автономности (шаг «Verify the build is self-contained») утверждает, что
в собранном HTML нет ссылок `src`/`href` на внешние `http(s)`-ресурсы и что
размер файла не меньше 1 МБ. На текущем дереве внешних ссылок нет.

### `.github/workflows/desktop.yml` — «Desktop (Rust/Tauri PoC)»

Триггеры: `pull_request`, `push` в `main`, ручной `workflow_dispatch`. Обе задачи
идут на `windows-latest`, потому что PoC собирается только под
`x86_64-pc-windows-msvc` и требует WebView2; Linux-раннер потребовал бы
GTK/WebKitGTK-зависимостей, которых нет в целевой платформе.

| Задача | Что делает |
| --- | --- |
| `rust-check` | `npm ci`, `npm run build`, `build.ps1 -PrepareOnly` (копирует и сверяет SHA-256 HTML), затем `cargo test --locked` |
| `windows-exe` | то же плюс `build.ps1 -Html 'dist/index.html'` и выгрузка `din-studio-desktop-poc.exe` как артефакта |

Локально проверено на этом дереве: `cargo test --locked --manifest-path
poc/desktop/src-tauri/Cargo.toml` — 4 теста, 4 прошли; `build.ps1 -PrepareOnly`
завершился с кодом 0. Release-EXE в рамках этой задачи не пересобирался.

## Разрешения и безопасность

- В обоих workflow задано `permissions: contents: read` — этого достаточно для
  чеканки кода, тестов и загрузки артефактов. Ни один шаг не требует
  `write`-доступа, `GITHUB_TOKEN` не используется явно.
- Триггер — `pull_request`, а не `pull_request_target`: workflow из форка
  выполняется без доступа к секретам репозитория, секреты в шагах не
  используются вовсе.
- Нет `auto-merge`, нет публикации релизов, нет изменения настроек репозитория
  или защиты ветки.
- Используются только официальные действия (`actions/checkout`,
  `actions/setup-node`, `actions/upload-artifact`) и `dtolnay/rust-toolchain`;
  сторонний кэш Rust намеренно не добавлялся, чтобы не расширять цепочку
  поставок.
- Зависимости не менялись; `npm ci` и `cargo --locked` фиксируют версии из
  `package-lock.json` и `Cargo.lock`.

## Шаблоны вклада

- `.github/ISSUE_TEMPLATE/bug_report.md` — воспроизводимый дефект: окружение,
  шаги, ожидаемое/фактическое поведение, предупреждение о приватных данных.
- `.github/ISSUE_TEMPLATE/feature_request.md` — проблема, предложение,
  альтернативы, влияние на форматы файлов, критерии приёмки.
- `.github/PULL_REQUEST_TEMPLATE.md` — тип изменения, объём, фактические команды
  проверки, чек-лист по секретам, приватным данным и совместимости проектов.

## Dependabot

`.github/dependabot.yml` — три экосистемы, еженедельно (понедельник, 09:00
Europe/Moscow), группы обновлений, лимиты 10/5/5 открытых PR:

- `npm` в `/` — `package.json` / `package-lock.json`;
- `cargo` в `/poc/desktop/src-tauri` — отдельный манифест PoC;
- `github-actions` в `/`.

Автоматическое слияние не настраивается. Обновления Cargo касаются только
изолированного PoC и не меняют браузерную сборку.

## Что не проверено

Workflows **не запускались на GitHub** на момент коммита: файлы только добавлены
в ветку. Утверждения выше относятся к локальному выполнению тех же команд, а не
к зелёному статусу Actions. Первый фактический запуск произойдёт после отправки
ветки и создания Pull Request, после чего результаты нужно записать отдельно.
