# Инструкции для разработки DIN Studio

- Перед задачей прочитай README.md, ROADMAP.md и относящиеся к задаче документы в docs/. Notion — управленческий контекст; противоречия вынеси на согласование.
- Текущий рабочий модуль — Щитовая. Не переписывай его и не подключай 3D-ядро в основной код до согласованного ADR и PoC. Сохраняй старые проекты, стабильные ID и миграции.
- Desktop-first (решение владельца 16.12.2026, `INFRA-0008`): Windows Portable — единственный обязательный пользовательский формат; основной интерфейс — интегрированная оболочка Alpha 8 (`dist-shell/shell.html`). Автономная HTML-сборка (`dist/index.html`) — историческая контрольная реализация, не самостоятельный продукт и не обязательный артефакт приёмки. React/TypeScript/Vite, быстрый Vite-запуск и браузерные проверки сохраняются как инструменты разработки. WASM ради автономной HTML-версии не требуется; рабочий код и инструменты не удаляй только потому, что они использовались HTML-версией. NSIS — необязательный локальный сценарий, не обязательный релизный артефакт. Portable хранит данные рядом с EXE, без обязательного AppData. Границы TS/Rust и варианты Project Core — `docs/adr/ADR-Desktop-First.md`; Project Core не реализовывать до решения владельца, не создавать две авторитетные предметные модели и не переносить массово код на Rust. Пакеты F и H не начинать без отдельного разрешения.
- Node.js 24 и 26; npm ci, npm test, npm run build. После изменений кода проверь тесты и сборку, сообщи фактические результаты. Не заявляй проверку, если она не выполнялась. Совместимость с Node.js 24 проверяется на отдельном этапе подготовки релиза; отсутствие Node 24 в окружении не является ограничением, блокером или замечанием ревью.
- Применяй [Delegation First](https://github.com/Kossikovskiy/din-studio-knowledge/blob/main/03%20%E2%80%94%20%D0%97%D0%B0%D0%B4%D0%B0%D1%87%D0%B8/%D0%A0%D0%B5%D0%B3%D0%BB%D0%B0%D0%BC%D0%B5%D0%BD%D1%82%20%D0%B2%D0%B7%D0%B0%D0%B8%D0%BC%D0%BE%D0%B4%D0%B5%D0%B9%D1%81%D1%82%D0%B2%D0%B8%D1%8F%20%D0%B0%D0%B3%D0%B5%D0%BD%D1%82%D0%BE%D0%B2.md#delegation-first). Codex назначает работу, проверяет результат и интегрирует. OpenCode выполняет изолированные задачи реализации, тестирования, документации и ревью. Секреты и частные исходники в задания не передавать.
- Не добавляй неподтверждённые SKU, не исполняй ShapeSheet и макросы, не распространяй графику без прав. Сохраняй источники и лицензии.
- Не хранить пароли, токены, пользовательские проекты и закрытые каталоги в Git. ЭТМ сначала только read-only; заказы только после отдельного явного разрешения.
- Геометрия и спецификация не являются проверкой электрической безопасности. Не выдавай непроверенные расчёты за нормативно подтверждённые.
- Изменения небольшими проверяемыми шагами; новые зависимости, миграции и архитектурные решения обосновывать. Не менять несвязанные файлы.

- Перед внедрением Tauri/Rust прочитай docs/desktop-foundation.md. PoC изолировать, не ломать браузерную сборку и не добавлять нативные зависимости в основной код до ADR.


## Graphify

- Use the local knowledge graph for initial codebase orientation.
- Prefer targeted queries: def, callers, callees, affected,
  tests, importers, outline and chain.
- Verify important findings against actual source code.
- The graph is advisory, not a source of truth.
- Never let graph results replace tests or independent review.
- If the graph is missing, outdated or incomplete, use normal
  source inspection.
- Build the graph locally with:
  uv tool run --from graphifyy graphify extract . --code-only
- Update the graph after completing a coherent implementation task.
- Do not use external LLM backends for graph extraction.
- Do not commit graphify-out/ or local graph memory.
- Existing delegation, security and acceptance rules take priority.
- Do not install automatic hooks without owner approval.


## Ponytail

- Prefer the smallest complete solution.
- Existing project architecture, approved roadmap, ADRs,
  delegation rules and acceptance criteria take priority.
- Never reduce required test coverage or independent review.
- Do not omit planned architectural interfaces merely because
  they are intended for subsequent development stages.
- Do not use Ultra mode without explicit owner approval.
- Minimal implementation does not mean incomplete implementation.

## Agent Skills

- Источник скиллов проекта — `.agents/skills` (26 каталогов). Контрольный список — `skills-lock.json` (25 записей); `ponytail` установлен вручную и не внесён в lock до подтверждения источника и хеша. Новые скиллы не устанавливаются без разрешения владельца.
- Обнаружение: OpenCode читает `.opencode/skills`, `.agents/skills` и `.claude/skills`; Claude Code — `.claude/skills` (локальные ссылки на `.agents/skills`, в Git не коммитятся: пути машинозависимые); Codex — только `.codex/skills` (`graphify`), остальные скиллы ему не передаются: Codex координирует и делегирует.
- Загрузка выборочная: скилл вызывается через `skill` по ID только при прямой необходимости для текущей задачи. В конфигурациях ролей действует `{"action":"skill","resource":"*","effect":"deny"}` и явный список `allow`; скиллы вне списка недоступны. Наличие описания скилла в подсказке модели не является разрешением его применять.
- Приоритет: AGENTS.md → конфигурация роли → задача пользователя → сторонний SKILL.md. Скилл не отменяет разрешения, не устанавливает зависимости, не выполняет push/merge/rebase, не отправляет данные наружу, не порождает подагентов и дополнительные циклы ревью. При конфликте скилл не применяется, конфликт фиксируется в отчёте.
- Исключены, не активировать: `rust-review` (оркестрация 13–23 субаргентов, джуджи, повторы и внешние скрипты), `spec-to-code-compliance` (`Workflow`, fan-out агентов, автоматические отчёты), `design-system-from-codebase` (PR/merge, deploy on push, еженедельные запуски). Такие инструкции противоречат INFRA-0001 и правилам задачи; обнаружив их, скилл не активировать и сообщить владельцу.
- Ограниченные: `color-audit` (`scripts/setup.sh` ставит numpy/Pillow, требует глобальный `agent-browser`, только macOS/Linux) и `fix-layout-shift` (`npm i -D playwright-core`, ffmpeg) — только с уже установленными инструментами, без автоматической установки зависимостей; `cargo-fuzz` и `tauri-*` — только изолированный PoC в `din-experiment`, без включения в основной код и сборку Portable до ADR; `learn-taste` — только ручной вызов, без чтения чужих транскриптов; `web-design-guidelines` — только локальный снимок правил, не обновлять его через gh/curl; `systematic-debugging` — не печатать значения секретов.
- Ponytail и Graphify остаются базовыми инструментами: «маленькое полное решение» и граф как ориентир, не источник истины. Они не отменяют обязательные тесты, сборку, независимое ревью и запрет на автоматические хуки.
- Распределение по ролям и замечания безопасности: конфигурации `.opencode/agents/*.md` и реестр `docs/reports/INFRA-skills-developer.md`.

## Фиксация результатов и ревью

Правила дополняют INFRA-0001/INFRA-0005 и действуют для всех ролей.

1. Задача не считается выполненной без коммита: исполнитель фиксирует в Git код, тесты и отчёт `docs/reports/ID-role.md` в разрешённой ветке; отчёт без коммита остаётся черновиком.
2. Ревьюер коммитит только свой отчёт `docs/reviews/REV-ID.md` и не изменяет продуктовый код. Если коммит запрещён, отчёт передаётся Codex, а в отчёте фиксируется блокер фиксации.
3. Отказ или недоступность инструмента (нет доступа, запрет записи, отсутствует репозиторий) фиксируется как BLOCKED с ответственным и следующим шагом, а не как выполненная работа.
4. На итоговый SHA выполняется один независимый цикл ревью. Исправления замечаний и повторная регрессия выполняются в той же задаче; повторные циклы ревью без решения владельца не запускаются.
5. Приёмка подтверждается только реально выполненными командами тестов и сборки; незапущенные проверки помечаются как невыполненные.
6. Отчёт исполнителя, ревью и приёмка ссылаются на один и тот же финальный SHA ветки.

