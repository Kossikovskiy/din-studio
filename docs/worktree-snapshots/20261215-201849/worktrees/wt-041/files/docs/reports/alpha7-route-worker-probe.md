# Alpha 7 · route-worker-probe (Node worker_threads)

Исследование Alpha 7 пункт 19: воспроизводимый эксперимент на Node `worker_threads` с точным исходным `src/model.ts`.

## Шапка

| Пункт | Значение |
| --- | --- |
| ID | `alpha7-route-worker-probe` |
| Дата | 2026-12-15 |
| Модель | Flint 1.1 Free |
| Ветка | `alpha7-route-worker-probe` |
| HEAD | `8e6670915e845aa11f722ecbacc345ed54e01f2e` (инструмент `tools/route-worker-probe.mjs` уже присутствует в истории ветки) |

## Назначение

- Запись только `tools/route-worker-probe.mjs`, без изменений `src/` и `src/UI`.
- Модель грузится штатным `stripTypeScriptTypes` loader тестов (как `tests/*.test.mjs`): `src/model.ts` читается, импорты JSON заменяются инлайн-константой, типы срезаются, модуль импортируется через `data:` URL.
- Вход: пользовательский аргумент — путь к синтетическому JSON (проект v4: 2 устройства, 2 провода; провод `w2` имеет ручную точку `waypoints: [{x:200,y:100}]`).
- Проект сериализуется (`JSON.stringify(project)` после `parseProject` в основном процессе) и передаётся в worker; worker восстанавливает его через `m.parseProject` и считает маршруты существующим `wireRoute`.
- В основном процессе каждый `Point[]` сравнивается с синхронным oracle (маршруты, посчитанные в основном процессе через `wireRoute`).
- Замерены тики таймера (`setInterval` с периодом 1 мс + `performance.now`) на время расчёта: oracle в основном процессе, расчёт в worker и round-trip до ответа worker.
- Ручные точки сохраняются: `waypoints` входного провода равны `waypoints` восстановленного провода в worker, и маркерная точка присутствует в маршруте провода `w2`.
- Один файл с `isMainThread`: main и worker выполняют один и тот же `tools/route-worker-probe.mjs`. Worker — из `node:worker_threads`. Новых зависимостей нет.

## Синтетический JSON (внешний вход)

Содержимое синтетического проекта (2 устройства, 2 провода; провод `w2` с ручной точкой):

```json
{
  "format": "panel-workbench",
  "version": 4,
  "title": "Синтетический щит",
  "customFigures": [],
  "layers": [
    { "id": "base", "name": "Основный", "hidden": false, "locked": false, "exclude": false },
    { "id": "din-wires", "name": "Провода", "hidden": false, "locked": false, "exclude": false }
  ],
  "guides": [],
  "devices": [
    { "id": "d1", "model": "visio-1-8184", "label": "D1", "notes": "проект синтетический", "x": 100, "y": 50 },
    { "id": "d2", "model": "visio-1-8414", "label": "D2", "notes": "проект синтетический", "x": 300, "y": 150 }
  ],
  "wires": [
    { "id": "w1", "from": { "device": "d1", "side": "bottom", "pole": 1 }, "to": { "device": "d2", "side": "top", "pole": 0 }, "color": "#6651df", "section": 1.5, "avoidObstacles": true },
    { "id": "w2", "from": { "device": "d1", "side": "top", "pole": 0 }, "to": { "device": "d2", "side": "bottom", "pole": 0 }, "color": "#2568cc", "section": 1.5, "waypoints": [ { "x": 200, "y": 100 } ] }
  ]
}
```

## Результат прогона (один запуск)

Команда: `node tools/route-worker-probe.mjs <path-to-synthetic-project.json>`

Вывод (сокращён; `inputPath` заменён на `<synthetic-project.json>`):

```json
{
  "inputPath": "<synthetic-project.json>",
  "node": "v26.14.0",
  "purpose": "Alpha 7 пункт 19: worker_threads + wireRoute oracle",
  "project": { "devices": 2, "wires": 2 },
  "wires": [
    { "id": "w1", "routeMatch": true, "oraclePoints": 5, "workerPoints": 5, "manualPointsPreserved": true, "manualPointsInRoute": true },
    { "id": "w2", "routeMatch": true, "oraclePoints": 7, "workerPoints": 7, "manualPointsPreserved": true, "manualPointsInRoute": true }
  ],
  "timings": {
    "oracle": { "ticks": 0, "elapsedMs": 4.086599999999976 },
    "worker": { "ticks": 0, "elapsedMs": 12.73940000000016 },
    "roundTrip": { "ticks": 58, "elapsedMs": 824.7336 }
  },
  "ok": true
}
```

Итог: `ok: true`. Для каждого провода `routeMatch: true` (worker и синхронный oracle дают одинаковые `Point[]`: у `w1` 5 точек, у `w2` 7 точек). `manualPointsPreserved: true` для обоих проводов (waypoints входного провода равны waypoints восстановленного провода в worker), для `w2` `manualPointsInRoute: true` (ручная точка `{x:200,y:100}` присутствует в маршруте `w2`).

## Проверки

| Команда | Результат |
| --- | --- |
| `node --check tools/route-worker-probe.mjs` | exit 0, синтаксис корректен |
| `node tools/route-worker-probe.mjs` (без аргумента) | exit 1, вывод `Usage: node tools/route-worker-probe.mjs <path-to-synthetic-project.json>` |
| `node --test tests/model.test.mjs` | 68 tests, 68 pass, 0 fail |
| `node --test "tests/**/*.test.mjs"` | 185 tests, 185 pass, 0 fail |
| `npm run build` | не выполнен (npm недоступен в окружении) |

Примечание: `npm test` и `npm run build` не запускались — в окружении недоступен npm (ограничение политики выполнения PowerShell). Тесты запускались эквивалентными командами через `node --test` с теми же glob-паттернами, что и в `package.json`. Сборку (tsc + vite build) выполнить не удалось; изменений в TypeScript-коде не было, только новый инструмент `tools/route-worker-probe.mjs` и отчёт.

## Тайминги (измерения)

- `oracle` (синхронный расчёт маршрутов в основном процессе через `wireRoute`): ticks 0, elapsedMs ≈ 4.09. Тики 0 — синхронный код блокирует event loop, поэтому интервал не успевает сработать.
- `worker` (восстановление проекта в worker через `parseProject` + расчёт маршрутов в worker через `wireRoute`): ticks 0, elapsedMs ≈ 12.74. Тики 0 — расчёт в worker синхронный.
- `roundTrip` (от `worker.postMessage(serialized)` до ответа worker): ticks 58, elapsedMs ≈ 824.73. Тики > 0 — здесь есть асинхронная часть (запуск worker, загрузка модели в worker).

## Ручные точки

Провод `w2` в синтетическом JSON имеет `waypoints: [{x:200,y:100}]`. После сериализации проекта и восстановления в worker:
- `waypoints` провода `w2` сохранены (`manualPointsPreserved: true`);
- точка `{x:200,y:100}` присутствует в маршруте `w2` (`manualPointsInRoute: true`).

## Ограничения

- Окружение отработало на Node v26.14.0 (в репозитории ожидается Node 24); результат node в выводе прогона фиксирован как `v26.14.0`.
- Тики таймера — фактическое число срабатываний `setInterval(..., 1)` за измеренный интервал; в этой среде период получался ~15 мс, поэтому накопленные тики не равны elapsedMs/1.
- Никаких изменений в `src/`, `src/UI`, других worktree и зависимостей не было. Commit и push не выполнялись (по условию задачи).
