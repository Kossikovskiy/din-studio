# ALPHA8-UX-CLOSE · Закрытие визуального этапа «Точно»

| Поле | Значение |
| --- | --- |
| ID задачи | `ALPHA8-UX-CLOSE` |
| Дата | 2026-12-19 |
| Роль агента | din-developer |
| Модель | DeepSeek V4.1 Flash 1214 Free (`opencode`, `deepseek-v4.1-flash-free`) |
| Ветка | `alpha8-ux-close/visual-close` |
| База (ветка@SHA) | `alpha8/ux-redesign` @ `ce241766ce3e69c5056902311879a0e8c3ddf682` |
| Интеграционная цель | `alpha8/adapter-contract-b` @ `15739c55ef4f5687651c73d7d7a1fa9ddb2941ed` (предок HEAD) |
| Окружение | Windows, Node.js `v26.14.0`, npm `11.21.3`, cargo/rustc `1.100.1`, Chrome/Edge (`playwright-core`), WebView2 `Edg/159.0.4402.55` |
| Статус | **READY FOR INTEGRATION** |

Закрытие визуального этапа Alpha 8 по `DESIGN.md` («Точно», Powder Precision) на базе
`ALPHA8-UX-I` и `ALPHA8-UX-I-POLISH` (`ce241766`). Визуальные замечания VIS-01…VIS-03
из [desktop-first-transition.md](../alpha8/desktop-first-transition.md) проверены:
подтверждённых дефектов компоновки не выявлено, исходный код не изменялся.
Исходные документы и независимое ревью не переписывались; новое независимое ревью
по решению владельца не запускалось.

## VIS-01 — компоновка при запуске Windows Portable

Проверен реальный запуск распакованного `DIN Studio_0.8.0-alpha.8_portable_x64.zip`
в WebView2 (`Edg/159.0.4402.55`) на новом профиле. Окно развёрнуто: внутренняя
область `1536×794` CSS px при DPR `1.25` (монитор 1920×1080 при масштабе 125%).
Фактические границы: верхняя панель `42 px`, навигация `158 px`, левый док `264 px`,
рабочая область `810 px`, правый док `304 px`, панель инструментов `40 px`, строка
состояния `25 px`; `scrollWidth = clientWidth = 1536`, горизонтального переполнения
и ошибок страницы/консоли нет. Доки не перекрывают центр, подписи и действия видимы.

Снимок старта (вне Git, ignored): `target/visual-close/portable-final/portable-startup.png`.
Открытие контрольного варианта SCANDI и адаптивные размеры — в разделе проверок ниже.

## VIS-02 — панели и доки на логических размерах и 4K@150%

Проверены HTML-оболочка (`dist-shell/shell.html`) и Windows Portable (через CDP
`Emulation.setDeviceMetricsOverride`). Во всех режимах высоты `42/40/25 px`,
горизонтального переполнения нет, ошибок страницы нет; в широких окнах ширины
доков `264/304 px` и центр не перекрыт, в узких включается `narrow=true`.

| Режим | DPR | Навигация | Левый док | Центр | Правый док | Переполнение |
| --- | --- | --- | --- | --- | --- | --- |
| 1366×768 | 1 | 158 | 264 | 640 | 304 | нет |
| 1920×1080 | 1 | 176 | 264 | 1176 | 304 | нет |
| 2560×1440 (4K@150%) | 1.5 | 176 | 264 | 1816 | 304 | нет |
| 1366×768 @150% | 1.5 | 158 | 264 | 640 | 304 | нет |
| 1920×1080 @150% | 1.5 | 176 | 264 | 1176 | 304 | нет |
| 900×600 / 1024×600 | 1 | narrow | выдвижные | 742 / 866 | выдвижные | нет |

Физический монитор 4K с DPI 150% в окружении недоступен: `2560×1440` при
`deviceScaleFactor = 1.5` проверен эмуляцией в Chrome и WebView2; на реальном
4K-мониторе с масштабом 150% визуальная приёмка не выполнялась.

## VIS-03 — перенос замечаний REV-ALPHA8-G и снимков Alpha 8 в UX-отчёт

Исходное ревью [REV-ALPHA8-G.md](../reviews/REV-ALPHA8-G.md) и файлы
`docs/screenshots/alpha8-*.png` не изменялись. Замечания перенесены в настоящий
отчёт; исправления подтверждены [ALPHA8-G-corrections.md](ALPHA8-G-corrections.md)
и текущими регрессиями.

