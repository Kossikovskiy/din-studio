# Спецификация контейнера DINPROJ v3 (проект, Alpha 8)

Статус: **предложено** (реализовано в ветке `alpha8/unified-equipment-library-j`,
задача `ALPHA8-J2-B`). Эталон сборки — `src/project/container.ts`; строгая
проверка — `crates/din-storage`. Прежние контракты (JSON v1–v4, DINPROJ v1,
прежний v2) не поддерживаются и не называются «той же версией»
(`ADR-0002`).

## 1. Общая структура

Контейнер — ZIP-архив (store или deflate); имена записей в UTF-8 с флагом
`0x0800`. Распаковка ограничена фактическим объёмом данных, а не заявленным
размером записи. Обязательные записи:

| Путь | Содержимое |
| --- | --- |
| `manifest.json` | манифест v2: версии, реестр документов, вложения, связи, `project.json` |
| `project.json` | проект: модули, библиотека, реестр оборудования |
| `relations.json` | связи принадлежности зданий |
| `documents/boards/<id>/document.json` | документ щита: размещение и провода |
| `documents/buildings/<id>/document.json` | документ здания |

Допустимые каталоги записей: `architecture`, `buildings`, `electrical`,
`panels`, `catalog`, `assets`, `documents`. Записи вне списка отклоняются.
Вложения: `architecture/model.ifc` (проектное) или
`buildings/<buildingId>/model.ifc` (модель здания). Каждый IFC-путь обязан
соответствовать своему `documentId`, если он указан.

## 2. `manifest.json` (manifestVersion 2)

Версии независимы: контейнер `version` 3, манифест `manifestVersion` 2,
`project.json` — `schemaVersion` 3, документы модулей и `relations.json` —
`schemaVersion` 1.

```jsonc
{
  "schema": "dinproj.manifest",
  "format": "din-studio-dinproj",
  "version": 3,
  "manifestVersion": 2,
  "projectId": "<slug>",
  "projectRevision": 1,
  "createdAt": "2026-12-17T00:00:00.000Z",
  "generator": "din-studio/alpha-8",
  "features": {
    "required": ["core/documents-v3", "core/project-equipment-v1", "…"],
    "optional": []
  },
  "project": { "path": "project.json", "schemaVersion": 3, "sha256": "<64 hex>", "size": 1234 },
  "documents": [
    { "id": "board-a", "kind": "board", "schemaVersion": 1,
      "path": "documents/boards/board-a/document.json", "sha256": "<64 hex>", "size": 2345 }
  ],
  "relations": { "path": "relations.json", "schemaVersion": 1, "sha256": "<64 hex>", "size": 292 },
  "attachments": [
    { "path": "buildings/building-1/model.ifc", "kind": "ifc", "documentId": "building-1",
      "sha256": "<64 hex>", "size": 1024, "originalName": "дом.ifc" }
  ]
}
```

Проверки: SHA-256 и размер каждой записи совпадают с фактическими байтами;
`projectId` соответствует шаблону; документы не повторяются; каждый
`documentId` существует в `project.json.modules`; неизвестные обязательные
возможности из `features.required` отклоняются (`CAPABILITY_UNSUPPORTED`), а
`features.optional` сохраняются без потери; сумма распакованных записей не
превышает лимиты; неизвестные записи архива отклоняются, если не объявлены;
допускается не более одного IFC-вложения (`ATTACHMENT_INVALID`), поэтому
выбор IFC однозначен. Повреждённые и неподдерживаемые данные (`version != 3`,
`manifestVersion != 2`) отклоняются с диагностикой.

## 3. `project.json` (schemaVersion 3)

```jsonc
{
  "schema": "din-studio-project",
  "schemaVersion": 3,
  "projectId": "fixture-j2b",
  "name": "Проект",
  "modules": [
    { "documentId": "building-1", "kind": "building", "name": "Здание", "buildingId": null },
    { "documentId": "board-main", "kind": "board", "name": "Щит", "buildingId": "building-1" }
  ],
  "library": { "format": "din-studio-library", "version": 3, "revision": "<16 hex>" },
  "equipment": {
    "schema": "din-studio-project-equipment",
    "schemaVersion": 3,
    "models": [ /* снимки */ ],
    "graphics": [ /* ресурсы */ ],
    "instances": [ /* привязки */ ]
  },
  "metadata": { "electrical": { /* … */ } }
}
```

- `modules` — единственный перечень документов проекта; принадлежность щита
  зданию выражается `buildingId` и порождает связь
  `building-board:<buildingId>:<documentId>`.
- `library.revision` — ревизия содержимого каталога в момент сборки
  (runtime-токен не сохраняется); версия контракта библиотеки — отдельное поле.
- `metadata` содержит доменно-независимые данные (например, электрику);
  размещение экземпляров в нём не дублируется.

### 3.1. Снимок модели

```jsonc
{
  "modelId": "dkc-dkidr-1-5",
  "revision": "337253243e2ef0b0",       // contentRevision записи библиотеки
  "libraryVersion": 3,
  "status": "current",                  // current | legacy | custom | embedded | generated
  "name": "…", "code": "…", "category": "…", "manufacturer": "…", "series": "…", "type": "…",
  "width": 18, "height": 60, "prefix": "X", "graphic": true, "din": false,
  "contacts": [ { "side": "top", "pole": 0, "x": 1, "y": 2 } ],
  "artwork": { "x": 0, "y": 0, "width": 18, "height": 60, "graphicsHash": "<16 hex>" },
  "attributes": { }, "parameters": { }, "source": "…",
  "snapPoints": [ ], "snapLines": [ ]
}
```

