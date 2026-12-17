# ALPHA8-J — единая библиотека оборудования

Статус: архитектурная основа Alpha 8. Не новый каталог и не переписывание
редактора. Единственный источник данных остаётся прежним:
`src/equipment-library.json` (44 рабочие модели + 29 архивных) и
`src/terminal-catalog.json` (926 записей, из них 368 пригодных к отрисовке),
плюс сгенерированные схематические модели клемм. Новый слой
`src/library/` строит канонические сущности **поверх** работающего каталога
`src/model.ts`; второй независимый каталог не создаётся.

## 1. Что реализовано

| Файл | Роль |
| --- | --- |
| `src/library/types.ts` | Контракт: сущности, 8 representation-видов, экземпляр, снимок, исправления |
| `src/library/unified-library.ts` | Индекс библиотеки, разрешение ссылок, экземпляры, подтверждённые исправления |
| `src/library/index.ts` | Публичная точка входа для модулей приложения |
| `tests/unified-library.test.mjs` | 8 отдельных тестов общей библиотеки |
| `docs/fixtures/unified-library/instances.sample.json` | Переносимый снимок: два щита → одна модель |

Редактор Щитовой не изменён: `model.ts`, `main.tsx`, `Board.tsx`,
`TerminalEditor.tsx`, `shell/App.tsx` и контракт адаптера продолжают
использовать прежний `catalog`/`getModel`. Новые модули импортируют
`src/library/index.ts` и получают тот же набор ID, габаритов, контактов и SVG.

## 2. Инвентаризация мест использования каталога

| Место | Использование | Изменения |
| --- | --- | --- |
| `src/model.ts:1-2,127-190,277-330,958` | импорт JSON, сборка `catalog`, `catalogById`, legacy-совместимость, кастомные фигуры и CAD-оверлеи, варианты | нет |
| `src/main.tsx:11,1220-1225,1397-1400` | фильтры каталога, группировка, drag-and-drop, добавление в щит | нет |
| `src/TerminalEditor.tsx:2,25` | выбор производителя/серии, сборки клемм, аксессуары | нет |
| `src/Board.tsx:3`, `src/TerminalContactEditor.tsx:4` | `getModel`/`deviceModel` для отрисовки, контактов и проводов | нет |
| `src/shell/App.tsx:21,60` | кандидаты оборудования оболочки Alpha 8 | нет |
| `src/adapter/contract.ts:363`, `src/panel/editor-bridge.ts:17` | контракт `CatalogReader` и UI-слот каталога | нет |
| `src/routing.worker.ts:14`, `src/routeWorkerSession.ts:86` | передача текста каталога в worker трассировки | нет |
| `tests/model.test.mjs`, `tests/panel-catalog.test.mjs`, terminal-тесты | регрессионная проверка поведения редактора | нет |

## 3. Схема структуры данных

Единая запись `LibraryRecord` (стабильный `id`, `version: 1`, `revision`):

| Сущность | Поля | Источник в старом каталоге |
| --- | --- | --- |
| Производитель | `manufacturer: {id,name}` | `catalogBrand(model)` (канонические имена) |
| Серия | `series: {id,name}` | `model.series`, иначе «Без серии» |
| Категория | `category: {id,name}`, `type: {id,name}` | `model.category` и `catalogType(model)` |
| Модель оборудования | `id`, `name`, `code`, `variants`, `familyId`, `status` | `Model.id/name/code`, `equipmentVariants` |
| Экземпляр в проекте | `EquipmentInstance`: `instanceId`, `modelId`, `modelRevision`, `libraryRevision`, `overrides`, `snapshot` | `Device.id/model/x/y/label/notes/frame/bus/cross/terminalExtras/terminalPorts/mountId` |
| Технические характеристики | `technical.parameters`, `technical.attributes`, `technical.extra` | `parameters`, `attributes`, `basic` |
| Монтажные характеристики | `mounting.width/height/prefix/graphic/din/artwork` | те же поля `Model`; мм, без выдуманных размеров |
| Электрические контакты | `contacts[{id,name,side,x,y,role,maxSection}]` | `Model.contacts`, ID контактов сохраняются |
| Графические представления | `representations[]` (8 видов) | `artwork.image` → `panel-mount`; `contacts` → `contact`; остальные помечены как непредоставленные |
| Данные спецификации | `bom{sku,label,category,manufacturerId,seriesId,unit,compatibleSku}` | `code`, `name`, `category`, `terminalProduct().compatible` |
| Источники | `sources[{kind,title,url,license}]` | `source`, `attributes['Источник размеров']`, `attributes['Права визуала']` |

Representation-виды: `panel-mount`, `ugo`, `building-plan`, `model-3d`,
`single-line`, `multi-line`, `contact`, `bom`. У каждого изделия перечислены
все 8 видов; непредоставленные имеют `available:false` и причину. Отсутствие
`ugo`/3D/схем **не препятствует** использованию `panel-mount`, `contact` и `bom`
в поддерживаемых модулях Alpha 8.

Версионирование: `LibraryIndex.revision = alpha8-j.1`, `version: 1` у индекса и
каждой записи, `revision` записи увеличивается только подтверждённым исправлением.
Расширение идёт через открытые `technical.attributes`, `technical.extra` и
новые representation-виды без миграции старых проектов.