| ID | Уровень | Замечание (кратко) | Статус / подтверждение |
| --- | --- | --- | --- |
| G-01 | High | Автосохранение пустого проекта при старте оболочки затирало локальную копию | Исправлено в `ALPHA8-G-corrections`; `alpha8-g-smoke` 17/17 |
| G-02 | Medium | Выбор объекта с унаследованным ID (`QF 1` и др.) падал на `localId()` | Исправлено (`existingLocalId`); тесты и `alpha8-g-smoke` |
| G-03 | Medium | Модальные диалоги не блокировали глобальные `Delete`/`Ctrl+Z` | Исправлено (`routeKey(..., modalOpen)` и проверка модалки в редакторе) |
| G-04 | Medium | Windows Portable назывался Alpha 6 при фронтенде Alpha 8 | Исправлено: `0.8.0-alpha.8`, `DIN Studio — Alpha 8`, `ARCHIVE_VERIFY=OK` |
| G-05 | Low | Устаревший `tools/shell-smoke.mjs` падал на демо-документах | Переведён на реальный редактор; текущий прогон 44/44 |
| G-06 | Low | Неиспользуемый проп `generation` в `PanelEditorProps` | Удалён; поколение берётся из `getSession()` |
| G-07 | Low | Trailing whitespace / пустая строка в конце файлов | Исправлено в продуктовых файлах; исторические отчёты ревью не менялись |
| R-01…R-05 | риски | Производительность, `pendingSelection`, гонка сохранения, команды адаптера, журнал команд | R-02/R-03 исправлены; R-01/R-04/R-05 зафиксированы как ограничения/решения, не дефекты визуального слоя |

Скриншоты первой волны Alpha 8 перенесены перечнем (файлы остаются в
`docs/screenshots/`, содержимое не изменялось):

| Файл | Сценарий |
| --- | --- |
| `docs/screenshots/alpha8-d-catalog.png` | Каталог оборудования |
| `docs/screenshots/alpha8-d-device-inspector.png` | Инспектор аппарата |
| `docs/screenshots/alpha8-d-fullscreen.png` | Полноэкранный режим |
| `docs/screenshots/alpha8-d-overview.png` | Обзор проекта |
| `docs/screenshots/alpha8-d-wire-tool.png` | Инструмент прокладки провода |
| `docs/screenshots/alpha8-e-cross-selection.png` | Сквозной выбор из панели и поиска |
| `docs/screenshots/alpha8-e-palette.png` | Палитра команд `Ctrl+K` |
| `docs/screenshots/alpha8-e-search.png` | Поиск по проекту и каталогу |

## Проверки

| Команда / сценарий | Фактический результат |
| --- | --- |
| `npm.cmd test` | `tests 381`, `pass 381`, `fail 0` (базовая линия ветки; код не менялся) |
| `npm.cmd run build` | exit 0; собраны `dist/index.html` и `dist-shell/shell.html`; хеши совпали с исходными (детерминированно) |
| `cargo test --locked --manifest-path poc/desktop/src-tauri/Cargo.toml` | `69 passed; 0 failed; 0 ignored` |
| `node tools/shell-smoke.mjs` (HTML оболочки) | `RESULT 44/44` |
| `node tools/panel-shell-smoke.mjs` (HTML оболочки) | `RESULT 31/31`, exit 0 |
| `node tools/package-e-smoke.mjs` (HTML оболочки) | `RESULT 24/24`, exit 0; изменённые тестом снимки `alpha8-e-*.png` восстановлены |
| `npm.cmd run test:smoke` (`APP_URL=dist/index.html`) | exit 0; отчёт: 15 шагов, `problems=0` |
| `node tools/alpha8-ux-i-evidence.mjs` (`POLISH_VISUAL=1`) | PASS на 1366×768, 1920×1080, 2560×1440: 44 устройства, 18 проводов, поиск, Delete/Undo/Redo, сохранение/повторное открытие DINPROJ v3, CSV |
| DPI-проверка HTML (5 режимов) | PASS: 1366×768@1, 1920×1080@1, 2560×1440@1.5, 1366×768@1.5, 1920×1080@1.5; без переполнения |
| Запуск нового Portable (`portable-startup-check.mjs`) | PASS startup: WebView2 `Edg/159.0.4402.55`, `1536×794`, DPR 1.25, ошибок нет |
| SCANDI в HTML (копия `SCANDI-S9.dinproj`) | PASS: открытие 186 устройств / 0 проводов, правка `S9F22425 → S9F22425-CLOSE`, сохранение manifest v3 / revision 3, повторное открытие 186 устройств, без ошибок; 1920×1080, 2560×1440@1.5, 1366×768@1.5, 1920×1080@1.5 без переполнения |
| SCANDI в Portable (`SCANDI-S9-wires-draft.dinproj`, 186 устройств / 68 проводов) | PASS: нативный диалог, открытие 186/68, правка `S9F22425 → S9F22425-CLOSE`, сохранение manifest v3, повторное открытие 186/68; 1366×768, 1920×1080, 2560×1440@1.5, 1366×768@1.5, 900×600, 1024×600 — без переполнения и ошибок |
| SCANDI-оригинал в Portable (`SCANDI-S9.dinproj`) | **Отказ (предсуществующее расхождение):** `PROJECT_SCHEMA_INVALID: Некорректный снимок модели проекта.` — 11 моделей имеют пустой `code`; Rust `verify.rs` требует непустые `name/code/category`, TS `validateProjectEquipment` проверяет только типы. HTML открывает и сохраняет копию успешно; `SCANDI-S9-wires-draft` (без пустых `code`) открывается и сохраняется в Portable; `SCANDI-S9-graphics` без пустых `code`, но отдельно в Portable не запускался |
| Сохранность исходных файлов владельца | SHA-256 не изменились: `SCANDI-S9.dinproj` `76A4AB7D092B97AC48D8976B1BD9D4841F0AA47F0C328241B5D358CCD1BCB57F`; `SCANDI-S9-wires-draft.dinproj` `014FC96FEEC8CAE4E589377A8FD6DFCCDA9646D0FD10E8F9AD02C7CFD3407AAC`; `SCANDI-S9-graphics.dinproj` `29A737DB232CD0E844DE85C7426E4082944B699782077F4E8DCB45035AEC1D4F` |
| `git diff --check` | exit 0, замечаний нет |

