# Синтетические контейнеры DINPROJ v2

Фикстуры пакета F. Не содержат пользовательских проектов, имен и данных
пилота; все идентификаторы — фиктивные (`proj-fixture-*`, `board-*`, `dev-*`).
Формат описан в [DINPROJ-v2.md](../../specs/DINPROJ-v2.md). ZIP записан
детерминированно (method `store`, фиксированные время и порядок записей).

Пересборка: `node tools/dinproj-v2-fixtures.mjs`.
Проверка: `node tools/dinproj-v2-verify.mjs <имя>.dinproj` и `npm test`.

| Файл | Ожидание | Что проверяет |
| --- | --- | --- |
| `empty.dinproj` | принять, 0 документов | пустой проект не получает фиктивное здание |
| `board-single.dinproj` | принять, 1 документ | один щит, `customFigures`, неизвестное поле в `extensions` сохраняются |
| `boards-shared-local-id.dinproj` | принять, 2 документа | одинаковые `dev-1` в разных щитах и связь между ними — норма |
| `buildings-two.dinproj` | принять, 4 документа | два здания и документы точек; ID точек ограничены документом |
| `with-ifc.dinproj` | принять, 1 вложение | IFC-байты с SHA-256, `originalName` — только метаданные |
| `missing-catalog-model.dinproj` | принять с `CATALOG_MODEL_MISSING` | изделие не удаляется и не подменяется |
| `unknown-version.dinproj` | `VERSION_UNSUPPORTED` | версия `3` неизвестна |
| `unknown-capability.dinproj` | `CAPABILITY_UNSUPPORTED` | неизвестная обязательная возможность |
| `corrupt-archive.dinproj` | `ARCHIVE_INVALID` | обрезан EOCD |
| `conflicting-paths.dinproj` | `PATH_CONFLICT` | `assets/Note.svg` и `assets/note.svg` |
| `duplicate-ids.dinproj` | `DOCUMENT_ID_DUPLICATE` | два документа с одним `documentId` |
| `decoy-project-json.dinproj` | `UNDECLARED_ENTRY`; читатель v1 — отказ по версии | старый читатель не открывает часть многодокументного проекта даже с корневым `project.json` |

Проверка фикстур — референсная, не код приложения. Реализация чтения/записи v2
в Rust (пакет H) должна воспроизвести те же коды диагностики и порядок проверок.
