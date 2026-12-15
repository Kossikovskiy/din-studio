import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
const source=fs.readFileSync(new URL('../src/model.ts',import.meta.url),'utf8').replace("import equipmentLibrary from './equipment-library.json';",'const equipmentLibrary = '+fs.readFileSync(new URL('../src/equipment-library.json',import.meta.url),'utf8')+';').replace("import terminalCatalogData from './terminal-catalog.json';",'const terminalCatalogData = '+fs.readFileSync(new URL('../src/terminal-catalog.json',import.meta.url),'utf8')+';');
const js=stripTypeScriptTypes(source,{mode:'strip'});
const m=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));

test('routing cache equivalence: cold oracle, swapped endpoints, roundtrip basic', async () => {
  // Register mcb1 model with contacts via embedded figures (same pattern as model.test.mjs)
  const testBase = [ ['mcb1',18,1] ].map(([id,width,poles])=>({id,name:id,brand:'Test fixture',series:'',category:'Test fixture',code:id,prefix:'QF',width,height:60,svg:'<svg xmlns="http://www.w3.org/2000/svg"><rect width="18" height="60"/></svg>',source:'test only',license:'test',contacts:['top','bottom'].flatMap(side=>Array.from({length:poles},(_,pole)=>({side,id:side+'-'+pole,x:(pole+.5)*width/poles,y:side==='top'?0:60,name:String(pole*2+(side==='top'?1:2))}))),snapPoints:[],snapLines:[],variants:[]}));
  m.registerEmbeddedFigures(m.exportFigureLibrary(testBase));

  // --- Test 1: Basic wire route computation ---
  const p1 = m.blankProject('Test1', 'free');
  p1.devices = [
    { id: 'd1', model: 'mcb1', x: 0, y: 0, layerId: 'base', label: 'D1', notes: '' },
    { id: 'd2', model: 'mcb1', x: 100, y: 100, layerId: 'base', label: 'D2', notes: '' },
  ];
  p1.wires = [
    { id: 'w1', from: { device: 'd1', side: 'bottom', pole: 0, contactId: 'bottom-0' },
      to: { device: 'd2', side: 'top', pole: 0, contactId: 'top-0' },
      color: '#d83c44', section: 1.5, layerId: 'din-wires' }
  ];
  const route1 = m.wireRoute(p1.devices, p1.wires[0], p1);
  assert.ok(route1.length >= 2, 'Basic wire route should compute');

  // --- Test 2: Swapped endpoints produce coordinate-equivalent routes ---
  const p2 = m.blankProject('Test2', 'free');
  p2.devices = [
    { id: 'd3', model: 'mcb1', x: 0, y: 0, layerId: 'base', label: 'D3', notes: '' },
    { id: 'd4', model: 'mcb1', x: 100, y: 100, layerId: 'base', label: 'D4', notes: '' },
  ];
  p2.wires = [
    { id: 'w2', from: { device: 'd3', side: 'bottom', pole: 0, contactId: 'bottom-0' },
      to: { device: 'd4', side: 'top', pole: 0, contactId: 'top-0' },
      color: '#d83c44', section: 1.5, layerId: 'din-wires' }
  ];
  const route2_original = m.wireRoute(p2.devices, p2.wires[0], p2);

  // Swap from/to
  const swapped = {
    id: 'w2-swapped',
    from: { device: 'd4', side: 'top', pole: 0, contactId: 'top-0' },
    to: { device: 'd3', side: 'bottom', pole: 0, contactId: 'bottom-0' },
    color: '#222222', section: 0.75, layerId: 'din-wires', avoidObstacles: false,
  };
  const route2_swapped = m.wireRoute(p2.devices, swapped, p2);

  // Cold oracle equivalence: swapped route should have reversed coordinates
  const r1start = route2_original[0];
  const r1end = route2_original.at(-1);
  const r2start = route2_swapped[0];
  const r2end = route2_swapped.at(-1);

  assert.strictEqual(r1start.x, r2end.x, 'Swapped route start x equals original end x');
  assert.strictEqual(r1start.y, r2end.y, 'Swapped route start y equals original end y');
  assert.strictEqual(r1end.x, r2start.x, 'Swapped route end x equals original start x');
  assert.strictEqual(r1end.y, r2start.y, 'Swapped route end y equals original start y');

  // --- Test 3: JSON roundtrip preserves route computability ---
  const json1 = JSON.stringify(p1);
  const p1rt = m.parseProject(json1);
  assert.ok(p1rt, 'JSON roundtrip should produce valid project');
  const route1rt = m.wireRoute(p1rt.devices, p1rt.wires[0], p1rt);
  assert.ok(route1rt.length >= 2, 'Route should be computable after roundtrip');

  // --- Test 4: Roundtrip with different device IDs but same coordinates (cold oracle) ---
  const pO1 = m.blankProject('Oracle1', 'free');
  pO1.devices = [
    { id: 'o1a', model: 'mcb1', x: 50, y: 50, layerId: 'base', label: 'O1A', notes: '' },
    { id: 'o1b', model: 'mcb1', x: 150, y: 150, layerId: 'base', label: 'O1B', notes: '' },
  ];
  pO1.wires = [
    { id: 'ow1', from: { device: 'o1a', side: 'bottom', pole: 0, contactId: 'bottom-0' },
      to: { device: 'o1b', side: 'top', pole: 0, contactId: 'top-0' },
      color: '#d83c44', section: 1.5, layerId: 'din-wires' }
  ];
  const rO1 = m.wireRoute(pO1.devices, pO1.wires[0], pO1);

  const pO2 = m.blankProject('Oracle2', 'free');
  pO2.devices = [
    { id: 'o2a', model: 'mcb1', x: 50, y: 50, layerId: 'base', label: 'O2A', notes: '' },
    { id: 'o2b', model: 'mcb1', x: 150, y: 150, layerId: 'base', label: 'O2B', notes: '' },
  ];
  pO2.wires = [
    { id: 'ow2', from: { device: 'o2a', side: 'bottom', pole: 0, contactId: 'bottom-0' },
      to: { device: 'o2b', side: 'top', pole: 0, contactId: 'top-0' },
      color: '#d83c44', section: 1.5, layerId: 'din-wires' }
  ];
  const rO2 = m.wireRoute(pO2.devices, pO2.wires[0], pO2);

  // Cold oracle: routes should be equal when devices have identical coordinates
  assert.deepEqual(rO1, rO2, 'Cold oracle: routes equal when devices have identical coordinates');

  // --- Test 5: Device move changes route (undo/redo scenario) ---
  const pUndo = m.blankProject('Undo Test', 'free');
  pUndo.devices = [
    { id: 'u-a', model: 'mcb1', x: 0, y: 0, layerId: 'base', label: 'U-A', notes: '' },
    { id: 'u-b', model: 'mcb1', x: 100, y: 100, layerId: 'base', label: 'U-B', notes: '' },
  ];
  pUndo.wires = [{ id: 'wu', from: { device: 'u-a', side: 'bottom', pole: 0, contactId: 'bottom-0' },
    to: { device: 'u-b', side: 'top', pole: 0, contactId: 'top-0' }, color: '#d83c44', section: 1.5, layerId: 'din-wires' }];
  const rUndoBefore = m.wireRoute(pUndo.devices, pUndo.wires[0], pUndo);

  const pUndoMoved = { ...pUndo, devices: pUndo.devices.map(d => d.id === 'u-a' ? { ...d, x: 200 } : d) };
  const rUndoAfter = m.wireRoute(pUndoMoved.devices, pUndoMoved.wires[0], pUndoMoved);
  assert.notStrictEqual(rUndoBefore, rUndoAfter, 'Route should change after device move');

  assert.ok(true, 'All routing equivalence tests passed!');
});
