# ALPHA8-J2-B-FIX · исправление замечаний независимого ревью

| Поле | Значение |
| --- | --- |
| Задача | `ALPHA8-J2-B-FIX` |
| Ветка | `alpha8/unified-equipment-library-j` |
| База | `ad380a60f3621ed85949448282fd0a6cea50d40e` (отчёт ревью `REV-ALPHA8-J2-B`) |
| Worktree | отдельный worktree задачи (локальный путь не публикуется) |
| Модель | DeepSeek V4.1 Flash (`polza/deepseek/deepseek-v4.1-flash-1017`), платная — выбрана владельцем |
| Статус | READY FOR ACCEPTANCE: замечания 001–011 исправлены, повторное независимое ревью не проводилось |
| Дата | 2026-12-17 |

## 1. Резюме

Оба HIGH-замечания ревью устранены. Rust `verify` больше не паникует на
повреждённом контейнере (REV-J2B-001), распаковка ограничена фактически
прочитанными байтами, а не заявленным размером ZIP-записи (REV-J2B-002).
Строгость `relations.json` выровнена между TS и Rust (REV-J2B-003).
Спецификация приведена в соответствие с реализацией, канонизация сужена до
гарантированной области, `projectRevision` HTML-пути растёт при сохранении,
снимок модели выбирается по паре `modelId@revision`, пустая ревизия больше не
обходит проверку. Повторное независимое ревью задачей не предусмотрено.

Изменения разбиты на четыре коммита: Rust-слой, TS-слой, тесты и векторы,
документация. Отчёт — отдельный коммит после них.

## 2. Замечания и статусы

| ID | Уровень | Кратко | Статус |
| --- | --- | --- | --- |
| REV-J2B-001 | HIGH | panic Rust `verify` на отсутствующей записи | FIXED |
| REV-J2B-002 | HIGH | неограниченная распаковка deflate | FIXED |
| REV-J2B-003 | MEDIUM | `relations.json`: дубли и подмена `from`/`to` | FIXED |
| REV-J2B-004 | MEDIUM | спека заявляет `schemaVersion: 1` | FIXED |
| REV-J2B-005 | LOW | канонические векторы и завышение о числах | FIXED (область сужена) |
| REV-J2B-006 | LOW | `projectRevision: 1` в HTML-пути | FIXED |
| REV-J2B-007 | LOW | снимок выбирается без ревизии | FIXED |
| REV-J2B-008 | LOW | пустая `modelRevision` обходит проверку | FIXED |
| REV-J2B-009 | INFO | ADR-0003 против `modelId@revision` | FIXED |
| REV-J2B-010 | INFO | код ошибки при несовпадении размера | FIXED |
| REV-J2B-011 | INFO | несколько IFC и потеря `features.optional` | FIXED |

## 3. REV-J2B-001 (HIGH) — паника Rust `verify`

**Первопричина.** Манифест валидировался, но отсутствие объявленной записи в
архиве не проверялось: `by_name.get(path).unwrap()` для документа
(`verify.rs:459`) и `relations.json` (`verify.rs:640`).

**Воспроизводимость.** Удаление объявленного документа или `relations.json` из
валидного `.dinproj` давало `called Option::unwrap() on a None value`;
TS отклонял те же файлы штатно.

**Решение.** Все `unwrap`/`expect` на внешних данных заменены контролируемыми
ошибками. Новые коды: `DOCUMENT_REGISTRY_INVALID` (нет объявленного документа)
и `MANIFEST_INVALID` (нет `project.json`/`relations.json`/некорректная запись
манифеста). Пересобраны проверки open/verify/rebuild и recovery-путь Portable:
`din_storage::verify` возвращает `Diagnostic`, паники нет.

**Файлы:** `crates/din-storage/src/verify.rs`.

**Тесты:** `missing_declared_document_is_rejected_without_panic`,
`missing_relations_entry_is_rejected_without_panic`,
`open_corrupted_container_returns_diagnostic`
(`crates/din-storage/tests/dinproj_v3.rs`).

**Результат:** тесты проходят, повреждённый контейнер даёт диагностику, данные
не теряются.

## 4. REV-J2B-002 (HIGH) — неограниченная распаковка deflate

**Первопричина.** Предварительная проверка сравнивала лимит с заявленным
размером из центрального каталога (поле атакующего), `read_to_end`
распаковывал без ограничения, проверка лимита шла после распаковки.

