# INFRA-0004 — завершение Portable-сборки DIN Studio

- **Задача**: INFRA-0004
- **Модель**: Hy4 flash Free
- **Ветка**: `fix/portable-distribution`
- **Базовый коммит**: `3bb2654`
- **Коммит реализации**: `795414e`
- **Дата**: 2026-12-10

## Что было в работе

В дереве сохранены незакоммиченные изменения предыдущего агента (278 добавлений,
70 удалений) в четырёх файлах: `src/nativeFiles.ts`,
`poc/desktop/src-tauri/tauri.conf.json`, `poc/desktop/src-tauri/src/main.rs`,
`poc/desktop/src-tauri/src/portable.rs`. Реализация не начиналась заново: она
проанализирована и доведена до рабочей сборки.

Смысл изменений: portable-режим стал основным;resolve-and-pin больше не пишет
`mode-state.json` в AppData, флаг рядом с EXE имеет приоритет над старым Pin'ом
`standard`, недоступный portable-корень приводит к диалогу и выходу, а не к
тихому переходу в AppData; добавлены каталоги `cache/logs/temp/webview2`,
переменные окружения WebView2 и настройки NSIS (`perMachine`,
`offlineInstaller`, `lzma`, `startMenuFolder`).

Мной добавлено: `poc/desktop/package-portable.ps1` (сборка portable-ZIP с
`portable.flag` и опциональным `WebView2Runtime`), актуальное описание режима в
`docs/portable-mode.md`, раздел воспроизводимой сборки в `BUILD.md`.

## Фактически выполненные проверки

| Проверка | Команда / способ | Результат |
|---|---|---|
| Node-тесты | `npm.cmd test` | 94/94, fail 0 |
| HTML-сборка | `npm.cmd run build` | exit 0, `dist/index.html` 12 343 280 байт |
| Подготовка frontend для Tauri | `powershell.exe -File poc/desktop/build.ps1 -Html .\dist\index.html -PrepareOnly` | SHA-256 копии совпал |
| Rust-тесты | `cargo test --locked --manifest-path poc/desktop/src-tauri/Cargo.toml` | 42 passed, 0 failed |
| Сборка Tauri | `npx.cmd --yes @tauri-apps/cli@^2 build` (в `poc/desktop`) | release-EXE 11 608 064 байт; NSIS 302 655 533 байт |
| Схема конфига | `config.schema.json` CLI 2.13.0 | `installMode: perMachine` — допустимое значение; `offlineInstaller` — допустимое |
| Сборка portable-ZIP | `powershell.exe -File poc/desktop/package-portable.ps1` | 4 842 464 байт, SHA-256 `9DBE754CF1E21BD11115B35E311571B10E8DC1DF21C3014E85AFE73E852DCB41` |
| Запуск из ZIP с кириллицей и пробелом | распаковка в `...\Распакованный portable пакет` + CDP | `mode:"portable"`, `reason:"flag"`, `degraded:false`, все пути в `DINStudioPortable` |
| Место пользовательских данных | CDP: IPC `data_info`, `settings_set/get`, `backup_create` | `settings.json` и `backups/*.json` созданы в portable-корне; ответ `data_info` содержит `webview2_dir`, `cache_dir`, `logs_dir`, `temp_dir` внутри корня |
| Профиль WebView2 | запрос командной строки `msedgewebview2.exe` через WMI | `--user-data-dir=...\DINStudioPortable\webview2\EBWebView` |
| Зависимость WebView2 | реестр EdgeUpdate + реальный запуск | Runtime 158.0.4370.61 установлен, приложение запускается; `WEBVIEW2_USER_DATA_FOLDER` применён до создания webview |
| Запрет тихого fallback | имя `DINStudioPortable` занято файлом | показан диалог «DIN Studio», webview не создан, хеши файлов AppData не изменились |
| Перемещение папки | `Move-Item` в `...\Перенесённая папка DIN Studio` + CDP | новый portable-корень, `settings.json` и исходный бэкап сохранили хеш |
| Обновление | копирование того же EXE поверх существующей папки + CDP | настройки, бэкапы и каталоги сохранены, AppData не тронут |
| Пути с кириллицей и пробелами | запуск в `DIN Studio — тест кириллица`, `Перенесённая папка DIN Studio`, `Распакованный portable пакет` | во всех трёх случаях portable-режим и WebView2 UDF в корректном пути |
| Точность отчёта | `git diff --check` | замечаний нет |

Для CDP-проверок использовался временный скрипт вне репозитория
(`WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9224`): он не
меняет production-конфигурацию. Временные тестовые каталоги находятся вне Git в
`%LOCALAPPDATA%\Temp\opencode`.

## Готовые сборки

- `poc/desktop/src-tauri/target/release/din-studio-desktop-poc.exe`
- `poc/desktop/src-tauri/target/release/bundle/portable/DIN Studio_0.5.0-alpha.5_portable_x64.zip`
- `poc/desktop/src-tauri/target/release/bundle/nsis/DIN Studio_0.5.0-alpha.5_x64-setup.exe`

Все три артефакта находятся в gitignored-каталоге `target/`.

## Оставшиеся ограничения

- NSIS-установщик собран, но **не запускался**: установка по умолчанию в
  `Program Files` проверена только конфигом и успешной сборкой.
- Portable-ZIP не содержит WebView2 Runtime. Автономный запуск без системного
  WebView2 не проверялся; поддержка `WebView2Runtime` реализована и покрыта
  юнит-тестом, но реальные файлы Runtime в пакет не добавлены (лицензирование и
  происхождение бинарников не подтверждены).
- Визуальный UI не обозревался (проверки через IPC/CDP и файловые эффекты).
- Символические ссылки в этой среде создать нельзя; junction проверен фактически.
- `fsync` каталога в Windows через `std` недоступен; защита от потери
  переименования при отключении питания не гарантирована.
- Проверки свободного места заранее нет — только диагностика отказа записи.
- Реальный UX и ADR по Tauri остаются открытыми пунктами
  `docs/desktop-foundation.md`; macOS/Linux не рассматривались.
- Слияние и push не выполнялись.
