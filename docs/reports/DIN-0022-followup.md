# Дополнение к DIN-0022 — финальные проверки

## Метаданные

| Поле | Значение |
| --- | --- |
| ID задачи | DIN-0022 |
| Дата | 2026-12-12 |
| Роль агента | разработчик (завершение после независимого ревью) |
| Использованная модель | Hy4 Flash (Polza) |
| Ветка | `fix/DIN-0022-workspace-ui` |
| База (базовый коммит) | `5edd4d6` (`fix/DIN-0022-workspace-ui`) |
| Коммит | не создавался (по заданию); push/merge не выполнялись |
| Статус | на ревью |

## Выполненные работы

- Resize панелей начинается от фактически показанной ширины; предел в JS совпадает с CSS `min(...,26vw)`, поэтому сохранённые `leftWidth`/`rightWidth` не расходятся с экраном и не перезаписываются при уменьшении окна. Логический каталог/инспектор по-прежнему определяется разделителем (`left` → каталог, `right` → инспектор) с учётом `swapped` через направление.
- Меню «Ещё»/«Создать»: Escape внутри меню закрывает только меню и возвращает фокус вызвавшей кнопке; при уходе фокуса меню закрывается; общий Escape холста (снятие выделения) сохранён. Роли `menu`/`menuitem` не вводились.
- Стабильные `aria-label` для инструментов с визуально скрытым текстом (режимы, привязка, контакты) и для кнопок «Открыть»/«Сохранить» на 900 px; contacts в smoke активируется клавишей Enter.
- Каталог: заголовок с кнопкой закрытия → поиск → действия, клеммная сборка перенесена в строку действий каталога.
- Новый компактный режим шапки на ≤950 px устранил горизонтальное переполнение на 900×600.

## Изменённые файлы

| Путь | Тип изменения |
| --- | --- |
| `src/main.tsx` | изменён |
| `src/styles.css` | изменён |
| `tools/workspace-layout-smoke.mjs` | добавлен/доработан |
| `docs/reports/DIN-0022-followup.md` | добавлен |
| `poc/desktop/src-tauri/tauri.conf.json` | не трогал (изменение первого агента) |
| `docs/reports/DIN-0022-developer.md`, `docs/reviews/REV-DIN-0022.md` | не трогал (другие агенты) |

## Фактические результаты проверок

| Команда | Результат |
| --- | --- |
| `npm.cmd run build` | exit 0, `✓ built in 7.62s` (последний прогон после всех правок исходников); предупреждение rolldown о `"use client"` в lucide-react не фатально |
| `npm.cmd test` | exit 0; полный прогон до финальных мелочей: `tests 184`, `pass 184`, `fail 0`; финальный повтор — exit 0 |
| `node tools/workspace-layout-smoke.mjs` | exit 0, `DIN-0022 workspace layout OK`; 6 кейсов: 1366×768, 1024×600, 900×600 × default/saved 470/470; перетаскивание обоих разделителей в обычной и переставленной раскладке, живое движение, сохранённые поля, Enter→Tab→Escape с сохранением группы и фокуса, Enter для «Контактов», длинное имя/путь на 900 px |
| `node tools/panes-smoke.mjs` | exit 0, `DIN-0018 OK` |
| `node tools/inspector-smoke.mjs` | exit 0, `DIN-0017 OK` |
| `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\poc\desktop\build.ps1 -Html .\dist\index.html` | exit 0; `Verified embedded HTML: 12485992 bytes`; инкрементальная пересборка `Finished \`release\` profile ... in 2m 39s` |
| `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\poc\desktop\package-portable.ps1 -Output "src-tauri/target/release/bundle/portable/DIN Studio Alpha 6 - DIN-0022 Windows Portable.zip"` | exit 0; `ARCHIVE_VERIFY=OK version=0.6.0-alpha.6 entries=din-studio-desktop-poc.exe,portable.flag,PORTABLE.txt`; размер 4 889 587 байт |
| Запуск из нового пустого каталога с `portable.flag` | 2 запуска (PID 7796, 12196): `ZOOMED=True` → `ShowWindow(SW_RESTORE)` → `AFTER_RESTORE_ZOOMED=False`, приложение живо, закрылось через `CloseMainWindow`; `PORTABLE_DATA=True`; исходные проекты не открывались |

Для дочернего PowerShell потребовался task-specific `PSModulePath` с системной папкой `Microsoft.PowerShell.Utility`: в этой сессии `Get-FileHash` не автозагружался из модуля WindowsApps. Политика `-ExecutionPolicy Bypass` применялась только к этим дочерним процессам.

## Артефакты и SHA-256

| Путь | Размер | SHA-256 |
| --- | --- | --- |
| `dist/index.html` | 12 485 992 | `204c926ce0029426dc7bc23739967f7ef1da094df252fc5350ed55ea540bb293` |
| `poc/desktop/dist/index.html` (embedded) | 12 485 992 | `204c926ce0029426dc7bc23739967f7ef1da094df252fc5350ed55ea540bb293` |
| `poc/desktop/src-tauri/target/release/din-studio-desktop-poc.exe` | 11 673 600 | `786c028f17eda7d4e02535c939a1c4a79efdaee27ed9c9ba25dd959f4207800a` |
| `poc/desktop/src-tauri/target/release/bundle/portable/DIN Studio Alpha 6 - DIN-0022 Windows Portable.zip` | 4 889 587 | `9eeb4d693873ed80738a9c9182cf7f531d19e244d9b1278afd944c79d326d70d` |
| `src/main.tsx` | 126 475 | `f04ce66410338262cbf2d1f02965e962a95692006e22f762f68f524575efcfc3` |
| `src/styles.css` | 36 373 | `515c04fb2ab473e98737fc033ddd483639cdfd5fc227eb2f6a89dab95dcfce30` |
| `tools/workspace-layout-smoke.mjs` | 12 910 | `01163b9a69e67bef982b7fcdaab689088fd829e10260cd80a2447fba6ea9fa29` |

Старый дистрибутив `DIN Studio_0.6.0-alpha.6_portable_x64.zip` (4 889 248 байт, `71a5aeb9bb613aeb05a1120e22856cc6107041fa3805020f55360fcadd8d74cb`) не перезаписан.

## Ограничения

- ZIP — отдельный portable-артефакт Alpha 6 из изолированного Tauri-PoC, не релиз; ADR по десктопу не закрыт. Проверены запуск, состояние окна, restore, повторный старт и создание `DINStudioPortable`; полная приёмка нативных операций с файлами в этой задаче не проводилась.
- Проверка длинного пути выполнена в браузерном smoke путём подстановки текста; в нативном запуске проверено только создание каталога данных рядом с EXE.
- Нативная сборка использует `maximized: true` из `tauri.conf.json` первого агента, поэтому окно стартует развёрнутым; restoration проверен, но изменение конфигурации не входило в задачу.
- Коммит, merge и push не выполнялись по прямому указанию; интеграция — после ревью.