**Воспроизводимость.** ZIP с `method=8`, заявленными 64 Б и сильно сжимаемым
содержимым: Rust распаковывал запись целиком (пик памяти ~1 ГБ).

**Решение.**
- Rust: `DeflateDecoder::take(limit + 1)` — читаются только фактически
  произведённые байты; превышение → `SIZE_MISMATCH`. Для store-записей
  проверяется фактическая длина. Добавлен `UnpackBudget` с суммарным лимитом
  (`MAX_TOTAL_BYTES`), подключён в `verify` и `migrate_v1`.
- TS: `MAX_UNPACKED_BYTES` = 256 МиБ и `account()` в `unpackProjectV3`;
  `archive.read` уже ограничивает выдачу лимитом записи.
- `relations.json` в Rust получил собственный лимит `RELATIONS_BYTES`
  (16 МиБ), совпадающий с TS.

**Файлы:** `crates/din-storage/src/zip.rs`, `verify.rs`, `migrate.rs`,
`lib.rs`; `src/project/container.ts`.

**Тесты:** `declared_size_cannot_bypass_unpack_limit` (1 МиБ при заявленных
64 Б), `valid_deflate_within_limit_is_unpacked`,
`cumulative_budget_stops_oversized_archive`
(Rust), `a lying size header cannot bypass the project byte limit (ZIP bomb)`
(`tests/dinproj.test.mjs`, существующий тест TS-распаковки). Тесты используют
малые данные, опасные архивы в Git не добавлены.

## 5. REV-J2B-003 (MEDIUM) — `relations.json`

**Первопричина.** TS сверял только длину и вхождение `id`; Rust отклонял
дубли, но подмена `from`/`to` при тех же `id` проходила в обеих сторонах.

**Решение.** Сравнение полного набора `(id, kind, from.documentId,
to.documentId)` в TS и Rust. Подмена сторон, пропущенная и лишняя связь →
`RELATIONS_INVALID` в обеих сторонах. Повтор `id` в Rust даёт
`RELATION_INVALID` (код сохранён для совместимости диагностики v2-фикстур),
в TS — `RELATIONS_INVALID`.

**Файлы:** `crates/din-storage/src/verify.rs`, `src/project/container.ts`.

**Тесты:** `matching_building_relations_are_accepted`,
`duplicate_relation_id_is_rejected`, `swapped_relation_ends_are_rejected`,
`missing_building_relation_is_rejected` (Rust); «повтор связи», «подмена
from/to», «пропущенная связь» (`tests/project-v3.test.mjs`).

## 6. REV-J2B-004 (MEDIUM) — спецификация против реализации

**Первопричина.** Спека не обновлена после повышения схемы проектных записей.

**Решение.** `docs/specs/DINPROJ-v3.md`:
- §1: ZIP store или deflate, лимит по фактическим данным;
- §2: независимые версии — контейнер 3, манифест 2, `project.json` 3,
  документы и `relations.json` 1; `manifest.project.schemaVersion = 3`;
  `features` — объект `{required, optional}`;
- §3: `project.json` и `equipment` — `schemaVersion: 3`;
- §3.1–3.3: снимки по `modelId@revision`, правила пустых ревизий;
- §4: полный набор `(id, kind, from, to)`;
- §6: гарантированная область канонизации и известные числовые расхождения;
- §7: таблица лимитов, фактические байты, коды `SIZE_MISMATCH`,
  `DOCUMENT_REGISTRY_INVALID`, `MANIFEST_INVALID`, `RELATIONS_INVALID`,
  `ATTACHMENT_INVALID`.

Код не менялся: он уже использовал версию 3.

**Файлы:** `docs/specs/DINPROJ-v3.md`.

## 7. REV-J2B-005 (LOW) — канонические векторы

**Первопричина.** Векторы покрывали только строки; спека §6 заявляла
идентичность сериализации чисел, что неверно.

**Решение.**
- `tools/dinproj-v3-fixtures.mjs`: 17 векторов значений — Unicode, escape,
  управляющие символы, `true`/`false`/`null`, целые и дробные числа в
  безопасном диапазоне, массивы, вложенные объекты, один объект с разным
  порядком ключей. Отдельный блок `canonicalKnownDivergences` фиксирует
  фактические расхождения `1.0`, `-0.0`, `9007199254740993` с ревизиями обеих
  сторон и не выдаётся за паритет.
- `docs/fixtures/dinproj-v3/expected.json` перегенерирован
  (`node tools/dinproj-v3-fixtures.mjs`, 15 секций).
