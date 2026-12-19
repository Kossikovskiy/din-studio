# ALPHA8-L — приёмка Alpha 8

**ГОТОВО К ПРИЁМКЕ ВЛАДЕЛЬЦЕМ**

| Поле | Значение |
| --- | --- |
| ID задачи | `ALPHA8-L` |
| Роль | din-developer (исполнитель) |
| Модель | DeepSeek V4.1 Flash 1214 Free (`opencode`, `deepseek-v4.1-flash-free`) |
| Дата | 19.12.2026 |
| Ветка | `alpha8/completion-l` |
| База | `86fd642dfe4a64223598dbcd08d30bb5a1d98b58` (`origin/alpha8/adapter-contract-b`, принятый ALPHA8-K) |
| Коммит реализации | `b5821217732c9ee987fb8533a57db003cf23ff65` |
| Push / merge | Не выполнялись (только после приёмки) |

Перед началом проверен CI базы: `CI` (run `50496712304`) и
`Windows Portable (primary release)` (run `50496712367`) для `86fd642`
завершились успешно. Для нового коммита L CI не запускался: ветка не
отправлялась в GitHub.

## Изменения

- `tests/alpha8-l-acceptance.test.mjs` — явные тесты приёмочной матрицы L
  (пять проверок): пустой проект без фиктивного здания, отказ записи,
  устаревшая команда/снимок, перенос настроек, перетаскивание границы.
- `src/shell/profile.ts` — чистая функция `resizeByDrag` для смещения
  границы указателем (обратное направление, ограничения, округление).
- `src/shell/components/ResizeHandle.tsx` — pointer-перетаскивание
  использует `resizeByDrag`; поведение и клавиатурное управление сохранены.
- `tools/shell-smoke.mjs` — добавлена проверка перетаскивания границы
  левого дока указателем (pointer capture): Home (208 px) → +32 px → 240 px.
- `tests/smoke/alpha8-k-scandi.mjs` — селектор заголовка автономной
  HTML-оболочки обновлён на `.project-name` (интегрированная оболочка Alpha 8
  больше не содержит `#project-title`); существо проверок сохранено.

Новых зависимостей, миграций и архитектурных решений нет. Продуктовые
данные, стабильные ID и формат DINPROJ не менялись.

## Приёмочная матрица Alpha 8

| Требование L | Проверка | Результат |
| --- | --- | --- |
| Пустой проект не получает фиктивное здание | `tests/alpha8-l-acceptance.test.mjs` L-01: пустое дерево проекта без узлов `building`; `packUnifiedDinproj`/`unpackUnifiedDinproj` v3 содержит только документ `board` с `buildingId: null` и пустой реестр оборудования | PASS |
| Отказ записи сохраняет работу | `tests/alpha8-l-acceptance.test.mjs` L-02 (сессия остаётся `dirty`, нативный тест «Сохранить как» присутствует) + Rust `core_session::tests::failed_write_rolls_back_and_allows_retry`, `failed_write_keeps_save_as_available` | PASS (71/71 Rust Portable) |
| Устаревшая команда не сбрасывает `dirty` | L-03: `snapshotIsCurrent` отклоняет устаревший снимок; `createContractGuard().execute` с `expectedRevision` ниже текущей возвращает `conflict`/`stale-revision`, `apply` не вызывается, `dirty` редактора сохраняется | PASS |
| Устаревший снимок не сбрасывает `dirty` (R12) | L-03: `isSaveCurrent` для сохранения N при текущей ревизии N+1 (включая замену проекта с тем же номером) не снимает `dirty`; текущий снимок снимает | PASS |
| Перенос настроек между компьютерами | L-04: `serializeProfile`/`parseProfile` (`din-shell.profile.v1`, версия схемы 1) переносят раскладку, не содержат машинных путей, ограничивают некорректные значения и отклоняют чужую версию; `shell-smoke` подтверждает сохранение профиля после перезагрузки | PASS |
| Перетаскивание границы (R10, R12) | L-05: `resizeByDrag` (прямое/обратное направление, clamp, округление); `shell-smoke`: перетаскивание указателем 208 → 240 px, клавиатурные Home/End/стрелки | PASS (45/45) |

## Проверки

Выполнено на Windows, Node.js `26.14.0`, Rust `1.100.1`.

