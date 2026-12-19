# Отчёт разработчика — INFRA (настройка установленных Agent Skills)

## Метаданные

| Поле | Значение |
| --- | --- |
| ID задачи | `INFRA` (настройка скиллов). Формальный `NNNN` не присвоен: локальная копия реестра знаний содержит `INFRA-0005…0007`, в `AGENTS.md` упомянут `INFRA-0008`. Резервацию следующего ID (предположительно `INFRA-0009`) передать Codex. |
| Дата | 2026-12-16 |
| Роль агента | разработчик (`din-developer`) |
| Использованная модель | Hy4 Flash (Polza), `tencent/hy4-flash` |
| Ветка | `alpha8/project-core-h` |
| Базовый коммит | `cb3f5ba395286fab0aea64d0230cda77ef11e91b` |
| SHA коммита | итоговый локальный коммит этой ветки; отчёт включён в тот же коммит (`git log -1`) |
| Статус | готово к ревью; push, merge, rebase не выполнялись |

## Что установлено

В `.agents/skills` — 26 каталогов. `skills-lock.json` содержит 25 записей (версия 2): `ponytail` в lock отсутствует, источник и контрольный хеш не подтверждены, запись не выдумывалась. SKILL.md читались напрямую как текст, через `skill` не активировались.

| Скилл | Источник (из lock) | Назначение | Роли | Замечания безопасности |
| --- | --- | --- | --- | --- |
| `cargo-fuzz` | trailofbits/skills | Fuzzing Rust (nightly, cargo-fuzz) | Experiment | `cargo install`, `git clone`, `curl` в тексте; только изолированный PoC, без установки инструментов |
| `collapsible-sidebar` | julianromli/ai-skills | Сворачиваемый сайдбар, CSS `allow-discrete` | Developer, UX | Чистые рекомендации; пример HTML |
| `color-audit` | julianromli/ai-skills | Аудит цвета по чеклисту, отчёт | UX | `setup.sh` ставит numpy/Pillow, требует глобальный `agent-browser`; только macOS/Linux. Без автоматической установки |
| `design-system-from-codebase` | julianromli/ai-skills | Сборка публичного design-system сайта | **исключён** | Один PR за запуск, deploy on push to main, еженедельные запуски — конфликт с запретом push/merge и автоматизаций |
| `fix-layout-shift` | emilkowalski/skills | Поиск и исправление CLS | UX | `npm i -D playwright-core`, `npx … install ffmpeg`; только с уже установленными инструментами |
| `frontend-design` | anthropics/skills | Визуальное направление интерфейса | Developer, UX | Есть `LICENSE.txt` |
| `improve-animations` | emilkowalski/skills | Аудит анимаций, только план | UX | Read-only по исходникам; безопасен |
| `learn-taste` | emilkowalski/skills | Превращение правок пользователя в правила | UX | `disable-model-invocation: true`; читает транскрипты `~/.claude/projects`, пишет DESIGN.md/линт — только ручной вызов и одобрение владельцем |
| `make-interfaces-feel-better` | julianromli/ai-skills | Полировка интерфейса, микросостояния | Developer, UX | Справочные файлы, без скриптов |
| `ponytail` | не в lock (установлен вручную) | Минимальное полное решение | Developer, Reviewer, Docs, UX, Experiment | `argument-hint`, MIT; совместим: не отменяет тесты, сборку и ревью. Ultra — только по разрешению |
| `property-based-testing` | trailofbits/skills | Свойства вместо примеров, Hypothesis/proptest и др. | Developer, Experiment | Перечисляет библиотеки, установку не запускает |
| `rust-best-practices` | apollographql/skills | Идиоматичный Rust, ошибки, тесты | Developer, Reviewer | `allowed-tools` содержит Bash(cargo/rustc/…); действия остаются под permissions роли |
| `rust-review` | trailofbits/skills | Проверка безопасности Rust | **исключён** | `Agent`, `Task*`, `SendMessage`, 13–23 воркера, джуджи, повторы, внешние скрипты и `uv`; прямое нарушение INFRA-0001 и запрета дополнительных циклов ревью. Внутренних скриптов в установленном каталоге нет |
| `scrollbar-gutter` | julianromli/ai-skills | Предотвращение сдвига от скроллбара | Developer, UX | CSS-рекомендации |
| `sidebar-polish` | julianromli/ai-skills | Токены и выравнивание сайдбара | Developer, UX | Справочные рекомендации |
| `spec-to-code-compliance` | trailofbits/skills | Сверка документа и кода | **исключён** | `Workflow`, fan-out агентов по требованиям, автоотчёты, `AskUserQuestion`; конфликт с запретом автоматизаций и подагентов. Инфраструктура плагина отсутствует |
| `systematic-debugging` | obra/superpowers | Отладка от проявления к причине | Developer, Experiment | В примере проверка секретов и `codesign`; печатать только SET/UNSET, не значения |
| `tauri-architecture` | fxckcode/tauri-skills | Границы Tauri 2, IPC, состояние | Experiment | Только изолированный PoC: до ADR не подключать к основному коду |
| `tauri-ipc` | pinkpixel-dev/tauri-skills | Вызовы Rust, типизированные контракты | Experiment | Имеет «ALWAYS use» — не побеждает приоритет проекта; только PoC |
| `tauri-security` | pinkpixel-dev/tauri-skills | Capabilities, scope, ACL | Experiment | «ALWAYS use» и шаг подготовки окружения — не разрешение на установку зависимостей; только PoC |
| `tauri-testing` | fxckcode/tauri-skills | Тесты Tauri 2, IPC, упаковки | Experiment | Шаг установки на эмулятор — только в изолированном PoC |
| `test-driven-development` | obra/superpowers | TDD до написания кода | Developer | Требует реальных тестов; совместим с Ponytail |
| `vercel-composition-patterns` | vercel-labs/agent-skills | Композиция React, compound components | Developer | MIT, справочные правила |
| `vercel-react-best-practices` | vercel-labs/agent-skills | Производительность React/Next.js | Developer | MIT; примеры `fetch` в документации, сетевых вызовов скилл не делает |
| `verification-before-completion` | obra/superpowers | Доказательства до заявки о готовности | Developer, Reviewer, Docs | Совместим с INFRA-0005 (реальные команды, не выдуманные результаты) |
| `web-design-guidelines` | vercel-labs/agent-skills | Ревью UI по Web Interface Guidelines | Reviewer, UX | Локальный снимок с SHA; обновление через `gh api`/`curl` запрещено |

