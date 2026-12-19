# ALPHA8-FINAL-ACCEPTANCE — финальная приёмка Alpha 8

**Статус:** READY FOR FINAL ACCEPTANCE (решение владельца о приёмке и слиянии
ожидается).

Отчёт фиксирует интеграцию ALPHA8-L, успешный CI, сверку обязательных
пакетов Alpha 8, финальную сборку Windows Portable и перечень известных
ограничений. Независимое ревью в этой задаче не проводилось.

## Метаданные

| Поле | Значение |
| --- | --- |
| ID задачи | `ALPHA8-FINAL-ACCEPTANCE` — обозначение поручения; постоянной карточки/ID в реестре базы знаний нет, новый ID не резервировался |
| Дата | 2026-12-19 |
| Роль агента | din-developer (исполнитель финальной приёмки) |
| Модель | DeepSeek V4.1 Flash 1214 Free (`opencode`, `deepseek-v4.1-flash-free`) |
| Ветка | `alpha8/adapter-contract-b` |
| Проверенный SHA кода и артефактов | `391bafde76d14ce246b1f3b6a0d359abf41759b4` |
| Интегрированная задача | `ALPHA8-L` (`alpha8/completion-l`: реализация `b5821217732c9ee987fb8533a57db003cf23ff65`, документация `391bafde`) |
| `origin/alpha8/adapter-contract-b` | `391bafde76d14ce246b1f3b6a0d359abf41759b4` (совпадает с локальным HEAD на момент проверки) |
| `origin/main` / `main` | `f7093d50c6ea086d10a0b20b1d760b37224d22f1` — не изменялись |
| PR №3 | open, draft, head `alpha8/adapter-contract-b` → base `integration/alpha-7-final`; не сливался и не изменялся |
| Статус Git | коммит документации поверх `391bafde`; push этого docs-коммита не выполнялся, выполнен только ранее согласованный push интеграции L |

## 1. Интеграция и CI

Выполнено:

- `git checkout alpha8/adapter-contract-b; git merge --ff-only alpha8/completion-l; git push origin alpha8/adapter-contract-b`
  — fast-forward, `origin/alpha8/adapter-contract-b` = `391bafde76d14ce246b1f3b6a0d359abf41759b4`.
- `git rev-parse HEAD origin/alpha8/adapter-contract-b origin/main` — оба значения
  ветки равны `391bafde...`, `origin/main` = `f7093d50...`.
- `main` и PR №3 не изменялись. CI для нового push сработал через событие
  `pull_request` (`synchronize`) существующего draft PR №3.

Результаты GitHub Actions для `391bafde76d14ce246b1f3b6a0d359abf41759b4`:

| Workflow | Run | Событие | Итог | Подтверждение |
| --- | --- | --- | --- | --- |
| `CI` | [50499595108](https://github.com/Kossikovskiy/din-studio/actions/runs/50499595108) | `pull_request` | **completed / success** | `TypeScript check`, `Tests (node --test)` (Node 24), `Frontend builds (shell + control)` — success |
| `Windows Portable (primary release)` | [50499595016](https://github.com/Kossikovskiy/din-studio/actions/runs/50499595016) | `pull_request` | **completed / success** | шаги 1–25 success, включая `npm test`, `npm run build:shell`, `Cargo test`, `Stage shell and build EXE`, `Package Portable`, `upload-artifact` |

Артефакт CI: `din-studio-windows-portable`, размер 6 106 618 байт,
`expired=false`, artifact id `17315030971`, URL
`https://api.github.com/repos/Kossikovskiy/din-studio/actions/artifacts/17315030971/zip`
(метаданные получены через GitHub API; сам артефакт локально не скачивался и
его SHA-256 не проверялся).

## 2. Матрица обязательных пакетов Alpha 8

Статусы — по отчётам в Git, коду и тестам на ветке. Фактические результаты
пакетов B–K получены в предыдущих отчётах на том же коде; код с тех пор не
менялся, L добавил приёмочные тесты и `resizeByDrag`, документация `391bafde`
код не меняет.

| Пакет | Содержание | Код и свидетельства | Статус |
| --- | --- | --- | --- |
| B | Контракт адаптера Щитовой | `src/adapter/contract.ts`, `guards.ts`; `tests/adapter-contract.test.mjs`; `docs/alpha8/adapter-contract-handoff.md`; база C/D `1685929` | PASS (реализовано в ветке) |
| C | Оболочка приложения, доки, дизайн-система | `src/shell/`; `docs/reports/ALPHA8-C-developer.md`; `tools/shell-smoke.mjs` — 45/45 в ALPHA8-L | PASS |
| D | Адаптер действующей Щитовой, интеграция в оболочку | `src/adapter/panel-adapter.ts`, `src/shell/integration.ts`; `tests/panel-adapter.test.mjs`; `ALPHA8-D-developer.md`; `panel-shell-smoke` 31/31 | PASS |
| E | Единый реестр команд, Ctrl+K, сквозной поиск, выбор | `src/shell/commands/*`; `tests/package-e.test.mjs`; `tools/package-e-smoke.mjs` 24/24; `ALPHA8-E-developer.md` | PASS |
| F | ADR DINPROJ, матрица совместимости, миграции, фикстуры | `docs/specs/DINPROJ-v2.md`, `docs/fixtures/dinproj-v2`, `tools/dinproj-v2-verify.mjs`; `ALPHA8-F-developer.md`; актуальный контейнер — v3 (J2-B), v2 отклоняется явно по решению J2-B | PASS (этап; заменён v3) |
| G | Контроль (визуальный прототип и исправления) | `ALPHA8-G-corrections.md`, `REV-ALPHA8-G`, `tools/alpha8-g-smoke.mjs` 17/17, `tests/alpha8-g.test.mjs` | PASS (принят на принятом SHA) |
| H | Rust Project Core и хранилище DINPROJ | `crates/din-core`, `crates/din-storage`, `poc/desktop/src-tauri/src/*`; `ALPHA8-H*`; `cargo test --workspace --locked` 64/64, Portable 71/71; v2-путь развития заменён v3 в J2-B/K | PASS |
| I | Многодокументная структура проекта | `src/project/document.ts`, `src/shell/project-tree.ts`; `tests/project-structure.test.mjs`; `REV-ALPHA8-I`, `ALPHA8-I-FIX`; `alpha8-i-smoke --recovery` 20/20 | PASS |
| J | Единая библиотека оборудования + DINPROJ v3 | `src/library/*`, `src/project/*`; `ALPHA8-J*`, `ALPHA8-J1/J2-A/J2-B/J2-C` и FIX; `tests/unified-library*.test.mjs`, `project-v3.test.mjs`; паритет 44/44 | PASS |
| K | Надёжность Project Core | `20d6d9a`, `docs/reports/ALPHA8-K-developer.md`; автосохранение/восстановление в DINPROJ v3, повторная проверка записи, пустой `code`; `alpha8-i-smoke --recovery` 20/20, `alpha8-k-scandi` PASS | PASS (см. ограничение об электроточках) |
| L | Приёмка Alpha 8 (R10, R12) | `b582121`, `391bafde`; `tests/alpha8-l-acceptance.test.mjs`; `tools/shell-smoke.mjs` 45/45; `docs/reports/ALPHA8-L-developer.md` | PASS; независимое ревью отменено владельцем |
| UX | Визуальный этап «Точно» (Powder Precision) | `ALPHA8-UX-CLOSE` @ `ce241766`, `ALPHA8-UX-I`, `ALPHA8-UX-I-POLISH`, `ALPHA8-UX-H/FIX`; `docs/reports/ALPHA8-UX-CLOSE.md` | PASS (визуальный этап закрыт; 4K@150% — эмуляция DPI) |

Контроль 1 (реальный щит, дерево, каталог, провод, undo/redo, вкладки, Ctrl+K,
сохранение, повторное открытие) подтверждён отчётами `ALPHA8-K-developer.md`
(SCANDI-S9 на Portable, исходный файл не изменён), `ALPHA8-J2-C.md`/`-FIX`
(обмен HTML ↔ Portable), `ALPHA8-L-developer.md` (Portable, `alpha8-i-smoke
--recovery` 20/20) и финальным локальным прогоном `alpha8-i-smoke --recovery`
на сборке из `391bafde` (20 PASS, 0 FAIL).

## 3. Фактически выполненные проверки (19.12.2026)

Окружение: Windows, Node.js `v26.14.0`, npm `11.21.3`, Rust toolchain из
предыдущих прогонов (Rust `1.100.1` по отчёту ALPHA8-L). Логи — в
`C:\Users\Михаил\Documents\ChatGPT\Щитовая\din-studio-artifacts\ALPHA8-FINAL`.

| Команда / проверка | Фактический результат |
| --- | --- |
| GitHub API: статусы `workflow_runs` для `391bafde` | `CI` run `50499595108` completed/success; `Windows Portable (primary release)` run `50499595016` completed/success |
| GitHub API: `actions/runs/50499595016/artifacts` | `din-studio-windows-portable`, 6 106 618 байт, `expired=false` |
| `npm.cmd test` | **391/391 pass**, fail 0, duration 38 924 мс; лог `npm-test.log` |
| `npx.cmd --no-install tsc --noEmit` | exit 0; лог `tsc.log` |
| `npm.cmd run build:shell` | exit 0, `built in 4.45s`; предупреждение Rollup о `"use client"` в `lucide-react`; лог `build-shell.log` |
| `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\poc\desktop\build.ps1 -Html .\dist-shell\shell.html` | exit 0, `Finished 'release' profile ... in 2m 20s`, 3 предупреждения о неиспользуемых функциях в `core_session.rs`; лог `build-portable.log` |
| `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\poc\desktop\package-portable.ps1` | exit 0, `ARCHIVE_VERIFY=OK version=0.8.0-alpha.8 entries=din-studio-desktop-poc.exe,portable.flag,PORTABLE.txt`; ZIP 6 132 212 байт; лог `package-portable.log` |
| `node tests/smoke/alpha8-i-smoke.mjs <ALPHA8-FINAL\portable-exe> docs/fixtures/dinproj-v3/ts-built.dinproj --recovery` | **20 PASS, 0 FAIL** на финальном EXE; лог `alpha8-i-smoke-recovery.log` |
| `git diff --check` / `git status --short --branch` | см. раздел 6; проверено после правок документации |

Проверки из отчёта `ALPHA8-L-developer.md` на том же коде (`b582121`, код не
менялся до `391bafde`): `cargo test --workspace --locked` 64/64; `cargo test
--locked --manifest-path poc/desktop/src-tauri/Cargo.toml` 71/71; паритет
`tests/project-v3.test.mjs` + `tests/dinproj-parity.test.mjs` 44/44; смоуки
`shell-smoke` 45/45, `panel-shell-smoke` 31/31, `package-e-smoke` 24/24,
`alpha8-g-smoke` 17/17, `panel-interaction-smoke` PASS, `alpha8-ux-i-evidence`
PASS, `alpha8-k-scandi` PASS. Они не перезапускались в этой сессии.

## 4. Артефакты финальной сборки

Все артефакты находятся вне Git:

`C:\Users\Михаил\Documents\ChatGPT\Щитовая\din-studio-artifacts\ALPHA8-FINAL\`

| Артефакт | Размер, байт | SHA-256 |
| --- | --- | --- |
| `DIN Studio_0.8.0-alpha.8_portable_x64.zip` | 6 132 212 | `3A1EBCB36D0EAFC86C17F48AEDC29EB6C6EB5D8B8B62FBBB038A1B6F481A5C92` |
| `din-studio-desktop-poc.exe` | 13 720 576 | `079BFBBA26C586329842DF638A9DEBD2F70D305FA8F9DB0FF5F7248485499428` |
| `DIN Studio_0.8.0-alpha.8_shell.html` (копия `dist-shell/shell.html`) | 17 975 489 | `0087E741219EBAE1F04E4A6CE8A6CEC6D920DD53266A1B0C45FC8F6F2D7D44BA` |
| `build-portable.log`, `build-shell.log`, `package-portable.log`, `npm-test.log`, `tsc.log`, `alpha8-i-smoke-recovery.log` | — | логи проверок |

Исходные файлы сборки в рабочей копии:

- `C:\Users\Михаил\Documents\ChatGPT\Щитовая\din-studio-alpha8-k\dist-shell\shell.html`
  — SHA-256 `0087E741219EBAE1F04E4A6CE8A6CEC6D920DD53266A1B0C45FC8F6F2D7D44BA`,
  17 975 489 байт;
- `C:\Users\Михаил\Documents\ChatGPT\Щитовая\din-studio-alpha8-k\poc\desktop\dist\index.html`
  — совпадает побайтово (тот же SHA-256);
- `C:\Users\Михаил\Documents\ChatGPT\Щитовая\din-studio-alpha8-k\poc\desktop\src-tauri\target\release\din-studio-desktop-poc.exe`
  — SHA-256 `079BFBBA26C586329842DF638A9DEBD2F70D305FA8F9DB0FF5F7248485499428`;
- `C:\Users\Михаил\Documents\ChatGPT\Щитовая\din-studio-alpha8-k\poc\desktop\src-tauri\target\release\bundle\portable\DIN Studio_0.8.0-alpha.8_portable_x64.zip`
  — SHA-256 `3A1EBCB36D0EAFC86C17F48AEDC29EB6C6EB5D8B8B62FBBB038A1B6F481A5C92`;
- результаты smoke: `...\ALPHA8-FINAL\portable-exe\alpha8-i-smoke-gsT6IW\`.

Артефакты предыдущего этапа в
`C:\Users\Михаил\Documents\ChatGPT\Щитовая\din-studio-artifacts\ALPHA8-L`
сохранены без перезаписи. CI-артефакт `din-studio-windows-portable` собран
отдельным запуском GitHub Actions из того же SHA и не совпадает побайтово с
локальной пересборкой (размер 6 106 618 против 6 132 212 байт; различия
сборки/времени упаковки).

## 5. Известные ограничения и открытые пункты

1. **Электроточки не реализованы.** В `docs/alpha8/packages-f-l-requirements.md`
   пакет K описан как «минимальный модуль точек», но фактически `ALPHA8-K`
   закрыл надёжность Project Core (автосохранение, восстановление, проверка
   записи, пустой `code`). В `src/shell/demo.ts` модуль `points` помечен
   `available: false` («Планируемый модуль точек (после Project Core)»); тип
   `ProjectDocumentKind` и возможность `documents.points-v1` объявлены, но
   UI/модели электроточек нет. По `docs/alpha8/acceptance-criteria.md`
   электроточки отнесены к Alpha 9.
2. **Независимое ревью.** Ревью `ALPHA8-L` отменено решением владельца;
   независимый `REV-*` для L и финальной приёмки не создавался и не
   проводился. Приёмка выполняется владельцем по этому отчёту.
3. **Визуальная приёмка.** Визуальный этап «Точно» закрыт отчётом
   `ALPHA8-UX-CLOSE`; проверены 1366×768, 1920×1080 и 4K@150% (DPI 150% —
   эмуляция `deviceScaleFactor = 1.5` в Chrome и WebView2). Физический
   монитор 4K@150% не проверялся. Визуальная приёмка оболочки остаётся
   отдельной UX/UI-задачей; открытые замечания VIS-01…VIS-03 из
   `docs/alpha8/desktop-first-transition.md` относятся к ней и не блокируют
   функциональную приёмку.
4. **NSIS.** Установщик NSIS не собирался и не проверялся в этой приёмке;
   обязательный пользовательский сценарий — распаковка Portable ZIP.
5. **Форматы.** JSON Щитовой v1–v4 читается `parseProject`; контейнеры
   DINPROJ v1/v2 отклоняются с явной ошибкой версии: решением владельца J2-B
   обратная совместимость с прежними контрактами не требуется (ADR-0002).
6. **Числовой паритет.** Полный числовой паритет `contentRevision` не
   гарантируется для `1.0`, `-0.0` и значений больше 2^53 (зафиксировано в
   `ALPHA8-J2-C.md`). В контейнере допускается не более одного IFC-вложения.
7. **Восстановление.** Аварийное восстановление возвращает последний
   зафиксированный снимок; проверялось принудительное завершение процесса.
   Отказ питания и носителя не моделировались; изменения до завершения
   транзакции могут отсутствовать.
8. **Блокировка и внешний редактор.** Блокировка координирует процессы
   DIN Studio; проверка отпечатка и атомарная замена не дают
   compare-and-swap с произвольным внешним редактором. На профиль хранится
   одна рабочая копия; автоматический поиск временных файлов использует имена,
   привязанные к проекту.
9. **Окружение.** Локальные проверки выполнены на Node.js `26.14.0` (Rust
   `1.100.1` по отчёту ALPHA8-L); Node 24 проверен в CI (`setup-node` 24) на
   `391bafde`. Отдельный локальный прогон на Node 24 не выполнялся.
10. **Не реализовано (план).** Импорт архитектуры/IFC как подложки, 3D-ядро,
    пространственная трассировка, схемы/расключение, выходная документация,
    закупки и инженерные расчёты. Геометрия и спецификация не являются
    проверкой электрической безопасности; никаких нормативных расчётов не
    выполнялось.
11. **Ветка и публикация.** `alpha8/adapter-contract-b` не слита в `main`;
    PR №3 остаётся draft. Push документации этой задачи не выполнялся;
    решение о слиянии, переводе PR и публикации — за владельцем.

## 6. Состояние Git и изменённые документы

Проверяемый коммит кода: `391bafde76d14ce246b1f3b6a0d359abf41759b4`.
Документы финальной приёмки добавляются отдельным коммитом поверх него:
`README.md`, `README.ru.md`, `ROADMAP.md`, `CHANGELOG.md`, `ARCHITECTURE.md`,
`BUILD.md`, `docs/README.md`, `docs/reports/ALPHA8-FINAL-ACCEPTANCE.md`.

- `git diff --check` — без ошибок (проверено перед коммитом).
- `git status --short --branch` — перед коммитом только перечисленные файлы;
  после коммита рабочее дерево чистое.
- `main` и PR №3 не изменялись; `origin/main` = `f7093d50...`.

База знаний (вне репозитория приложения, отдельный Git-репозиторий
`DIN UX — консолидация\kb`): обновлены записи о финальной приёмке Alpha 8 в
`01 — Архитектура\Alpha-8-2026-12-14\Независимое ревью.md`, `STATUS.md`,
журнале и дорожной карте; коммит базы знаний — локальный, без push.

## 7. Итоговый статус и следующий шаг

- Код Alpha 8 (B–L) интегрирован в `alpha8/adapter-contract-b` @
  `391bafde`; CI зелёный; финальная Windows Portable собрана и проверена;
  документация обновлена. Функциональные критерии Alpha 8 выполнены.
- Блокер приёмки: решение владельца о приёмке Alpha 8 и слиянии ветки
  (PR №3 — draft). Ответственный — владелец; следующий шаг — рассмотреть
  отчёт и принять решение о merge/push и дальнейшем переводе PR №3.
- Электроточки (Alpha 9), 3D/IFC, трассировка, схемы и выходная документация
  остаются следующими этапами и не заявляются реализованными.