## Артефакты

| Артефакт | Абсолютный путь | Байты | SHA-256 |
| --- | --- | --- | --- |
| HTML оболочки | `C:\Users\Михаил\.codex\worktrees\alpha8-ux-redesign\dist-shell\shell.html` | 17 969 142 | `84A678854A117616A1BC16F4A001D1AE16399AF143EAE95DC5D14199BCB10990` |
| Контрольный HTML редактора | `C:\Users\Михаил\.codex\worktrees\alpha8-ux-redesign\dist\index.html` | 17 871 957 | `BF5B460E8A484AB6FB91F412D61CBC0E944B2AC63C3574027548921FB9DF73ED` |
| Windows Portable ZIP | `C:\Users\Михаил\.codex\worktrees\alpha8-ux-redesign\poc\desktop\src-tauri\target\release\bundle\portable\DIN Studio_0.8.0-alpha.8_portable_x64.zip` | 6 107 859 | `7775809FB78D6C13A4C82D9153FDE400AD9D75A9923E56EA0CCBABE7C6C2C76F` |
| Portable EXE | `C:\Users\Михаил\.codex\worktrees\alpha8-ux-redesign\poc\desktop\src-tauri\target\release\din-studio-desktop-poc.exe` | 13 604 864 | `59E6675BC2D605AA5DD524A69D266E4339CEA2746F9828FE4E5DAB8066C8926F` |
| Встроенный frontend Portable | `C:\Users\Михаил\.codex\worktrees\alpha8-ux-redesign\poc\desktop\dist\index.html` | 17 969 142 | `84A678854A117616A1BC16F4A001D1AE16399AF143EAE95DC5D14199BCB10990` (совпадает с `shell.html`) |

`package-portable.ps1` вывел `ARCHIVE_VERIFY=OK version=0.8.0-alpha.8
entries=din-studio-desktop-poc.exe,portable.flag,PORTABLE.txt`; имя ZIP —
`DIN Studio_0.8.0-alpha.8_portable_x64.zip`.

## Подготовка интеграции

- База интеграции `alpha8/adapter-contract-b` (`15739c55ef4f5687651c73d7d7a1fa9ddb2941ed`)
  является предком HEAD: `git merge-base --is-ancestor alpha8/adapter-contract-b HEAD`
  — exit 0. Возможен fast-forward без конфликтов; merge, rebase и push не выполнялись.
- Ветка `alpha8-ux-close/visual-close` содержит коммит с этим отчётом, обновлёнными
  `ROADMAP.md` и `docs/known-issues.md`; push/Fetch изменений в `origin` не выполнялся.
- Модель не переключалась; новые зависимости, миграции и архитектурные решения не
  добавлялись; 3D-ядро и Project Core не подключались.

## Ограничения и открытые вопросы

- Физический монитор 4K@150% не проверялся; DPI 150% проверен эмуляцией
  (`deviceScaleFactor = 1.5`) в Chrome и WebView2.
- Расхождение TS↔Rust в проверке снимка модели (`code=""`): HTML принимает,
  Portable отклоняет. Зафиксировано в [known-issues.md](../known-issues.md#8-расхождение-tsrust-при-пустом-code-модели-dinproj-v3);
  исправление вне визуального объёма и требует отдельного решения владельца.
- Штатный `tools/alpha8-ux-i-portable.mjs` рассчитан на синтетический сценарий и на
  SCANDI-варианте остановился на отсутствующем `[data-board-size]`; для проверки
  Portable на контрольном проекте использован отдельный CDP-сценарий без добавления
  файлов в Git.
- Независимое ревью в этой задаче не проводилось по решению владельца; отчёт
  фиксирует готовность к интеграции, а не релиз.