Поле `code` обязательно и имеет тип строки. Пустая строка означает отсутствие
артикула. При сохранении и пересборке она остаётся пустой.

### 3.2. Ресурс графики

```jsonc
{ "hash": "<16 hex>", "mime": "image/svg+xml", "data": "<data:image/…;base64,…>" }
```

Хеш — `contentRevision` содержимого изображения; одинаковые изображения не
дублируются. Снимки ссылаются на ресурс только через `artwork.graphicsHash`.

### 3.3. Привязка экземпляра

```jsonc
{ "instanceId": "dev-1", "documentId": "board-main", "modelId": "dkc-dkidr-1-5",
  "modelRevision": "337253243e2ef0b0", "libraryVersion": 3 }
```

`instanceId` уникален внутри документа. Снимки хранятся по паре
`modelId@revision`; в проекте допустимо несколько ревизий одной модели —
каждый экземпляр ссылается на свою, и старая ревизия не подменяется новой.
`revision` снимка не может быть пустой. `modelRevision` привязки обязан
совпадать с ревизией снимка; пустое значение допустимо только как маркер
импорта без каталога и только если снимков этой модели в проекте нет
(`DANGLING_MODEL_REF` иначе). Размещение (`x`, `y`, `label`, слой) остаётся в
документе щита и в реестре не повторяется.

## 4. `relations.json` (schemaVersion 1)

```jsonc
{
  "schema": "dinproj.relations",
  "schemaVersion": 1,
  "relations": [
    { "id": "building-board:building-1:board-main", "kind": "building-board",
      "from": { "documentId": "building-1" }, "to": { "documentId": "board-main" } }
  ]
}
```

Множество связей обязано точно совпадать с связями, выводимыми из `modules`,
по полному набору `(id, kind, from.documentId, to.documentId)`. Повтор `id`,
подмена `from`/`to` при тех же `id`, пропущенная или лишняя связь — ошибка
`RELATIONS_INVALID`, а не предупреждение.

## 5. Документы

- Щит: `{ schema: "dinproj.board", schemaVersion: 1, documentId, projectId,
  project: { format, version, devices, wires, customFigures, … }, extensions }`.
  Размещение и провода — авторитетные только здесь.
- Здание: `{ schema: "dinproj.building", schemaVersion: 1, documentId, projectId,
  title, storeys, extensions }`.

## 6. Ревизии и идентификаторы

- `contentRevision(value)` — каноническая JSON-форма (ключи объектов
  сортируются, `undefined` опускается, массивы сохраняют порядок) и два
  независимых FNV-1a по UTF-16-единицам текста (16 hex). Одинаковый объект
  даёт одну ревизию в TS и Rust.
- Гарантированный паритет TS↔Rust: строки (включая Unicode, escape-последо-
  вательности и управляющие символы), `true`/`false`/`null`, массивы,
  вложенные объекты, целые в безопасном диапазоне (`±(2^53−1)`) и числа,
  которые обе стороны сериализуют одинаково (`17.5`, `0.5`, `1e21`).
  Паритет проверяется общими векторами `canonicalJson` в
  `docs/fixtures/dinproj-v3/expected.json`.
- Известные числовые расхождения документированы и **не** считаются
  паритетом (`canonicalKnownDivergences`): `1.0` → TS `"1"`, Rust `"1.0"`;
  `-0.0` → TS `"0"`, Rust `"-0.0"`; целые больше `2^53−1` TS округляет, Rust
  сохраняет точно. Предметные данные проекта (мм, габариты, контакты) в эти
  случаи не попадают; полный числовой паритет не заявляется.
- `revision: number` записи библиотеки — счётчик патчей, не хеш.
- `projectRevision` начинается с 1, повышается при каждой записи проекта и
  сохраняется при открытии; пересборка в Rust повышает её ровно на единицу.

## 7. Пределы и отказ

Лимиты заданы в `src/project/container.ts` и `crates/din-storage`, совпадают
по значениям:

| Ограничение | Значение |
| --- | --- |
| Записей в архиве | 2000 |
| Имя записи | 512 байт (UTF-8) |
| Архив целиком | 200 МиБ |
| Суммарно распаковано | 256 МиБ (бюджет по фактическим байтам) |
| `manifest.json` | 1 МиБ |
| `project.json` | 150 МиБ |
| Документ модуля | 64 МиБ |
| `relations.json` | 16 МиБ |
| IFC-вложение | 64 МиБ |
| IFC-вложений | не более одного |

Распаковка ограничивается фактически прочитанными байтами (чтение прерывается
после `limit + 1`), заявленный размер ZIP-записи не считается доверенным;
суммарный бюджет также считается по фактическим данным. Повреждённый ZIP,
неверные флаги, пути с `..` или обратными слешами, ZIP64, шифрование,
несовпадение SHA-256 (`SHA256_MISMATCH`) или размера (`SIZE_MISMATCH`),
отсутствие объявленной записи (`DOCUMENT_REGISTRY_INVALID`,
`MANIFEST_INVALID`), неизвестная схема, неподдерживаемая версия
(`VERSION_UNSUPPORTED`) и нарушение связей (`RELATIONS_INVALID`) —
фатальная диагностика без частичного открытия и без потери данных.

## 8. Ограничения

Спецификация описывает хранение, не электрическую безопасность. Геометрия и
снимки не подтверждают нормативные расчёты. Совместимость с прежними
контрактами не гарантируется (`ADR-0002`).