- Проверки: `canonical_value_vectors_match_ts`,
  `known_numeric_divergences_stay_documented` (Rust) и два TS-теста; последние
  две записи — один объект с разным порядком ключей — обязаны совпасть.

**Область канонизации Rust.** Rust считает `contentRevision` для произвольного
`serde_json::Value` (`stable_stringify` сортирует ключи, строки через
`serde_json::to_string`), но в контейнере используются строки графики и записи
проекта. Полный числовой паритет **не заявляется**: JS нормализует
интегральные float, `-0` и целые больше `2^53` иначе, чем `serde_json`.

**Файлы:** `tools/dinproj-v3-fixtures.mjs`,
`docs/fixtures/dinproj-v3/expected.json`, `tests/dinproj-parity.test.mjs`,
`crates/din-storage/tests/dinproj_v3_parity.rs`.

## 8. REV-J2B-006 (LOW) — `projectRevision` в HTML-пути

**Первопричина.** `packUnifiedDinproj` всегда писал `projectRevision: 1`.

**Решение.** В `src/project/app-file.ts` добавлен `activeProjectRevision`:
первая запись — 1, каждая следующая — +1; при открытии ревизия берётся из
манифеста. `adoptUnifiedProject(equipment, projectId, projectRevision)`
принимает ревизию; оба вызова в `src/main.tsx` обновлены. `resetUnifiedProject`
сбрасывает значение, поэтому новый проект снова начинается с 1.

**Файлы:** `src/project/app-file.ts`, `src/main.tsx`.

**Тест:** «projectRevision растёт при повторном сохранении и переживает
открытие» (`tests/dinproj-integration.test.mjs`): 1 → 2, открытие → 2,
сохранение → 3, сброс → 1.

## 9. REV-J2B-007 / 008 — ревизии и снимки

**Первопричина 007.** `registry.models.find(item => item.modelId === …)`
возвращал первый снимок модели, поэтому при двух ревизиях экземпляр мог
получить характеристики и графику чужой ревизии.

**Первопричина 008.** Условие `if (binding.modelRevision && …)` пропускало
пустую ревизию без снимка.

**Решение.**
- Снимок ищется по `modelId` **и** `revision` в обоих ветках
  `resolveProjectEquipment`.
- Пустая `revision` снимка — `PROJECT_SCHEMA_INVALID` всегда.
- Пустая `modelRevision` допустима только как маркер импорта без каталога и
  только если снимков этой модели в проекте нет; иначе `DANGLING_MODEL_REF`.
  Проверка одинакова в TS (`validateProjectEquipment`) и Rust (`verify`).
- Новая политика зафиксирована в спеке §3.3 и ADR-0003.

**Файлы:** `src/project/equipment.ts`, `crates/din-storage/src/verify.rs`.

**Тесты:** «две ревизии одной модели: каждый экземпляр остаётся на своей
ревизии» (разные размеры, контакты и `graphicsHash`; pack → unpack сохраняет
обе ревизии); «пустая ревизия снимка модели отклоняется»; «пустая ревизия
привязки допустима только без снимка модели»;
`empty_revision_without_snapshot_is_accepted_for_legacy_import`,
`empty_model_revision_with_snapshot_is_rejected`.

**Обязательный сценарий владельца** (две ревизии одной модели, сохранение и
переоткрытие) выполнен на уровне проектного реестра и контейнера: каждая
привязка использует свою ревизию, старая не подменяется. UI-проверка в Portable
EXE не выполнялась — см. §15.

## 10. REV-J2B-009–011

**009.** `docs/adr/adr-0003-dinproj-v3-storage.md`: снимок адресуется парой
`modelId + revision`, несколько ревизий одной модели поддерживаются
одновременно; раздел «отмена» больше не относит это к будущим решениям.
`docs/alpha8/unified-equipment-library.md` §5 описывает фактическое хранение
привязок, снимков и графики.

**010.** Rust `check_digest` и TS `checkRecord` разделяют
`SIZE_MISMATCH` (размер) и `SHA256_MISMATCH` (хеш). Тест «несовпадение размера
записи диагностируется как SIZE_MISMATCH» (`tests/project-v3.test.mjs`).

**011.**
- `parseManifestV3` требует `features.required` и `features.optional` как
  массивы строк, сохраняет `optional` в манифесте без потери. Тест
  «необязательные возможности manifest сохраняются, а не теряются».
