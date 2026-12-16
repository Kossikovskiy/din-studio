# Отчёт об исправлениях — DIN-0023 (пакет B Alpha 8, контракт адаптера Щитовой)

Технический follow-up отчёт по результатам независимого ревью
`docs/reviews/REV-DIN-0023.md`. Исходный отчёт независимого ревью сохранён без
изменений и включён в этот же коммит.

## Метаданные

| Поле | Значение |
| --- | --- |
| ID задачи | `DIN-0023` (предварительный; подтверждение ID в реестре базы знаний не выполнено) |
| Дата | 2026-12-16 |
| Роль агента | разработчик |
| Использованная модель | DeepSeek V4.1 Flash 1214 Free (opencode) |
| Идентификатор сессии | `ses_d81b3b29affejoB0ZRVMIaxs2D` |
| Ветка | `alpha8/adapter-contract-b` |
| Проверенный SHA (ревью) | `3e09634154057d5b6ae019c0d8716d372b6f07b9` |
| База (базовый коммит) | `cf74a57db42d6847d0a4148256cd6f5f465bf938` |
| Проверяемый SHA исправлений | HEAD ветки после данного коммита (Git присваивает SHA после фиксации; передан в итоговом сообщении) |
| Статус | на повторное ревью |

## Выполненные работы

- R1: `snapshotIsCurrent()` сравнивает `projectId`, `documentId`, `kind`,
  `generation`, `projectRevision`, `documentRevision`; снимок другого
  проекта/документа/вида отклоняется при совпадающих ревизиях.
- R2: идентичность команды включает имя, целевой `DocumentRef` (проект,
  документ, вид, generation) и канонические аргументы. Канонизация — без
  новых зависимостей: рекурсивная сортировка ключей plain-объектов,
  сохранение порядка массивов, пропуск `undefined`-свойств, отклонение
  циклов/нефинитных чисел/непростых объектов. Повтор с другим содержимым под
  тем же `commandId` получает `conflict/command-id-reused`, а не результат
  прежней операции.
- R3: кэш `applied` переработан в ограниченный LRU (`commandCacheLimit`,
  по умолчанию `DEFAULT_COMMAND_DEDUP_LIMIT = 256`) с диагностикой
  `cachedCommands`. Записи переживают `deactivate()/activate()` и цикл
  A → B → A в пределах одной generation, но привязаны к подписи команды и
  ревизии результата: при несовпадении ревизии возвращается
  `conflict/stale-revision`, повторное применение запрещено. При смене
  generation (проекта) и `dispose()` кэш очищается. Явно зафиксированы
  область и срок гарантии guard (см. ниже); долговременная дедупликация
  вынесена в будущий Project Core.
- R4: `activate()` разрешён только из `attached`; повторная активация без
  `deactivate()` возвращает `unavailable/already-active` и не меняет
  активный документ; `deactivate()` идемпотентна; после `dispose()` смена
  generation — no-op, активация отклоняется `disposed`. Guard моделирует уже
  присоединённый адаптер (`attached` до активации); `detached`/`attach`/
  `detach` уровня `PanelAdapter` остаются пакету D.
- R5: контракт дополнен `SelectionRequest { document: DocumentRef, ref,
  origin }`, `ResizeRequest.document`, `ResizedEvent.generation`,
  `DisposedEvent.generation`; `PanelAdapter.select(request)` принимает
  `SelectionRequest`.
- R6: `ApplyResult` с `applied` требует `historyRecorded: true`; `apply`
  получает явный третий аргумент `HistoryOwner`; при отсутствии отметки
  guard возвращает `unavailable/history-not-recorded` и не меняет состояние
  (commandId при этом не «сжигается»). Механическая гарантия единственного
  пути записи через владельца в реальном редакторе — пакет D.
- R7: `stale-revision` (а также `not-attached`, `not-active`,
  `stale-generation`, `history-empty`) помечаются `retryable: true`;
  проверка добавлена в B-04.
- R8: добавлен рекурсивный тип `DeepReadonly<T>`, `PanelSnapshot.project`
  использует его; в `guards.ts` добавлена функция `deepFreeze()` для
  реализации `snapshot()` пакета D. Поверхностный `Readonly` устранён.
