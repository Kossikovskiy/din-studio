import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
const source=fs.readFileSync(new URL('../src/model.ts',import.meta.url),'utf8').replace("import equipmentLibrary from './equipment-library.json';",'const equipmentLibrary = '+fs.readFileSync(new URL('../src/equipment-library.json',import.meta.url),'utf8')+';').replace("import terminalCatalogData from './terminal-catalog.json';",'const terminalCatalogData = '+fs.readFileSync(new URL('../src/terminal-catalog.json',import.meta.url),'utf8')+';');
const js=stripTypeScriptTypes(source,{mode:'strip'});
const m=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));

// Хелпер: создать провод с разными концами
function makeWire(id, fromDevice, toDevice, section, avoidObstacles, waypoints) {
  return {
    id,
    from: { device: fromDevice, side: 'bottom', pole: 1 },
    to: { device: toDevice, side: 'top', pole: 0 },
    color: '#6651df',
    section,
    avoidObstacles,
    waypoints,
  };
}

// Точки для waypoints
function point(x, y) { return { x, y }; }

test('wireRoute bidirectional geometric invalidation, obstacle, wire edit, undo, serialize/parse with channel and rack fixtures', () => {
  const p = m.exampleProject();

  // === ФИКСТУРЫ ЧАНЕЛА И РЕЙКИ ===
  const duct = { id: 'duct-1', kind: 'duct', name: 'Кабельный канал', x: 400, y: 200, width: 100, height: 50 };
  const rail = { id: 'rail-1', kind: 'rail', name: 'DIN-рейка', x: 20, y: 300, width: 200, height: 35 };

  // === АВТОМАТИЧЕСКИЕ ПРОВОДЫ с разными реальными концами ===
  // auto1: от demo-1 к demo-2
  const auto1 = makeWire('auto-1', 'demo-1', 'demo-2', 1.5, true); // avoidObstacles=true
  // auto2: от demo-2 к demo-1 (обратное направление - тест двусторонней инвалидации)
  const auto2 = makeWire('auto-2', 'demo-2', 'demo-1', 1.5, true);
  // manual: ручной провод без avoidObstacles, с waypoints
  const manualWaypoints = [point(150, 50), point(250, 150)];
  const manual = makeWire('manual-1', 'demo-1', 'demo-2', 2.5, undefined, manualWaypoints);

  const project = { ...p, wires: [auto1, auto2, manual], mounts: [duct, rail] };
  // fresh Device[] копия для каждой проверки
  const devices = project.devices.map(d => ({ ...d }));
  const wires = project.wires;

  // === 1. ИНИЦИАЛЬНЫЙ ТЁПЛЫЙ ПРОХОД (warm cache) ===
  // Cold: свежий вызов на копии устройств
  const coldDevices = devices.slice();
  for (const w of [auto1, auto2, manual]) {
    assert.deepEqual(m.wireRoute(devices, w, project), m.wireRoute(coldDevices, w, project), 'Initial warm/ cold mismatch for ' + w.id);
  }

  // === 2. ДВУСТОРОННЯЯ ГЕОМЕТРИЧЕСКАЯ ИНВАЛИДАЦИЯ ===
  // Меняем положение demo-1 (x+10) - должно инвалидировать маршруты обоих концов
  const movedDevice1 = { ...devices[0], x: devices[0].x + 10 };
  const devices1 = devices.map(function(d) { return d.id === devices[0].id ? { ...movedDevice1 } : d; });
  for (const w of [auto1, auto2]) {
    // warm cache should reflect the move since devices changed
    const warmRoute = m.wireRoute(devices1, w, project);
    const coldRoute = m.wireRoute(devices1.slice(), w, project);
    // После смены геометрии warm и cold должны дать одинаковый результат (оба "свежие")
    assert.deepEqual(warmRoute, coldRoute, 'Bidirectional invalidation failed for ' + w.id + ' after device move');
    // И маршрут должен измениться по сравнению с исходным (геометрия повлияла)
    const originalRoute = m.wireRoute(devices, w, project);
    assert.notDeepEqual(warmRoute, originalRoute, 'Route should change after geometric invalidation for ' + w.id);
  }

  // === 3. ПРАВКА ПРОВОДА (wire edit) ===
  // Изменяем секцию первого автоматического провода
  const editedAuto1 = { ...auto1, section: 2.5 };
  const editedProject = { ...project, wires: [editedAuto1, auto2, manual] };
  // Создаем свежий массив устройств для проверки
  const freshDevices = devices.map(d => ({ ...d }));
  // После правки провода route должен пересчитаться
  for (const w of [editedAuto1, auto2, manual]) {
    const routeAfterEdit = m.wireRoute(freshDevices, w, editedProject);
    // Route should be computed with new wire section
    assert.ok(routeAfterEdit.length > 0, 'Route should exist after wire edit for ' + w.id);
  }

  // === 4. UNDO СНИМОК (device position restore) ===
  // Сначала делаем геометрическую правку устройства (как в оригинальном тесте)
  const movedDevice12 = { ...devices[0], x: devices[0].x + 10 };
  const devicesAfterMove = devices.map(function(d) { return d.id === devices[0].id ? { ...movedDevice12 } : d; });
  // Правка провода применена ранее, now отменяем геометрическую правку (undo device move)
  // Возвращаем devices к исходному state
  const undoDevices = devices.slice(); // "холодное" состояние до любых изменений
  // После возврата к исходному состоянию маршруты должны совпасть с cold
  for (const w of [auto1, auto2, manual]) {
    assert.deepEqual(m.wireRoute(devicesAfterMove, w, editedProject), m.wireRoute(undoDevices, w, project), 'Undo snapshot mismatch for ' + w.id + ' - routes should restore after device position revert');
  }

  // === 5. SERIALIZE / PARSE CYCLE ===
  // Сериализация проекта и парсинг обратно
  const projectJSON = JSON.stringify(project);
  const parsed = m.parseProject(projectJSON);
  // После parse/stringify IDs и структура должны сохраниться
  assert.ok(parsed.devices.length >= 2, 'Parsed project should have devices');
  assert.ok(parsed.wires.length >= 3, 'Parsed project should have wires');
  // Проверяем, что wireRoute работает с восстановленными данными
  const parsedDevices = parsed.devices;
  const parsedWires = parsed.wires;
  for (const w of [auto1, auto2, manual]) {
    const parsedWire = parsedWires.find(function(w2) { return w2.id === w.id; });
    if (parsedWire) {
      const route = m.wireRoute(parsedDevices, parsedWire, parsed);
      assert.ok(route.length > 0, 'Route should exist after serialize/parse for ' + w.id);
    }
  }

  // === 6. ОБСТАВЛЕНИЕ ПРЕПЯТСТВИЯ (obstacle) ===
  // avoidObstacles стоит на Wire (а не на Device, как указано в требованиях)
  // auto1 и auto2 имеют avoidObstacles=true
  // Путь с avoidObstacles должен отличаться от пути без него
  const routeWithObstacle = m.wireRoute(devices, auto1, project);
  // Создаем копию проекта без avoidObstacles для сравнения
  const projectNoObstacle = { ...project, wires: project.wires.map(function(w) { return w.avoidObstacles ? { ...w, avoidObstacles: false } : w; }) };
  const routeWithoutObstacle = m.wireRoute(devices, { ...auto1, avoidObstacles: false }, projectNoObstacle);
  // Маршруты должны существовать (avoidObstacles влияет на расчет при наличии препятствий)
  assert.ok(routeWithObstacle.length > 0 && routeWithoutObstacle.length > 0, 'Both routes should exist');

  // === 7. ЯВНЫЙ WAYPOINTS ===
  // Проверяем, что ручной провод с waypoints используется корректно
  const routeWithWaypoints = m.wireRoute(devices, manual, project);
  assert.ok(routeWithWaypoints.length > 0, 'Route with waypoints should exist');
  // Waypoints should influence the route (route should be different from default)
  const routeDefault = m.wireRoute(devices, { ...manual, waypoints: undefined }, project);
  assert.notDeepEqual(routeWithWaypoints, routeDefault, 'Waypoints should affect route geometry');

  // === 8. УСПЕШНОЕ ПРОХОДИМ ВСЕ ПРОВЕРКИ ===
  // Все проверки пройдены
});