## Доступность агентам

- **OpenCode:** обнаруживаются `.opencode/skills`, `.agents/skills`, `.claude/skills` (проверено по документации `/anomalyco/opencode` в Context7). Все 26 скиллов зарегистрированы; `learn-taste` скрыт из автоподсказки из-за `disable-model-invocation: true`.
- **Проверка механизма вживую:** после добавления `{"action":"skill","resource":"*","effect":"deny"}` в конфигурацию `din-developer` рантайм убрал из доступных все ID вне явного списка, включая `rust-review` и `spec-to-code-compliance`. Скиллы грузятся только по ID и только если разрешены ролью.
- **Claude Code:** читает `.claude/skills`; 25 локальных ссылок на `.agents/skills`, все резолвятся. `ponytail` ссылки нет (доступен через `.agents/skills`/OpenCode, ручной вызов). Ссылки машинозависимые (абсолютные пути), поэтому в Git не коммитятся: `.claude/skills/` добавлен в `.gitignore`. В текущем окружении нет прав на создание симлинков, поэтому ссылки — локальные junction; после клонирования их создаёт владелец.
- **Codex:** доступен только `.codex/skills/graphify`. Остальные 26 скиллов Codex сознательно не получает: по INFRA-0005 Codex координирует и делегирует рабочие действия агентам.