- Добавлены регрессионные тесты B-10 (R1), B-12…B-16 (R2/R3), B-17 (R4),
  B-18 (R6), B-19 (R8), B-20 (R5); обновлены B-04 (R7), B-03/B-05/B-06
  (новый обязательный признак `historyRecorded`).
- Локальный граф Graphify обновлён (`graph.json`: 2195 узлов, 5316 связей;
  `graphify-out/` не коммитится).

## Таблица R1–R8

| Замечание | Принятое решение | Изменённые файлы | Регрессионные тесты | Остаточные риски | Статус |
| --- | --- | --- | --- | --- | --- |
| R1 — `snapshotIsCurrent` не учитывал адресацию снимка | Сравнение шести полей: `projectId`, `documentId`, `kind`, `generation`, `projectRevision`, `documentRevision` | `src/adapter/guards.ts`, `tests/adapter-contract.test.mjs` | B-10 расширен: другой документ/проект/вид с теми же ревизиями → `false` | Нет в границах B; хост обязан вызывать проверку до снятия dirty | FIXED |
| R2 — `commandId` не учитывал аргументы | Каноническая сериализация аргументов без зависимостей и без опоры на порядок ключей; иная подпись под тем же `commandId` → `conflict/command-id-reused` | `src/adapter/contract.ts`, `src/adapter/guards.ts`, `tests/adapter-contract.test.mjs` | B-12: порядок ключей/`undefined` эквивалентны, другой `modelId`, вложенная позиция, другой целевой объект → отказ | Несериализуемые аргументы (циклы, `NaN`) отклоняются `TypeError`; типизированный контракт предполагает простые данные | FIXED |
| R3 — кэш `commandId` переживал смену документа/ревизии и рос без предела | LRU с лимитом (`commandCacheLimit`, default 256); записи переживают `deactivate/activate` и A→B→A, проверяют подпись и ревизию результата; при расхождении — `conflict/stale-revision` без повтора; смена generation/dispose очищают кэш | `src/adapter/guards.ts`, `src/adapter/contract.ts`, `tests/adapter-contract.test.mjs` | B-13 (реактивация, совпадающая и иная ревизия), B-14 (A→B→A, чужой документ), B-15 (смена generation), B-16 (50 команд при лимите 3, dispose), B-03 | Вытесненная LRU запись и повтор после смены generation/перезагрузки вне гарантии guard; нужна durable-дедупликация Project Core (см. ниже) | FIXED (в границах guard) |
| R4 — `activate()` перезаписывал активный документ; `detached`/`not-attached` недостижимы в guard | `activate()` только из `attached`, иначе `already-active`/`disposed`; `deactivate()` идемпотентна; `dispose()` запрещает `switchGeneration` | `src/adapter/contract.ts`, `src/adapter/guards.ts`, `tests/adapter-contract.test.mjs` | B-17: повторная активация, двойная деактивация, disposed, no-op смены поколения | `attach`/`detach` и состояние `detached` адаптера реализуются в пакете D (см. ниже) | FIXED (в границах guard) |
| R5 — выбор/ресайз и события не несли generation/документ | Введён `SelectionRequest` с `DocumentRef`; `ResizeRequest` получил `document`; `ResizedEvent`/`DisposedEvent` — `generation`; изменена сигнатура `select` | `src/adapter/contract.ts`, `tests/adapter-contract.test.mjs` | B-20: проверка наличия полей и сигнатуры в контракте; типы проверены `tsc --noEmit` | Рантайм-проверка запоздалого выбора/ресайза в реализации адаптера — пакет D (см. ниже) | FIXED (в границах B) |
| R6 — `apply` мог изменить документ в обход владельца истории | `applied` требует `historyRecorded: true`; `apply` получает `HistoryOwner` явным аргументом; без отметки — `unavailable/history-not-recorded`, состояние не меняется, commandId не сжигается | `src/adapter/contract.ts`, `src/adapter/guards.ts`, `tests/adapter-contract.test.mjs` | B-18: отсутствие отметки отклонено, исправленный повтор с тем же commandId применяется | Реальная запись в единственный журнал редактора — обязанность пакета D (см. ниже) | FIXED (в границах B) |
| R7 — `stale-revision` помечался `retryable: false` | Расширен набор retryable-кодов, включая `stale-revision` | `src/adapter/guards.ts`, `tests/adapter-contract.test.mjs` | B-04: `stale.error.retryable === true` | Нет | FIXED |
| R8 — поверхностная неизменяемость снимка | `DeepReadonly<T>` для `PanelSnapshot.project`; `deepFreeze()` в guards для рекурсивной заморозки | `src/adapter/contract.ts`, `src/adapter/guards.ts`, `tests/adapter-contract.test.mjs` | B-19: вложенные массивы/объекты заморожены, мутация бросает `TypeError`, циклы обработаны | Применение `deepFreeze` в реальном `snapshot()` — пакет D (см. ниже) | FIXED (в границах B) |

