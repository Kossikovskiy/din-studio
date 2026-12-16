# Инструкции для разработки DIN Studio

- Перед задачей прочитай README.md, ROADMAP.md и относящиеся к задаче документы в docs/. Notion — управленческий контекст; противоречия вынеси на согласование.
- Текущий рабочий модуль — Щитовая. Не переписывай его и не подключай 3D-ядро в основной код до согласованного ADR и PoC. Сохраняй автономную HTML-сборку, старые проекты, стабильные ID и миграции.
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