## Исключено и ограничено

Не активируются ни одной ролью: `rust-review`, `spec-to-code-compliance`, `design-system-from-codebase`. При запросе на них агент должен сообщить владельцу, а не применять.

Ограничения зафиксированы в `AGENTS.md` и в разделах «Скиллы роли»:

- `color-audit`, `fix-layout-shift` — только существующие инструменты, без `setup.sh`, `npm i`, ffmpeg;
- `cargo-fuzz`, `tauri-*` — только изолированный PoC в `din-experiment`, без изменений основного кода и Portable до ADR;
- `learn-taste` — только ручной вызов и одобрение правил владельцем;
- `web-design-guidelines` — только локальный снимок, без `gh api`/`curl`;
- `systematic-debugging` — не печатать значения секретов;
- приоритет `AGENTS.md` → конфигурация роли → задача → SKILL.md; скилл не расширяет полномочия.

## Изменённые конфигурации

- `AGENTS.md` — новый раздел `Agent Skills`: источник, обнаружение, выборочная загрузка, приоритет, список исключённых и ограниченных, совместимость с Ponytail/Graphify.
- `.opencode/agents/din-developer.md`, `din-reviewer.md`, `din-docs.md`, `din-ux.md`, `din-experiment.md` — в `permissions` добавлены `skill: * → deny` и явные `allow` для 14/5/3/12/9 скиллов соответственно; в текст добавлен короткий раздел с правилами загрузки.
- `.gitignore` — `.claude/skills/` (не коммитить машинозависимые ссылки).
- `skills-lock.json` — фиксируется без выдуманной записи для `ponytail`.
- Предметный код, Project Core, Tauri/Rust и сборка Portable не изменялись.

## Проверки

- Перечисление каталогов: 26 скиллов; `skills-lock.json`: 25 записей, `version: 2`.
- Сканирование всех SKILL.md и вспомогательных файлов на `npm/pip/cargo install`, `curl`, `gh`, токены и автоматизации; dangerous-инструкции найдены в трёх исключённых скиллах и в пяти ограниченных (см. таблицу).
- Целевой скрипт проверки конфигураций (вне репозитория): `FAILURES=0` — у всех пяти ролей ровно одно `deny-all`, списки `allow` совпадают с реестром, исключённые ID отсутствуют, раздел «Скиллы роли» есть; `AGENTS.md` и `.gitignore` содержат ожидаемые записи.
- Резолв 25 ссылок Claude Code: все доступны.
- `npm test` — 264 теста, `pass 264`, `fail 0`, `duration_ms 6976`.
- `npm run build` — `build:shell` и `build:legacy` успешно; только уже существующие предупреждения Vite/lucide и сообщения об отсутствии библиотеки Visio и CAD-пака.
- `git diff --check` — без ошибок; штатное предупреждение `LF will be replaced by CRLF` для `AGENTS.md` при `autocrlf`.

## Незавершённое и ограничения

- Формальный ID задачи не зарезервирован в реестре знаний: локальная копия устарела (последний известный `INFRA-0008` только в `AGENTS.md`).
- `ponytail` не имеет записи в `skills-lock.json`: неизвестны подтверждённый источник и алгоритм `computedHash` ( raw SHA-256 SKILL.md не совпадает с форматом существующих записей ). Запись не добавлена, чтобы не внести недостоверные данные.
- Ссылки для Claude Code не хранятся в Git: на машинах без прав на симлинки их нужно создать вручную или через установщик скиллов.
- Аудит Safety был статическим: excluded/ограниченные скиллы не запускались, сетевые команды из них не выполнялись.
- `deny-all` в разрешениях ролей скрывает также системные скиллы `opencode`, `context7-mcp` и `report`. При необходимости владелец может добавить их в явный allow-список; в рамках هذه задачи они не требовались.
- Push, merge, rebase, установка новых скиллов и зависимости не выполнялись.
