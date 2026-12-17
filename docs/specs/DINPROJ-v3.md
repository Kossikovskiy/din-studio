# Спецификация контейнера DINPROJ v3 (проект, Alpha 8)

Статус: **предложено** (реализовано в ветке `alpha8/unified-equipment-library-j`,
задача `ALPHA8-J2-B`). Эталон сборки — `src/project/container.ts`; строгая
проверка — `crates/din-storage`. Прежние контракты (JSON v1–v4, DINPROJ v1,
прежний v2) не поддерживаются и не называются «той же версией»
(`ADR-0002`).

## 1. Общая структура

Контейнер — ZIP-архив без сжатия (store), имена записей в UTF-8 с флагом
`0x0800`. Обязательные записи:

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

```jsonc
{
  "schema": "din-studio-dinproj-manifest",
  "format": "din-studio-dinproj",
  "version": 3,
  "manifestVersion": 2,
  "projectId": "<slug>",
  "projectRevision": 1,
  "createdAt": "2026-12-17T00:00:00.000Z",
  "generator": "din-studio/alpha-8",
  "features": ["core/documents-v3", "core/project-registry-v1", ...],
  "project": { "path": "project.json", "schemaVersion": 1, "sha256": "<64 hex>", "size": 1234 },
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
`documentId` существует в `project.json.modules`; сумма записей не превышает
лимиты; неизвестные поля и записи отклоняются, если не объявлены `features`.
Повреждённые и неподдерживаемые данные (`version != 3`,
`manifestVersion != 2`) отклоняются с диагностикой.

## 3. `project.json` (schemaVersion 1)

```jsonc
{
  "schema": "din-studio-project",
  "schemaVersion": 1,
  "projectId": "fixture-j2b",
  "name": "Проект",
  "modules": [
    { "documentId": "building-1", "kind": "building", "name": "Здание", "buildingId": null },
    { "documentId": "board-main", "kind": "board", "name": "Щит", "buildingId": "building-1" }
  ],
  "library": { "format": "din-studio-library", "version": 3, "revision": "<16 hex>" },
  "equipment": {
    "schema": "din-studio-project-equipment",
    "schemaVersion": 1,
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

`instanceId` уникален внутри документа. `modelRevision` обязан совпадать с
ревизией снимка в `models`. Размещение (`x`, `y`, `label`, слой) остаётся в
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

Множество связей обязано точно совпадать с связями, выводимыми из `modules`.
Любое расхождение — ошибка `RELATIONS_INVALID`, а не предупреждение.

## 5. Документы

- Щит: `{ schema: "dinproj.board", schemaVersion: 1, documentId, projectId,
  project: { format, version, devices, wires, customFigures, … }, extensions }`.
  Размещение и провода — авторитетные только здесь.
- Здание: `{ schema: "dinproj.building", schemaVersion: 1, documentId, projectId,
  title, storeys, extensions }`.

## 6. Ревизии и идентификаторы

- `contentRevision(value)` — каноническая JSON-форма (ключи сортируются,
  `undefined` опускается) и два независимых FNV-1a (16 hex). Один и тот же
  объект даёт одну ревизию в TS и Rust; строки Unicode и числа
  сериализуются одинаково.
- `revision: number` записи библиотеки — счётчик патчей, не хеш.
- `projectRevision` повышается ровно на единицу при пересборке и обязан
  совпадать с ожидаемым при записи.

## 7. Пределы и отказ

Лимиты на число записей, суммарный размер, размер IFC и длину имени
вложения. Повреждённый ZIP, неверные флаги, пути с `..` или обратными
слешами, ZIP64, шифрование, несовпадение SHA-256, отсутствие записи,
неизвестная схема и неподдерживаемая версия — фатальная диагностика без
частичного открытия.

## 8. Ограничения

Спецификация описывает хранение, не электрическую безопасность. Геометрия и
снимки не подтверждают нормативные расчёты. Совместимость с прежними
контрактами не гарантируется (`ADR-0002`).
