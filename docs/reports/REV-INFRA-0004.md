# REV-INFRA-0004 — устранение замечаний ревью INFRA-0004

- **Задача**: INFRA-0004 (устранение `REV-INFRA-0004`, вердикт PASS WITH FIXES)
- **Модель**: DeepSeek V4.1 Flash (polza / `deepseek/deepseek-v4.1-flash-1017`)
- **Ветка**: `fix/portable-distribution`
- **Исходный коммит**: `99341db`
- **Коммит исправлений**: `0d67cf7`
- **Дата**: 2026-12-10

## Выполненные исправления

| ID | Исправление |
|---|---|
| R1 | Режим определяется один раз до `tauri::Builder` (`resolve_startup` / `prepare_portable_startup`). Результат хранится в Tauri-managed `Mutex<DataRoot>`; все IPC-команды читают его и не переопределяют режим. Старый pin `{"mode":"portable"}` без флага/хранилища даёт Standard с `reason:"pin-ignored"`. Недоступный portable-корень — явная ошибка с диалогом и выходом до создания webview. Удалена функция `write_mode_state`, вызвавшая warning. |
| R2 | Старый профиль `<exe>.WebView2` обнаруживается read-only, попадает в `data_info.legacy_webview2_dir` и `warning`, пишется в `startup.log`. Он не удаляется и не копируется. В `docs/portable-mode.md` добавлена процедура ручного восстановления с резервной копией. |
| R3 | Задокументирована политика переходов Standard → Portable и Portable → Standard: только явные действия пользователя, `portable_migrate` — добровольное копирование с SHA-256, конфликты не перезаписываются, автоматического переноса/удаления нет. |
| R4 | Фактически проверен Standard-режим со старым portable-pin в **изолированном** каталоге. Изоляция достигнута на этапе сборки через `TAURI_CONFIG` → `appDirectoriesOverride`; реальный `%APPDATA%` не изменялся. |
| R5 | Убрана повторная проверка доступности с fsync в `data_info`: используется кэшированный `writable`. Проба записи переведена на `tempfile::NamedTempFile` (случайные имена) — гонки с PID-именами устранены. `record()` теперь возвращает ошибки, которые доходят до IPC-команды. |
| R6–R9 | Удалена неиспользуемая функция; уточнены описания каталогов и обработки ошибок; числа тестов в документации приведены к 94 (Node) и 44 (Rust). |
| R10 | `package-portable.ps1` берёт версию из `version` в `tauri.conf.json` и проверяет готовый ZIP: состав, содержимое `portable.flag`, размер EXE, опциональный `WebView2Runtime`. |
| R11 | Добавлен раздел о повышении прав NSIS (UAC, Program Files, HKLM) и о переходе с per-user на perMachine: старая копия не удаляется, identifier и данные в AppData сохраняются, автоматического переноса нет. |

## Фактические результаты проверок

| Проверка | Результат |
|---|---|
| `npm.cmd test` | 94/94, fail 0 |
| `npm.cmd run build` | exit 0, `dist/index.html` 12 343 280 байт |
| `cargo check --locked --manifest-path poc/desktop/src-tauri/Cargo.toml` | exit 0, **без предупреждений** |
| `cargo test --locked --manifest-path poc/desktop/src-tauri/Cargo.toml` | 44 passed, 0 failed |
| `npx.cmd --yes @tauri-apps/cli@^2 build` (в `poc/desktop`) | EXE 11 621 888 байт; NSIS 302 669 660 байт (≈288.65 MiB) |
| `powershell.exe -File poc/desktop/package-portable.ps1` | `ARCHIVE_VERIFY=OK version=0.5.0-alpha.5`, ZIP 4 854 668 байт, SHA-256 `1CC13E21870977E88CDA15A3C516FED77B3B53BF15267F6C6589736C045C568F` |
| `git diff --check` | замечаний нет |

Целевые регрессионные тесты (Rust): `old_portable_pin_does_not_enable_portable`,
`unwritable_portable_root_is_an_explicit_error`,
`legacy_webview2_profile_is_detected_and_not_deleted`,
`ensure_dir_writable_does_not_clobber_a_stale_probe`, обновлённый
`decide_mode_table`. Все прошли.