## 4. Миграция и совместимость

Количество записей до и после миграции (измерено тестом `unified-library`):

| Источник | До | После |
| --- | --- | --- |
| Рабочие модели `equipment-library.models` | 44 | 44 (`status: current`) |
| Архивные модели `legacyModels` | 29 | 29 (`status: legacy`) |
| Сгенерированные модели клемм (342 terminal + 21 plate + 5 stop) | 368 | 368 (`status: generated`) |
| **Итого** | **441** | **441** |

Сохранены: все ID (`glaydino-*` распознаётся как `visio-*`), названия и артикулы,
габариты, контакты и их координаты, SVG (побайтово), аксессуары и связи
совместимости, наследование вариантов по `familyId`/источнику. Тест сверяет
каждую исходную запись с её копией в индексе. Дубликаты **не удалялись**:
артикул `ZB-ST-2.5-0` встречается у двух архивных записей
(`visio-1-5648` 5.221×5.021 мм и `visio-1-4218` 5.242×10.042 мм); обе
сохранены, решение о совместимости — за AUD-0003.

## 5. Интеграция с Project Core и DINPROJ

- Проект хранит только `EquipmentInstance`: `modelId`, `modelVersion`,
  `modelRevision`, `libraryRevision`, параметры экземпляра и компактный
  `snapshot` (имя, артикул, категория, габариты). Полный каталог в проект
  не копируется: нет ни одного поля `artwork`/`contacts` в снимке (проверяется
  тестом фикстуры).
- Один `LibraryIndex` используется всеми зданиями, щитами и модулями:
  экземпляры из разных щитов ссылаются на один и тот же объект записи,
  сохраняя свои `x/y/label/layerId/frame/bus/cross/terminalPorts`.
- Переносимость: `serializeInstance`/`readInstance` дают JSON-совместимый
  формат; автономное открытие работает без библиотеки за счёт `snapshot`.
- Обращение с отсутствующими и изменившимися записями (`resolveInstance`):
  - `resolved` — ревизия совпала;
  - `changed` — запись найдена, ревизия другая: используются текущие
    характеристики, параметры проекта сохранены, выдаётся предупреждение;
  - `missing` + политика `placeholder` — заглушка с тем же ID и снимком;
  - `missing` + `snapshot` — только снимок проекта без подмены модели;
  - `missing` + `reject` — явный отказ без молчаливой замены.

Это контракт Alpha 8; реализация записи instances в конкретный DINPROJ v2
и Rust Project Core остаётся за следующим пакетом (см. ограничения).

## 6. Механизм исправлений AUD-0003

`applyConfirmedPatches(index, patches)` применяет **только** записи с
`verified: true`, непустыми `reason` и `source`, существующим `modelId` и
поддерживаемым путём изменения. Остальные возвращаются в `pending` и не
изменяют индекс. Повтор того же `id` игнорируется; ревизия записи и
`appliedPatches` фиксируются. Допустимые пути: `name`, `code`, `category`,
`technical.parameters`, `technical.attributes.<ключ>`, `mounting.width`,
`mounting.height`, `contacts`, `sources`. Габариты и контакты меняются только
подтверждённой записью с источником; гипотетические SKU не создаются.

Тест проверяет, что неподтверждённое исправление уходит в `pending`, а
подтверждённое меняет только целевую запись и повышает её ревизию; базовый
индекс при этом не мутирует.

## 7. Ограничения и открытые замечания

- 3D, УГО, план здания, одно- и многолинейные схемы в Alpha 8 не реализованы:
  объявлены как representation-виды с `available:false`.
- Библиотека не записывается в DINPROJ v2 и не переносится в Rust: это
  следующий шаг после решения владельца по Project Core. Текущие проекты
  продолжают использовать прежние поля `Device.model` и JSON v4/v1–v3.
- Дубликаты каталога и спорные технические характеристики не исправлялись —
  ожидают подтверждённых результатов AUD-0003.
- Визуальные representation-виды не проверялись в браузере: новый слой не
  подключён к UI, интерфейс Щитовой не переделывался.

## 8. Сценарий ручной приёмки

1. Открыть старый проект с `visio-*` и `glaydino-*` ID — оба разрешаются.
2. Добавить оборудование в щит из каталога, переместить, удалить — поведение Щитовой
   не изменилось (проверяется регрессионными тестами).
3. Создать два щита с одним и тем же `modelId` — `resolveInstance` возвращает
   одну запись и разные `overrides`.
4. Удалить запись из индекса в тестовой копии — получить `missing` с заглушкой
   и без падения редактора.
5. Применить подтверждённое исправление AUD-0003 — ревизия записи растёт,
   неподтверждённые остаются в `pending`.
6. Выполнить `npm test` и `npm run build`, развернуть Windows Portable и
   открыть `docs/fixtures/dinproj-v2/editor-sample.dinproj`.

## 9. Результаты проверки

Фактические команды и вывод фиксируются в
`docs/reports/ALPHA8-J-developer.md` после прогона (тесты, сборка, Portable).