## Область и срок дедупликации `commandId` (R3)

Гарантия текущего guard (пакет B):

- пространство имён — один экземпляр `createContractGuard` в пределах одной
  `generation`;
- записи сохраняются между `deactivate()/activate()` разных документов,
  поэтому повтор после A → B → A не применяет команду повторно;
- хранятся последние `commandCacheLimit` (по умолчанию 256) успешно
  применённых `commandId` в порядке LRU; попадание обновляет запись;
- запись привязана к канонической подписи команды (тип, документ,
  generation, аргументы) и ревизии результата; при совпадении ревизии
  возвращается сохранённый `applied` без вызова `apply`/владельца истории,
  при иной ревизии — `conflict/stale-revision` без повторного применения;
- `switchGeneration()` (смена поколения/проекта) и `dispose()` завершают
  область гарантии и очищают кэш; вытеснение LRU также завершает хранение
  конкретного `commandId`.

Гарантия будущего Project Core (не пакет B):

- Причина переноса: перезагрузка/смена поколения/новый процесс и
  вытесненный LRU требуют постоянного журнала идемпотентности, которого у
  guard пакета B нет и который не должен подменяться ростом памяти.
- Необходимая гарантия: durable-дедупликация `commandId` в рамках проекта/
  поколения, переживающая `switchGeneration`, перезагрузку и вытеснение
  локального кэша.
- Ответственный будущий компонент: Project Core (хранение/ядро, пакеты H/F
  по графу Alpha 8).
- Критерий последующей проверки: повтор `commandId` после перезагрузки и
  смены поколения не изменяет документ повторно и возвращает согласованный
  результат/типизированный конфликт; отдельный тест персистентности.

## Перенесённые гарантии (пакеты D/Project Core)

- **R4 (пакет D).** Причина: `attach`/`detach` и переходы `detached ↔
  attached ↔ active` — методы `PanelAdapter`, а не guard пакета B;
  `not-attached` возвращается адаптером до присоединения. Гарантия:
  адаптер не активирует документ без `attach`, не принимает операции после
  detach, публикует события жизненного цикла. Ответственный: реализация
  адаптера Щитовой (пакет D). Критерий: тест переходов жизненного цикла
  адаптера и отклонение операций до attach/после detach.
- **R5 (пакет D).** Причина: рантайм-проверка запоздалого выбора/ресайза
  относится к реализации `select`/`resize` адаптера. Гарантия: `select` и
  `resize` проверяют `document.generation` и отклоняют запросы прошлого
  поколения; события несут актуальную generation. Ответственный: пакет D.
  Критерий: тест запоздалого выбора/ресайза после смены поколения.
- **R6 (пакет D).** Причина: фактическую запись в журнал редактора
  выполняет адаптер; guard лишь подтверждает признак и передаёт
  `HistoryOwner`. Гарантия: единственный путь изменения документа —
  `execute`/`undo`/`redo` через существующего владельца истории; второго
  журнала нет. Ответственный: пакет D. Критерий: интеграционный тест, что
  команда меняет модель только через владельца, Undo/Redo работают и
  повторный `commandId` не создаёт вторую запись.
