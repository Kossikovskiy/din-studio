import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
const source=fs.readFileSync(new URL('../src/model.ts',import.meta.url),'utf8').replace("import equipmentLibrary from './equipment-library.json';",'const equipmentLibrary = '+fs.readFileSync(new URL('../src/equipment-library.json',import.meta.url),'utf8')+';').replace("import terminalCatalogData from './terminal-catalog.json';",'const terminalCatalogData = '+fs.readFileSync(new URL('../src/terminal-catalog.json',import.meta.url),'utf8')+';');
const js=stripTypeScriptTypes(source,{mode:'strip'});
const m=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));

test('metadata-only project updates reuse routes while geometry, guides and wires invalidate them',()=>{
  const p=m.exampleProject();
  const auto={...p.wires[0],avoidObstacles:true};
  assert.ok(auto.from&&auto.to);
  p.wires=[auto];
  const cold=m.wireRoute(p.devices,auto,p);
  const renamed={...p,title:'Другая подпись проекта'};
  assert.strictEqual(m.wireRoute(p.devices,auto,renamed),cold);
  const moved=p.devices.map((d,i)=>i===0?{...d,x:d.x+12}:d);
  const routed=m.wireRoute(moved,auto,renamed);
  assert.notStrictEqual(routed,cold);
  assert.deepEqual(routed,m.wireRoute(moved.slice(),auto,renamed));
  const changedGuides={...renamed,guides:[{id:'new',axis:'x',position:100}]};
  assert.notStrictEqual(m.wireRoute(moved,auto,changedGuides),routed);
  const changedWire={...auto,section:2.5};
  const changed={...changedGuides,wires:[changedWire]};
  assert.deepEqual(m.wireRoute(moved,changedWire,changed),m.wireRoute(moved.slice(),changedWire,changed));
  assert.strictEqual(m.wireRoute(p.devices,auto,p),cold);
});
