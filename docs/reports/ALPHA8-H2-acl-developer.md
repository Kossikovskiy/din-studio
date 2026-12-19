# Отчёт разработчика — ALPHA8-H2 (исправление ACL)

**Alpha 8 · пакет H2 — исправление блокирующего дефекта Tauri ACL для команд Project Core.**

## Метаданные

| Поле | Значение |
| --- | --- |
| ID задачи | `ALPHA8-H2` (продолжение; дефект найден при ручной проверке Portable) |
| Дата | 2026-12-16 |
| Роль агента | разработчик (`din-developer`) |
| Использованная модель | DeepSeek V4.1 Flash (Polza), `deepseek/deepseek-v4.1-flash-1017` |
| Ветка | `alpha8/project-core-h` |
| Проверяемый SHA дефекта | `5d4eb214077a8a2805ec62d1ac1d8a429a40e573` |
| SHA коммита исправления | итоговый локальный коммит этой ветки (`git log -1`) |
| Статус | готово к ревью; push, merge, rebase не выполнялись; ACK не отключался |

## Дефект

В Windows Portable вызов «Сохранить копию в DINPROJ v2» завершался ошибкой
`Command core_create_v2 not allowed by ACL`.

Причина — регистрация новых команд H2 только в `invoke_handler`
(`src-tauri/src/main.rs`). Tauri 2 отклоняет вызов до выполнения команды, если
команда не объявлена в `AppManifest` (`build.rs`) и не разрешена capability
основного окна. `dinproj_v2_inspect` и `core_open`/`core_save`/`core_close`/
`core_state` имели ту же скрытую проблему: она не проявлялась, пока не был
вызван соответствующий сценарий.

## Исправление

1. `poc/desktop/src-tauri/build.rs` — в `AppManifest::commands` добавлены
   `dinproj_v2_inspect`, `core_open`, `core_save`, `core_create_v2`,
   `core_close`, `core_state`.
2. `poc/desktop/src-tauri/capabilities/main.json` — в permissions основного
   окна добавлены `allow-dinproj-v2-inspect`, `allow-core-open`,
   `allow-core-save`, `allow-core-create-v2`, `allow-core-close`,
   `allow-core-state`. Список `windows` остался `["main"]`.
3. ACL не отключался, `app.security.capabilities` не расширялся, глобальная
   политика (`tauri.conf.json`, CSP) не менялась, новых permissions вне
   собственных команд не выдавалось.
4. `poc/desktop/src-tauri/src/main.rs` — регрессионный тест
   `every_invoked_command_is_declared_and_allowed_by_acl`: разбирает список
   `generate_handler![…]`, список `.commands(&[…])` из `build.rs` и
   `permissions` из `capabilities/main.json` и проверяет:
   - capability выдаётся ровно окну `main`;
   - каждая зарегистрированная команда объявлена в `build.rs`;
   - каждая зарегистрированная команда разрешена в capabilities;
   - в `build.rs` и capabilities нет незарегистрированных команд.
   Тест читает реальные файлы (`CARGO_MANIFEST_DIR`), поэтому расхождение
   списков снова не сможет пройти незамеченным.

## Изменённые файлы

| Путь | Тип | Комментарий |
| --- | --- | --- |
| `poc/desktop/src-tauri/build.rs` | изменён | 6 новых команд в `AppManifest` |
| `poc/desktop/src-tauri/capabilities/main.json` | изменён | 6 новых `allow-*` для окна `main` |
| `poc/desktop/src-tauri/src/main.rs` | изменён | регрессионный тест согласованности |
| `docs/reports/ALPHA8-H2-acl-developer.md` | добавлен | настоящий отчёт |

Код команд, формат v2, TS-транспорт и UI не менялись — дефект был только в
регистрации/разрешениях.

## Фактические результаты проверок