- **R8 (пакет D).** Причина: глубокую заморозку должен применять реальный
  `snapshot()` адаптера. Гарантия: возвращаемый снимок рекурсивно заморожен
  и типизирован `DeepReadonly`. Ответственный: пакет D. Критерий: тест
  невозможности мутации вложенных `devices/wires/customFigures` в снимке
  адаптера.
- **R3 durable-часть (Project Core, пакет H/F).** См. раздел выше.

## Фактические результаты проверок

Окружение: Node.js `v26.14.0` (Node 24 на машине отсутствует, системное
окружение не изменялось), npm через `npm.cmd`.

| Команда | Результат | Примечание |
| --- | --- | --- |
| `node --test tests/adapter-contract.test.mjs` | 20/20 pass, fail 0, exit 0 | Было 11, добавлено 9 регрессионных тестов |
| `npm.cmd test` | 205/205 pass, fail 0, exit 0 | 196 прежних + 9 новых; регрессий нет |
| `node node_modules/typescript/bin/tsc --noEmit` | exit 0, вывод пуст | Включая новые типы контракта |
| `npm.cmd run build` | exit 0, `built in 4.62s` | Предупреждения Rolldown о `use client` в `lucide-react` и отсутствии `DIN_STUDIO_LIBRARY`/CAD-пака — как ранее; `dist/index.html` без строк адаптера (0 вхождений) |
| `git diff --check` | замечание только к сохранённому `docs/reviews/REV-DIN-0023.md:223: new blank line at EOF` (файл ревью не изменялся); к файлам кода/отчёта замечаний нет | Предупреждения Git о LF→CRLF не являются ошибками; рабочие файлы проекта не менялись |
| `uv tool run --from graphifyy graphify extract . --code-only` | граф перезаписан: 2195 узлов, 5316 связей, 3 файла кода переизвлечены | PowerShell пометил stderr-прогресс как NativeCommandError; `graph.json` записан, `graphify-out/` не коммитится |

Проверка `dist/index.html`: `ADAPTER_CONTRACT_VERSION`, `device.add`,
`stale-generation`, `command-id-reused`, `history-not-recorded` — 0 вхождений;
контракт в продуктовую сборку не подключён.

## Ограничения

- Проверки выполнены на Node `v26.14.0`, а не на требуемом Node 24;
  системное окружение не менялось. Требуется повторный прогон на Node 24.
- ID `DIN-0023` остаётся предварительным: локальная база знаний устарела
  (Alpha 6, последний `DIN-0022`), подтверждение ID — DIN-Docs/Codex.
- Адаптер действующего редактора не подключён; `Board.tsx`, `main.tsx`,
  `model.ts`, `session.ts`, `dinproj-integration.ts`, маршрутизация,
  DINPROJ v4, каталог оборудования и Portable не изменялись.
- Независимое ревью нового SHA ещё не выполнено.

## Изменённые файлы

| Путь | Тип изменения | Комментарий |
| --- | --- | --- |
| `src/adapter/contract.ts` | изменён | R2/R4/R5/R6/R8: `DeepReadonly`, `SelectionRequest`, `document` в `ResizeRequest`, generation в событиях, коды ошибок, обязательный `historyRecorded` |
| `src/adapter/guards.ts` | изменён | R1/R2/R3/R4/R6/R7/R8: `snapshotIsCurrent`, канонизация аргументов, LRU-кэш, жизненный цикл, `deepFreeze`, retryable |
| `tests/adapter-contract.test.mjs` | изменён | 20 тестов, регрессии R1–R8 |
| `docs/reports/DIN-0023-followup.md` | добавлен | данный отчёт |
| `docs/reviews/REV-DIN-0023.md` | добавлен (без изменений) | сохранённый исходный отчёт независимого ревью |

## Контроль передачи

- Модель: DeepSeek V4.1 Flash 1214 Free (opencode); сессия
  `ses_d81b3b29affejoB0ZRVMIaxs2D`; ветка `alpha8/adapter-contract-b`;
  проверенный SHA `3e09634154057d5b6ae019c0d8716d372b6f07b9`.
- Новый SHA коммита исправлений передан в итоговом сообщении; push, merge и
  rebase не выполнялись.
- Следующий шаг: повторное независимое ревью нового SHA (R1–R8), затем
  решение владельца о приёмке пакета B.
