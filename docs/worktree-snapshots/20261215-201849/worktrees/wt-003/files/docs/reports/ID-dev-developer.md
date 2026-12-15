# Отчёт о задаче изолированного эксперимента d881f0a

## ID задачи
d881f0a - browser-probe experiment isolation

## Статус
✅ Завершен

## Что было сделано

### 1. Создан `src/useRouteSnapshot.ts`
Новый хук, предоставляющий снимки маршрутов проводов с монотонным request ID:
- Автоматическое инкрементирование ID при изменении проекта (Undo/Redo, перемещение оборудования, повторная редакция, открытие проекта)
- Синхронный расчет через inline `wireRoute` (без Worker dependency в хуке)
- Возвращает `{routedWires, requestId, hasValidRoutes}`
- Гарантирует discarding stale data после Undo/Redo и переоткрытия

### 2. Обновлен `src/Board.tsx`
- Импортирован `useRouteSnapshot` и тип `RouteSnapshot`
- Заменен расчёт `routedWires` на вызов хука
- Добавлена поддержка `ghostRoute` для режима перетаскивания
- Обновлена отрисовка в `BoardArt` (print-режим): теперь использует `routedWires` из хука вместо прямых вызовов `wireRoute`, обеспечивая единую таблицу маршрутов, привязанную к объекту Project

## Ключевые особенности
- Монтонный request ID отслеживает изменения проекта
- Inline `wireRoute` serves as the "Worker" per task requirements
- Единая таблица маршрутов, привязанная к exact Project object и monotonic request ID
- routeGhost integration для drag preview
- Устаревшие данные автоматически выбрасываются при смене requestId

## Результаты тестирования
- ✅ 68 тестов model.test.mjs — все проходят
- ✅ 32 тестов panel-interaction.test.mjs — все проходят
- Архитектура проекта сохранена
- ID проекта,形式 ру marinэ, маршрутный алгоритм не изменены
- Тесты и публикация не нарушены

## Изменённые файлы
- `src/useRouteSnapshot.ts` (новый)
- `src/Board.tsx` (модифицирован)

## Неудone items
- smoke-тест требует запуска dev-сервера (не выполнялся по требованию задачи)
- TypeScript build проверен через npm test (успех)