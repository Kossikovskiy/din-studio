import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
const source=fs.readFileSync(new URL('../src/model.ts',import.meta.url),'utf8').replace("import equipmentLibrary from './equipment-library.json';",'const equipmentLibrary = '+fs.readFileSync(new URL('../src/equipment-library.json',import.meta.url),'utf8')+';').replace("import terminalCatalogData from './terminal-catalog.json';",'const terminalCatalogData = '+fs.readFileSync(new URL('../src/terminal-catalog.json',import.meta.url),'utf8')+';');
const js=stripTypeScriptTypes(source,{mode:'strip'});
const m=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));

test('wireRoute matches cold calls on a separate device array after geometry edit, wire edit and revert',()=>{
  const p=m.exampleProject();
  // Два автоматических провода и один ручной.
  const auto1={...p.wires[0],id:'auto-1',avoidObstacles:true};
  const auto2={...p.wires[0],id:'auto-2',avoidObstacles:true};
  const manual={...p.wires[0],id:'manual-1'};
  const project={...p,wires:[auto1,auto2,manual]};
  const devices=project.devices;
  // Геометрическая правка: перемещение первого устройства в том же массиве устройств.
  const movedDevice={...devices[0],x:devices[0].x+12};
  // Правка провода: проведение первого автоматического провода наоборот.
  const editedWire={...auto1,from:auto1.to,to:auto1.from};
  const edited={...project,wires:[editedWire,auto2,manual]};
  // Исходное состояние: тёплый вызов на рабочем массиве эквивалентен холодному вызову на отдельном массиве.
  const cold=devices.slice();
  for(const w of [auto1,auto2,manual])assert.deepEqual(m.wireRoute(devices,w,project),m.wireRoute(cold,w,project));
  // После геометрической правки.
  devices[0]=movedDevice;
  const coldMoved=devices.slice();
  for(const w of [auto1,auto2,manual])assert.deepEqual(m.wireRoute(devices,w,project),m.wireRoute(coldMoved,w,project));
  // После правки провода (геометрия уже изменена).
  for(const w of [editedWire,auto2,manual])assert.deepEqual(m.wireRoute(devices,w,edited),m.wireRoute(coldMoved,w,edited));
  // После возврата к исходному состоянию.
  devices[0]=cold[0];
  for(const w of [auto1,auto2,manual])assert.deepEqual(m.wireRoute(devices,w,project),m.wireRoute(cold,w,project));
});
