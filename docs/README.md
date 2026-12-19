# Индекс документации

Карта документов и подготовка к консолидации. Статус каждого документа указан
явно: **реализовано** — описывает существующий код и проверки; **план** —
намерения без кода; **исследование** — PoC или измерения, не интегрированные в
`main`; **процесс** — правила разработки и вклада.

## Верхний уровень

| Документ | Язык | Статус | Содержание |
| --- | --- | --- | --- |
| [README.md](../README.md) | EN | обзор | Позиционирование, что работает, что планируется, прототипы |
| [README.ru.md](../README.ru.md) | RU | обзор | То же на русском |
| [ROADMAP.md](../ROADMAP.md) | RU | план | Приоритеты, статус версий, исследовательские ветки |
| [BUILD.md](../BUILD.md) | EN | реализовано | Проверенные команды сборки/тестов, размеры, переменные окружения, PoC-сборка |
| [ARCHITECTURE.md](../ARCHITECTURE.md) | EN | реализовано + план | Структура `src/`, поток данных, границы заявлений |
| [CHANGELOG.md](../CHANGELOG.md) | EN | история | Компактная сводка по тегам |
| [CONTRIBUTING.md](../CONTRIBUTING.md) | EN | процесс | Ветки, worktree, тесты, каталог, безопасность |
| [SECURITY.md](../SECURITY.md) | EN | процесс | Модель угроз offline-first, обработка данных, сообщения |
| [CODE_OF_CONDUCT.md](../CODE_OF_CONDUCT.md) | EN | процесс | Ожидаемое поведение |
| [AI-DEVELOPMENT.md](../AI-DEVELOPMENT.md) | EN | процесс | Мультиагентная методология, подтверждённое и предполагаемое |
| [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md) | EN | инвентарь | Лицензии кода, Rust-зависимости, отдельно — графика и каталоги |

## `docs/`

| Документ | Язык | Статус | Содержание |
| --- | --- | --- | --- |
| [editor-guide.md](editor-guide.md) | RU | реализовано | Как работает редактор v0.4.17: старт, каталог, холст, форматы, лимиты |
| [editor-history.md](editor-history.md) | RU | история | Подробная история v0.1–v0.4.17 (архив прежнего README, обезличенный) |
| [architecture.md](architecture.md) | RU | план | Предлагаемые модули, форматы, desktop-first направление |
| [project-core.md](project-core.md) | RU | план | Требования к предметной модели и ADR |
| [specs/DINPROJ-v2.md](specs/DINPROJ-v2.md) | RU | проект | Спецификация контейнера v2, матрица совместимости, миграция и контракт хранения (пакет F) |
| [specs/DINPROJ-v3.md](specs/DINPROJ-v3.md) | RU | реализовано (Alpha 8, `main`) | Контейнер v3, проектный реестр оборудования, лимиты и совместимость |
| [alpha8/acceptance-criteria.md](alpha8/acceptance-criteria.md) | RU | критерии | Критерии приёмки Alpha 8–11 после desktop-first |
| [alpha8/packages-f-l-requirements.md](alpha8/packages-f-l-requirements.md) | RU | требования | Уточнения по пакетам F–L (этап 16.12.2026; фактические результаты — в отчётах) |
| [alpha8/unified-equipment-library.md](alpha8/unified-equipment-library.md) | RU | реализовано (Alpha 8, `main`) | Единая библиотека оборудования и проектный реестр экземпляров |
| [reports/ALPHA8-FINAL-ACCEPTANCE.md](reports/ALPHA8-FINAL-ACCEPTANCE.md) | RU | отчёт | Финальная приёмка Alpha 8: матрица пакетов B–L, проверки, артефакты, ограничения |
| [alpha8/project-core-contract.md](alpha8/project-core-contract.md) | RU | реализовано | Граница Rust/TypeScript, типизированный контракт Project Core и порядок подтверждения изменений (пакет H) |
| [fixtures/dinproj-v2/README.md](fixtures/dinproj-v2/README.md) | RU | фикстуры | Синтетические контейнеры и ожидаемые диагностики |
| [catalog.md](catalog.md) | RU | план | Расширение каталога, приоритеты брендов, правила импорта |
| [figure-package.md](figure-package.md) | RU | реализовано | Формат пакета фигур v2 и пример |
| [terminal-catalog-audit.md](terminal-catalog-audit.md) | RU | реализовано | Аудит каталога клемм EKF/DKC, матрица охвата |
| [terminal-ports.md](terminal-ports.md) | RU | реализовано | Разметка контактов клемм, локальный CAD-пилот, ограничения |
| [terminal-visuals.md](terminal-visuals.md) | RU | реализовано (локально) | Конвейер STEP → SVG; пакет не распространяется |
| [output-documentation.md](output-documentation.md) | RU | план | Эталон состава выходной документации |
| [desktop-foundation.md](desktop-foundation.md) | RU | план + PoC-журнал | Tauri 2, критерии ADR, записи приёмки 2026-12-07 |
| [research/3d-engines.md](research/3d-engines.md) | RU | исследование | Кандидаты 3D/IFC (не запускались) |
| [research/branches.md](research/branches.md) | RU | исследование | Обзор исследовательских веток и их статус |
| [integrations/etm.md](integrations/etm.md) | RU | исследование | ЭТМ iPRO read-only, без заказов |
| [development-workflow.md](development-workflow.md) | RU | процесс | Единая структура окружений, стандарт имён, перечень на сохранение/удаление (INFRA-0001), локальные агенты OpenCode |
| [integration/alpha-5.1.md](integration/alpha-5.1.md) | RU | передача | Пакет Alpha 5.1 для Codex: HEAD, порядок интеграции, пересечения, критерии готовности |
| [known-issues.md](known-issues.md) | RU | риски | Открытые вопросы после работ 7–10.12.2026, включая отложенные пункты IFC |
| [reports/DOCS-0001.md](reports/DOCS-0001.md) | RU | отчёт | Итоговая консолидация DOCS-0001 и подготовка Alpha 5.1 |
| [audits/environment-audit-2026-12-10.md](audits/environment-audit-2026-12-10.md) | RU | аудит | Аудит рабочих окружений 10.12.2026 и проверка резервных копий |
| [audits/oss-readiness-2026-12-08.md](audits/oss-readiness-2026-12-08.md) | RU | аудит | Сохранённый OSS-аудит готовности к публикации |

