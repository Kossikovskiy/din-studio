# Интеграция Alpha 5 (ветка `integration/alpha-5`)

Дата: 2026-12-08. Интеграция выполнена в отдельной ветке `integration/alpha-5` из
исходной точки `origin/main` (`fa96d74`, Alpha 4 / Щитовая v0.4.17). `main` не
изменялся; force push не использовался.

## 1. Изученные ветки и коммиты

| Ветка | Коммиты | Результат |
| --- | --- | --- |
| `gigachat/oss-documentation` | `0e32ad2`, `66130d0` | влита (merge) |
| `gigachat/oss-infrastructure` | `f589585` | влита (merge) |
| `deepseek/dinproj-format` | `c504bb8`, `f6a1632` | влита (merge, конфликт в `docs/desktop-foundation.md` разрешён вручную) |
| `deepseek/ifc-viewer` | `59080b8`, `d429134` | влита (merge) |
| `gigachat/dev` | `0bd9355`, `61ea1c5` | влита (merge, portable-режим) |
| `perf/large-boards` | `abf2a17` | влита **частично**: только `docs/perf-large-boards.md`, `tools/perf-*.mjs`, запись `.gitignore`. Устаревший `portable.rs` из этой ветки (на базе `0bd9355`) **не** влит — используется более новый из `gigachat/dev`. |
| `deepseek/pixi-renderer` | `c867631`, `7074ac6` | **не влита** (исследование). Основной рендер — SVG. |

## 2. Интегрированные изменения

- **DINPROJ-контейнер** (`poc/dinproj-format`, тесты `tests/dinproj.test.mjs`):
  независимый ридер/райтер ZIP с лимитами, защитой path traversal, CRC.
- **Единый формат проекта** (`src/dinproj-integration.ts`): `.dinproj` = ZIP с
  `project.json` (панельный проект) + `electrical/electrical.json` +
  `architecture/model.ifc`; `parseProject` внедряется извне, модуль Node-тестируем.
- **IFC-просмотрщик как рабочее пространство** (`src/ifc/`, `src/IfcWorkspace.tsx`):
  web-ifc (WASM) + Three.js, импорт IFC, электроточки, ортогональные и межэтажные
  трассы, спецификация. Переключатель рабочих пространств «Щитовая / IFC 3D».
  Стили ограничены контейнером `#ifc-app`, чтобы не задевать редактор.
- **Portable-режим** (`poc/desktop/src-tauri/src/portable.rs`, биндинги
  `src/nativeFiles.ts`): данные рядом с EXE, флаг `portable.flag`, миграция.
- **Бинарные команды DINPROJ** в Rust-хост: `project_open_dinproj` /
  `project_save_dinproj` (base64 по IPC, атомарная запись, лимит 200 МБ).
- **Документация и OSS-инфраструктура**: полный набор документации, CI, шаблоны.

## 3. Разрешённые конфликты

- `docs/desktop-foundation.md` (ветки `oss-documentation` × `dinproj-format`):
  объединены правки формулировок (SVG-рендер, «эталонный щит пилота») и два
  раздела DINPROJ от DeepSeek. Разрешение — вручную, без потери содержимого.

## 4. Результаты проверок

- `npm test`: **94/94** (59 модельных + 31 контейнера DINPROJ + 4 единого формата).
- `npm run build`: exit 0, `dist/index.html` **12,34 МБ** (gzip 2,65 МБ), WASM
  web-ifc инлайнен как data: URL, внешних ссылок нет.
- `cargo test --locked` (poc/desktop): **40/40** (portable + файловые операции + DINPROJ).
- Браузерный smoke-тест (`tools/smoke-browser.mjs`, headless Chrome): **8/8**
  (старт, редактор, IFC-пространство, модель 27 элементов IFC4, электроточка,
  трассы, переключение, нет ошибок консоли).
- Проверка десктопного приложения в WebView2 (`tools/verify-desktop.mjs`, CDP):
  **6/6** (загрузка `http://tauri.localhost/`, IPC Tauri, IFC-пространство,
  модель 27 элементов, нет ошибок консоли). Проверка выполнялась на отладочной
  сборке с `additionalBrowserArgs=--remote-debugging-port=9223`; в production-EXE
  отладка отключена.

## 5. Известные ограничения

- **Формат `.dinproj` не утверждён** как стандарт: это минимальный безопасный
  совместимый вариант. Обычные `.json`-проекты Alpha 4 открываются как раньше
  (обратная совместимость сохранена).
- Бинарный IFC-файл и архив передаются по IPC как **base64** (накладные расходы
  ~33%); для типовых моделей (<64 МБ) приемлемо, для максимального лимита 200 МБ
  возможны пиковые затраты памяти. Замена на нативный бинарный ответ Tauri —
  кандидат на доработку.
- IFC-модуль — **PoC**: геометрия и спецификация не являются проверкой
  электробезопасности; межэтажная трассировка упрощена (стояк без гильзы).
- PixiJS-рендерер не интегрирован (исследование); основной рендер — SVG.
- При переключении в IFC-пространство модель перезагружается из сессии
  (восстановление точек/трасс выполняется, но занимает ~1 с).
- Проверка установки через NSIS-инсталлятор и запуск после установки в чистую
  папку выполнены не были (проверен сам EXE и сборка инсталлятора).
- GitHub Actions CI из ветки `oss-infrastructure` на GitHub не запускались;
  локально эквивалентные команды выполнены.

## 6. Сборка и установщик

```powershell
npm ci && npm test && npm run build
cp dist/index.html poc/desktop/dist/index.html
cd poc/desktop
npx @tauri-apps/cli@^2 build
```

Итоговый установщик (NSIS):
`poc/desktop/src-tauri/target/release/bundle/nsis/DIN Studio_0.5.0-alpha.5_x64-setup.exe`
(≈3,92 МБ). Release-EXE: `poc/desktop/src-tauri/target/release/din-studio-desktop-poc.exe`.

## 7. Безопасность (без регрессий)

- CSP сохранён и уточнён минимально: `script-src 'self' 'wasm-unsafe-eval'`,
  `connect-src ... data:` — только для инлайн-WASM web-ifc; `frame-src 'none'`,
  `object-src 'none'`, `base-uri 'none'` не изменены.
- XSS-регрессии IFC (текст только через `textContent`), лимиты импорта, освобождение
  WASM/GPU (`dispose`, `CloseModel`), валидация повреждённых IFC/DINPROJ, защита
  ZIP-slip — перенесены из проверенных веток без изменений логики.
- Неудачный импорт не ломает предыдущее состояние (предыдущая модель освобождается
  только после успешной загрузки новой).