- Несколько IFC-вложений отклоняются (`ATTACHMENT_INVALID`) в Rust и TS, а не
  «побеждает последнее». Portable открывает контейнер через тот же `verify`,
  поэтому видит только однозначный IFC. Тесты
  `multiple_ifc_attachments_are_rejected` (Rust) и «несколько IFC-вложений
  отклоняются» (TS).

## 11. Тесты и фактическое количество

| Набор | Было (J2-B) | Стало | Изменение |
| --- | --- | --- | --- |
| `npm test` | 359 | **371** | +12 |
| Rust workspace | 44 | **59** | +15 |
| Portable (`poc/desktop`) | 68 | **68** | 0 |

Пояснение к изменению:
- TS +12: 8 в `tests/project-v3.test.mjs` (relations ×3, `features.optional`,
  `SIZE_MISMATCH`, несколько IFC, пустые ревизии ×2), 1 в
  `tests/dinproj-integration.test.mjs` (`projectRevision`), 1 в
  `tests/equipment-lifecycle-v3.test.mjs` (две ревизии), 2 в
  `tests/dinproj-parity.test.mjs` (векторы значений и расхождения).
- Rust +15: 3 unit-теста распаковки в `zip.rs`, 10 интеграционных в
  `dinproj_v3.rs` (было 9, стало 19), 2 в `dinproj_v3_parity.rs` (было 2,
  стало 4).
- Действующие тесты не удалялись и не ослаблялись; тесты v2 и `fileops`
  не изменились.

## 12. Фактические результаты проверок

| Команда | Результат |
| --- | --- |
| `npm test` | exit 0 — `tests 371, pass 371, fail 0` |
| `npx tsc --noEmit` | exit 0, ошибок нет |
| `cargo test --locked` (workspace) | exit 0 — 12+3+8+19+4+8+4+1, 0 failed |
| `cargo test --manifest-path poc/desktop/src-tauri/Cargo.toml --locked` | exit 0 — 68 passed |
| `node tools/dinproj-v3-fixtures.mjs` | exit 0, `ts-built.dinproj` 4023 Б, 15 секций |
| `cargo test -p din-storage --test dinproj_v3_parity --locked` | ok — 4 passed |
| `node --test tests/dinproj-parity.test.mjs` | exit 0 — 5 passed |
| `node --test tests/project-v3.test.mjs tests/equipment-lifecycle-v3.test.mjs tests/dinproj-integration.test.mjs tests/dinproj-parity.test.mjs` | exit 0 — 52 passed |
| `npm run build` | exit 0 — shell 17 921 715 Б, legacy 17 842 700 Б |
| `docs/screenshots` после браузерного прогона | восстановлены, в Git не изменены |
| `git diff --check` | exit 0, только предупреждения LF→CRLF |

`npm run build` печатает предупреждения rolldown о `"use client"` в
`lucide-react` — это известное поведение сборки, не ошибка задачи.

## 13. HTML и Windows Portable

| Шаг | Результат |
| --- | --- |
| `npm run build` | exit 0; `dist-shell/shell.html` 17 921 715 Б |
| SHA-256 `dist-shell/shell.html` | `2F1CBA8F9A05BD86207C583FC356F4B6C746F5CF194AFBC271B0B0B25826853C` |
| `pwsh -File poc/desktop/build.ps1 -Html .\dist-shell\shell.html` | exit 0, `Verified embedded HTML: 17921715 bytes`, release 3m 01s |
| SHA-256 `poc/desktop/dist/index.html` | совпадает с HTML (побайтовая копия) |
| `pwsh -File poc/desktop/package-portable.ps1` | exit 0, `ARCHIVE_VERIFY=OK version=0.8.0-alpha.8`, 3 записи |
| Portable ZIP | 6 254 694 Б |
| SHA-256 ZIP | `8BAABFD91008E0EBC22EA21D0A22B8E3E498CBE2158C798B8F89ACF5B28F0EDD` |

## 14. Браузерные проверки Edge

`msedge.exe` (headless) + `playwright-core`, сборка
`dist-shell/shell.html` через `file://`, `node tools/shell-smoke.mjs <url>`:

- **31/31 PASS**: загрузка без ошибок страницы, высоты панелей, отсутствие
  горизонтального переполнения на 1366/1920/2560, компактная навигация,
  каталог редактора, смонтированный борд, доки, клавиатурная регулировка,
  фокус, полноэкранный режим, панель проблем, размеры и доступность.
- Прогон перегенерировал `docs/screenshots/*`; изменения откачены, UI в этой
  задаче не менялся.