| Команда / проверка | Фактический результат |
| --- | --- |
| `npm test` | 391/391 (386 базовых + 5 новых L), fail 0 |
| `npx --no-install tsc --noEmit` | PASS |
| `npm run build` | PASS: собраны `dist-shell/shell.html` и контрольный `dist/index.html` |
| `cargo test --workspace --locked` | 64/64 |
| `cargo test --locked --manifest-path poc/desktop/src-tauri/Cargo.toml` | 71/71 |
| `node --max-old-space-size=256 --test tests/project-v3.test.mjs tests/dinproj-parity.test.mjs` | 44/44 (TS↔Rust паритет и v3-контейнер) |
| Браузерные smoke (`tools/shell-smoke.mjs`, `panel-shell-smoke.mjs`, `package-e-smoke.mjs`, `alpha8-g-smoke.mjs`, `panel-interaction-smoke.mjs`) | 45/45, 31/31, 24/24, 17/17, PASS |
| `tools/alpha8-ux-i-evidence.mjs dist-shell/shell.html after` | PASS: 44 устройства, 18 проводов, 2560×1440 (логический размер) |
| `poc/desktop/build.ps1` + `poc/desktop/package-portable.ps1` | PASS; `ARCHIVE_VERIFY=OK`, entries: `din-studio-desktop-poc.exe`, `portable.flag`, `PORTABLE.txt` |
| `tests/smoke/alpha8-i-smoke.mjs <Portable EXE> docs/fixtures/dinproj-v3/ts-built.dinproj --recovery` | 20/20 в Windows WebView2; восстановление обоих щитов после аварийного завершения |
| `tests/smoke/alpha8-k-scandi.mjs` (исходный SCANDI-S9) | PASS: Portable → HTML → Portable; исходный файл не изменён, SHA-256 до и после `76A4AB7D092B97AC48D8976B1BD9D4841F0AA47F0C328241B5D358CCD1BCB57F` |

## Артефакты

| Артефакт | Абсолютный путь | SHA-256 |
| --- | --- | --- |
| Windows Portable ZIP | `C:\Users\Михаил\Documents\ChatGPT\Щитовая\din-studio-artifacts\ALPHA8-L\DIN Studio_0.8.0-alpha.8_portable_x64.zip` | `1B80FAEC0AAA2156DBB51DBBC563BEAB9394E54BC6E9BD4941898CA66610ACDF` |
| Windows Portable EXE | `C:\Users\Михаил\Documents\ChatGPT\Щитовая\din-studio-alpha8-k\poc\desktop\src-tauri\target\release\din-studio-desktop-poc.exe` | `381DC13455F8E09166B51591A3E77F0AC8BA5A95549DF0FFBCD4167B11D11991` |
| HTML-оболочка (сборка) | `C:\Users\Михаил\Documents\ChatGPT\Щитовая\din-studio-alpha8-k\dist-shell\shell.html` | `0087E741219EBAE1F04E4A6CE8A6CEC6D920DD53266A1B0C45FC8F6F2D7D44BA` |
| Копия HTML-оболочки в артефактах | `C:\Users\Михаил\Documents\ChatGPT\Щитовая\din-studio-artifacts\ALPHA8-L\DIN Studio_0.8.0-alpha.8_shell.html` | `0087E741219EBAE1F04E4A6CE8A6CEC6D920DD53266A1B0C45FC8F6F2D7D44BA` |
| Контрольный HTML (legacy) | `C:\Users\Михаил\Documents\ChatGPT\Щитовая\din-studio-alpha8-k\dist\index.html` | `3F1BE87C3DBBD5D79D6A5E6930619ED2F3DBE10F08C9974F83B579315A73740D` |
| Логи проверок | `C:\Users\Михаил\Documents\ChatGPT\Щитовая\din-studio-artifacts\ALPHA8-L` | — |
| Результаты обмена SCANDI | `C:\Users\Михаил\Documents\ChatGPT\Щитовая\din-studio-artifacts\ALPHA8-L\scandi-2` | — |
| Portable smoke (WebView2, восстановление) | `C:\Users\Михаил\Documents\ChatGPT\Щитовая\din-studio-artifacts\ALPHA8-L\portable-exe` | — |
| Отчёт panel-interaction | `C:\Users\Михаил\Documents\ChatGPT\Щитовая\din-studio-artifacts\ALPHA8-L\panel-interaction-report` | — |

## Ограничения и открымые пункты

- Независимое ревью отменено решением владельца; отдельный `REV-*` не
  создавался. Приёмка выполняется владельцем по этому отчёту.
- Ветка `alpha8/completion-l` не отправлялась в GitHub; CI для коммита L
  не запускался. Push, merge и обновление карточки — после приёмки.
- Визуальная приёмка оболочки — отдельная UX/UI-задача; здесь проверялась
  интегрированная оболочка `dist-shell/shell.html` и Windows Portable.
- Восстановление после аварийного завершения возвращает последний
  зафиксированный снимок; отказ питания, носителя и внешний редактор не
  моделировались.
- Геометрия и спецификация не являются проверкой электрической
  безопасности; нормативные расчёты не выполнялись.