## Шаблоны документов

| Каталог | Шаблон | Назначение |
| --- | --- | --- |
| `docs/reports/` | [_template.md](reports/_template.md) | отчёт разработчика с обязательными метаданными и фактическими результатами тестов |
| `docs/reviews/` | [_template.md](reviews/_template.md) | независимое ревью без изменения исходного кода |
| `docs/audits/` | [_template.md](audits/_template.md) | аудит состояния, находки и ограничения |
| `docs/research/` | [_template.md](research/_template.md) | изолированное исследование/PoC до ADR |
| `docs/adr/` | [_template.md](adr/_template.md) | архитектурное решение после PoC |

Отчёт INFRA-0001: [docs/reports/INFRA-0001-development-workflow.md](reports/INFRA-0001-development-workflow.md).

## Документы на ветках (в `main` отсутствуют)

Их содержание описано в [research/branches.md](research/branches.md), а сами
документы появятся в `main` только после интеграции:

- `docs/portable-mode.md` — `gigachat/dev`;
- `docs/perf-large-boards.md` — `perf/large-boards`;
- `docs/research/pixi-renderer.md` — `deepseek/pixi-renderer`;
- `docs/research/ifc-viewer.md` — `deepseek/ifc-viewer`;
- [alpha-5-ifc-ux.md](alpha-5-ifc-ux.md) — `fix/alpha-5-ifc-ux` (отчёт IFC-0002 и скриншоты в `screenshots/alpha-5-ifc-ux/`);
- `docs/ci.md` — `gigachat/oss-infrastructure`;
- `poc/dinproj-format/README.md` — `deepseek/dinproj-format`.

## Подготовка к консолидации

1. **Правило одного источника.** Факты о выпущенном коде живут в `README*`,
   `BUILD.md`, `ARCHITECTURE.md`, `editor-guide.md`; история — только в
   `CHANGELOG.md` (сводка) и `editor-history.md` (архив). При изменении кода
   обновляются все затронутые, а не только один.
2. **Разделение статусов сохраняется.** «Реализовано / план / исследование»
   указывается в каждом документе. При интеграции ветки её отчёт переносится в
   `docs/research/` (или `docs/` при принятом ADR) с датой и версией, а строка в
   [research/branches.md](research/branches.md) получает отметку о слиянии.
3. **Кандидаты на объединение** (после стабилизации структуры):
   `architecture.md` + `project-core.md` → единый `ARCHITECTURE.md` с разделами;
   `terminal-*.md` → один документ «клеммы: каталог, визуалы, разметка»;
   `editor-history.md` остаётся архивом и не сливается с `CHANGELOG.md`.
4. **Языковая консолидация.** Верхний уровень публикуется на английском с
   русским зеркалом README; `docs/` пока на русском. При публикации репозитория
   решается, переводить ли `docs/`; тексты не дублируются в двух языках
   частично.
5. **Лицензии.** `THIRD_PARTY_NOTICES.md` — единственный инвентарь; лицензия
   собственного кода (кандидат Apache 2.0) и права на графику/каталоги
   рассматриваются отдельно и решаются владельцем.
6. **Приватность.** Названия частных объектов, заказчиков, смет и личных
   библиотек не попадают в публичные документы; при переносе отчётов из веток
   проверяется обезличивание.