| Проверка | Результат |
| --- | --- |
| `cargo test --offline` в `poc/desktop/src-tauri` | `59 passed; 0 failed`, EXIT=0 (включая новый тест ACL) |
| `cargo test --workspace --offline` | `32 passed; 0 failed`, EXIT=0 |
| `poc/desktop/build.ps1` (release) | EXIT=0, `Verified embedded HTML: 17886658 bytes`, `Finished release profile in 2m 21s` |
| `poc/desktop/package-portable.ps1` | `ARCHIVE_VERIFY=OK`, 5 947 953 байт, SHA-256 `C7B48FDAA657FE51B4891C23FD45940712F033F773C296BA3240691BB071CCC1` |
| Фактический invoke через WebView (CDP, release EXE) | `core_state`, `core_open`, `core_save`, `core_create_v2`, `core_close`, `dinproj_v2_inspect` — 6 из 6 `ALLOWED`, ACL-отказов 0 |
| Сценарий v2 через WebView на распакованном Portable ZIP | открыть v2 (`projectRevision: 1`) → `core_save` in-place (`projectRevision: 2`, `documentRevision: 2`, `backup: fixture.dinproj.bak-…`, `dirty: false`) → `core_close` → открыть снова (`projectRevision: 2`) — все шаги `OK` |
| `node tools/dinproj-v2-verify.mjs <сохранённый файл>` | `ok: true`, `projectRevision: 2` |
| Заголовок проекта в сохранённом контейнере | `Правка через WebView` — правка доехала до файла и пережила повторное открытие |

Как выполнялась WebView-проверка: EXE запускался с
`WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port`, Playwright
подключался по CDP к окну приложения и вызывал `window.__TAURI__.core.invoke`
с теми же аргументами, что присылает редактор. Открытие файла шло через
`project_open_dinproj` с `recent: 0` (без диалога ОС); сохранение — in-place
через `core_save` с `saveAs: false`. Временный Portable-каталог, копия фикстуры
и профиль WebView2 создавались вне репозитория и после проверки удалены; рабочая
фикстура `docs/fixtures/dinproj-v2/editor-sample.dinproj` не изменялась.

Среда: `rustc/cargo 1.100.1`, Node.js `v26.14.0`, Windows, PowerShell 7.7.1.
`npm test`/`npm run build` в этом шаге не повторялись: TypeScript и frontend не
изменялись, предыдущие результаты (258 passed; build EXIT=0) относятся к тому же
коду.

## Portable

`poc/desktop/src-tauri/target/release/bundle/portable/DIN Studio_0.8.0-alpha.8_portable_x64.zip`
— SHA-256 `C7B48FDAA657FE51B4891C23FD45940712F033F773C296BA3240691BB071CCC1`,
5 947 953 байт, содержимое: `din-studio-desktop-poc.exe`, `portable.flag`,
`PORTABLE.txt`.

## Известные ограничения

- Автоматизированы только вызовы IPC-команд; нативные диалоги ОС (открытие
  файла, «Сохранить как» у `core_create_v2`) в headless-проверке не нажимались.
  Для `core_create_v2` подтверждено, что ACL пропускает вызов: ошибка пришла из
  бизнес-логики (некорректные данные), а не из политики доступа.
- Кнопки и пункты меню UI не кликались; проверялся транспорт, которым они
  пользуются. Полный кликовый прогон остаётся за владельцем.
- В контейнере редактировался только документ Щитовой; прочие ограничения
  пакета H2 (см. `docs/reports/ALPHA8-H2-developer.md`) не изменились.
- Пакет I не начинался; повторное комплексное ревью H2 не проводилось.

## Контроль передачи

- ID: `ALPHA8-H2`; роль: разработчик; модель: DeepSeek V4.1 Flash (Polza);
  ветка: `alpha8/project-core-h`.
- Исправлено: новые команды зарегистрированы в `AppManifest`, разрешены
  capability окна `main`, добавлен тест согласованности трёх списков.
- Portable пересобран, сценарий v2 пройден через WebView на распакованном ZIP.
- Push, merge, rebase, удаление worktree и изменения других проектов не
  выполнялись.