- 17 интерактивных сценариев проектного уровня (жизненный цикл оборудования,
  сохранение/открытие, переключение щитов, Undo/Redo, масштабирование) в
  браузере отдельным сценарием **не прогонялись** — они покрыты Node-тестами
  `tests/equipment-lifecycle-v3.test.mjs`, `tests/project-v3.test.mjs` и
  вынесены в ручную приёмку J2-C (§16).

## 15. Обмен HTML → Windows Portable → HTML

**NOT TESTED.** Интерактивный EXE в неинтерактивной сессии не запускался:
WebView2 UI и файловые диалоги недоступны. Совпадение SHA-256 HTML и
встроенной копии подтверждено, ZIP собран и проверен (`ARCHIVE_VERIFY=OK`), но
это не заменяет обмен проектом. Проверка перенесена в обязательную ручную
приёмку J2-C.

## 16. Сценарии ручной приёмки J2-C

1. Открыть в Portable EXE проект `.dinproj`, сохранённый в браузере.
2. Сохранить проект в Portable и открыть результат в браузере; сверить
   модули, привязки, снимки и графику.
3. Две ревизии одной модели: убедиться, что каждый экземпляр показывает свои
   размеры, контакты и графику после открытия и повторного сохранения.
4. Повреждённый файл (нет документа, нет `relations.json`, обрезанный ZIP):
   Portable показывает диагностику, не падает и не теряет текущий проект.
5. ZIP-бомба (малый заявленный размер, большое содержимое): отказ без роста
   памяти.
6. Контейнер с двумя IFC-вложениями отклоняется с понятным сообщением.
7. Повторное сохранение повышает `projectRevision` в манифесте.
8. Portable ZIP запускается из папки с кириллическим путём; данные лежат рядом
   с EXE.
9. 17 интерактивных сценариев задачи (перемещение, масштабирование, отрисовка,
   переключение щитов и модулей, Undo/Redo) — без пересчёта ревизий каталога.

## 17. Производительность

Горячие пути не менялись: `contentRevision` каталога считается только при
построении индекса, `getLibraryIndex()` кэширован и на горячем пути читает
число ревизии и O(1)-пробу состава. `resolveProjectEquipment` не вызывается из
отрисовки, перемещения или масштабирования. В этой задаче в него добавлено
только сравнение ревизии снимка.

Микробенчмарк (вне репозитория), 500 привязок, две ревизии одной модели:

| Операция | До | После |
| --- | --- | --- |
| `resolveProjectEquipment`, медиана | 0,316 мс | 0,316 мс |
| `getLibraryIndex()`, 1000 горячих вызовов | — | 1 мс |

Разницы в пределах шума; повторного вычисления ревизий каталога на горячих
операциях нет. Холодная инициализация не оптимизировалась.

## 18. Остаточные ограничения

- Полный числовой паритет `contentRevision` не гарантируется: `1.0`, `-0.0` и
  целые больше `2^53` расходятся и зафиксированы как известные расхождения.
- `projectRevision` HTML-пути — счётчик записей проекта; Rust `rebuild`
  повышает его на единицу. Семантика зафиксирована в спеке §6.
- В контейнере допускается не более одного IFC-вложения; сценарий «несколько
  зданий с IFC одновременно» форматом v3 не поддержан.
- Обмен HTML ↔ Portable и 17 интерактивных сценариев не проверены (§15, §16).
- Совместимость с Node.js 24 проверяется на отдельном этапе релиза.

## 19. Коммиты и состояние

| Коммит | Содержание |
| --- | --- |
| `e6eb283f` | fix(din-storage): panic, распаковка, relations, ревизии, IFC |
| `e55c7e1b` | fix(project): ревизии, relations, лимиты и IFC в DINPROJ v3 |
| `5ec7bd16` | test(dinproj): регрессии 001–011 и канонические векторы |
| `4fde8314` | docs(dinproj): версии схем, лимиты ZIP, ревизии и IFC |
| (этот отчёт) | docs(reports): `ALPHA8-J2-B-FIX` |

`main` не изменялся; push, merge и rebase не выполнялись. Рабочая директория
после коммита отчёта — чистая.

## 20. Модели и расходы

Работа выполнена DeepSeek V4.1 Flash через Polza
(`polza/deepseek/deepseek-v4.1-flash-1017`), платная модель выбрана владельцем.
Бесплатные модели в этой сессии не использовались. Точные расходы Polza в
отчёте не приводятся: локального учёта токенов сессии нет, а выдумывать
значения запрещено. При необходимости сумму показывает панель Polza по ключу
владельца.