### R4 — изолированный Standard

Отладочный EXE собран с `TAURI_CONFIG={"app":{"appDirectoriesOverride":{...}}}`,
указывающим на `%LOCALAPPDATA%\Temp\opencode\REV-INFRA-0004\standard`.
В изолированном каталоге заранее лежал `mode-state.json` = `{"mode":"portable"}`
и `recent-projects.json`. Через CDP (порт 9224, env
`WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS`) получено:

```
DATA_INFO={"mode":"standard","root":"...\\REV-INFRA-0004\\standard",
 "reason":"pin-ignored","degraded":false,"writable":true,
 "webview2_dir":"","cache_dir":"","logs_dir":"","temp_dir":"",
 "legacy_webview2_dir":null,"warning":null}
SETTINGS={"portableCheck":"cdp-verify"}
BACKUP=cdp-check_20261210_184858.json
```

`SETTINGS` и бэкап записаны в изолированный каталог; `PIN_UNCHANGED=True`,
`NO_PORTABLE_FOLDER=True`, `REAL_APPDATA_CHANGED=` (пусто). WebView2-профиль
создан там же (`EBWebView/Default/IndexedDB/...`). Реальный пользовательский
профиль не изменялся.

### R1/R2/R5 — Portable из обновлённого ZIP

- ZIP распакован в `%LOCALAPPDATA%\Temp\opencode\REV-INFRA-0004\DIN Studio — проверка Portable`
  (кириллица и пробел). Рядом создан `<exe>.WebView2\Local State` с маркером,
  имитирующим старый профиль.
- CDP: `mode:"portable"`, `reason:"flag"`, `degraded:false`, `writable:true`;
  `legacy_webview2_dir` и `warning` заполнены; все четыре служебных каталога
  внутри `DINStudioPortable`.
- `OLD_PROFILE_UNCHANGED=True`, `SETTINGS_EXISTS=True`, `BACKUP_COUNT=1`,
  `WEBVIEW_PROFILE_EXISTS=True`, `REAL_APPDATA_CHANGED=` (пусто).
- При занятом имени `DINStudioPortable` показан диалог «DIN Studio»
  (`ALIVE=True`, `TITLE=DIN Studio`), новых файлов, кроме EXE/флага/заглушки,
  не создано.
- После перемещения папки в `Moved Portable` и замены EXE CDP снова вернул
  portable-режим с новым корнем; `settings.json` и исходный бэкап сохранили
  хеши (`MISSING=`; список изменений содержит только ожидаемые служебные файлы
  WebView2 и `startup.log`). AppData не изменён.

Все тестовые процессы (`din-studio-desktop-poc`, `msedgewebview2`, `node` с
путями `REV-INFRA-0004`) после проверок завершены. NSIS в систему не
устанавливался. Данные пользователя не удалялись и не перемещались.

## Готовые сборки

- `poc/desktop/src-tauri/target/release/din-studio-desktop-poc.exe`
- `poc/desktop/src-tauri/target/release/bundle/portable/DIN Studio_0.5.0-alpha.5_portable_x64.zip`
- `poc/desktop/src-tauri/target/release/bundle/nsis/DIN Studio_0.5.0-alpha.5_x64-setup.exe`

## Оставшиеся ограничения

- NSIS-установщик собран, но не запускался: UAC-повышение и переход
  per-user → perMachine не проверены инсталляцией (отдельного разрешения нет).
- Восстановление старого WebView2-профиля проверено только на имитации с
  маркерным файлом; реальный пользовательский профиль не трогался.
- Portable-ZIP не включает WebView2 Runtime; запуск без системного Runtime не
  проверялся. Путь с `WebView2Runtime` покрыт юнит-тестом.
- Визуальный UI не обозревался; проверки выполнялись через CDP/IPC и файловые
  эффекты. Symlink-тест условный, `fsync` каталога в Windows недоступен.
- ADR по Tauri, реальный UX и поддержка macOS/Linux остаются открытыми.
- Merge и push не выполнялись.
