import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';

const source=fs.readFileSync(new URL('../src/model.ts',import.meta.url),'utf8')
  .replace("import equipmentLibrary from './equipment-library.json';",'const equipmentLibrary = '+fs.readFileSync(new URL('../src/equipment-library.json',import.meta.url),'utf8')+';')
  .replace("import terminalCatalogData from './terminal-catalog.json';",'const terminalCatalogData = '+fs.readFileSync(new URL('../src/terminal-catalog.json',import.meta.url),'utf8')+';');
const js=stripTypeScriptTypes(source,{mode:'strip'});
const m=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));

const fixtureBase=[['mcb1',18,1],['mcb2',36,2]].map(([id,width,poles])=>({
  id,name:id,brand:'Test fixture',series:'',category:'Test fixture',code:id,prefix:'QF',width,height:60,
  svg:'<svg xmlns="http://www.w3.org/2000/svg"><rect width="18" height="60"/></svg>',source:'test only',license:'test',
  contacts:['top','bottom'].flatMap(side=>Array.from({length:poles},(_,pole)=>({side,id:side+'-'+pole,x:(pole+.5)*width/poles,y:side==='top'?0:60,name:String(pole*2+(side==='top'?1:2))}))),
  snapPoints:[],snapLines:[],variants:[],
}));
m.registerEmbeddedFigures(m.exportFigureLibrary(fixtureBase));
const round=p=>m.parseProject(JSON.stringify(p));
const device=(id,model,x,y,extra={})=>({id,model,x,y,layerId:'base',label:id,notes:'',...extra});
const cabinet={name:'Щит 1000×1600',width:1000,height:1600,depth:400,mount:'combined'};

test('cabinet keeps exact external dimensions and stays separate from the modular generator',()=>{
  const p=m.newCabinetProject(cabinet);
  const board=m.projectEnclosure(p);
  assert.equal(p.layout,'cabinet');
  assert.deepEqual([board.width,board.height],[1000,1600]);
  assert.equal(board.panelParts,undefined);
  assert.equal(board.cabinet.depth,400);
  assert.equal(board.tolerant,true);
  const panel=m.projectEnclosure({...m.blankProject('modular','panel'),panel:{...m.defaultPanel}});
  assert.equal(panel.panelParts.length,11);
  assert.notEqual(panel.width,board.width);
});

test('cabinet project roundtrip keeps dimensions, device coordinates and rail parameters',()=>{
  const p=m.newCabinetProject(cabinet);
  const rail=device('rail','visio-1-7661',30,300,{label:''});
  p.devices=[rail,device('a','mcb1',60,310),device('b','mcb2',120,310)];
  p.wires=[{id:'w',index:1,from:{device:'a',side:'bottom',pole:0,contactId:'bottom-0'},to:{device:'b',side:'top',pole:0,contactId:'top-0'},color:m.wireColors[0].value,section:1.5,layerId:'base'}];
  const q=round(p);
  assert.deepEqual(q,p);
  assert.deepEqual(m.projectEnclosure(q).rails,[Math.round((300+42.54/2)*1000)/1000]);
  assert.deepEqual(q.devices.map(d=>[d.x,d.y]),[[30,300],[60,310],[120,310]]);
  assert.equal(q.wires[0].from.device,'a');
});

test('shrinking a cabinet warns about outside equipment without deleting, moving or rewiring it',()=>{
  const p=m.newCabinetProject(cabinet);
  p.devices=[device('a','mcb1',960,100),device('b','mcb2',400,100)];
  p.wires=[{id:'w',index:1,from:{device:'a',side:'bottom',pole:0,contactId:'bottom-0'},to:{device:'b',side:'bottom',pole:0,contactId:'bottom-0'},color:m.wireColors[0].value,section:1.5,layerId:'base'}];
  const devices=structuredClone(p.devices),wires=structuredClone(p.wires);
  const smaller=m.changeCabinet(p,{...p.cabinet,width:500});
  assert.deepEqual(smaller.outside.map(d=>d.id),['a']);
  assert.deepEqual(smaller.project.devices,devices);
  assert.deepEqual(smaller.project.wires,wires);
  assert.equal(m.projectEnclosure(smaller.project).width,500);
  // Проект с вышедшим за корпус оборудованием должен открываться повторно.
  const reopened=round(smaller.project);
  assert.deepEqual(reopened.devices,devices);
  assert.deepEqual(reopened.wires,wires);
  assert.deepEqual(reopened.cabinet,smaller.project.cabinet);
  // Возврат прежних размеров — та же операция, что undo в редакторе.
  const restored=m.changeCabinet(smaller.project,p.cabinet);
  assert.deepEqual(restored.outside,[]);
  assert.deepEqual(round(restored.project),p);
});

test('mount type controls rail snapping and keeps frame rail positions',()=>{
  const panelOnly=m.newCabinetProject({...cabinet,mount:'panel'});
  panelOnly.devices=[device('rail','visio-1-7661',30,300,{label:''})];
  assert.deepEqual(m.projectEnclosure(panelOnly).rails,[]);
  const frame=device('frame','visio-1-7726',10,20,{label:''});
  frame.frame=m.validateFrame({...m.defaultFrame,width:600,height:1500,rails:[{id:'r1',y:100,height:35},{id:'r2',y:300,height:35}]});
  const combined=m.newCabinetProject(cabinet);
  combined.devices=[frame];
  assert.deepEqual(m.projectEnclosure(combined).rails,[120,320]);
  assert.deepEqual(round(combined).devices[0].frame.rails,frame.frame.rails);
});

test('cabinet validation rejects wrong sizes and mount type, legacy projects stay readable',()=>{
  assert.throws(()=>m.validateCabinet({...cabinet,width:50}),/Размеры шкафа/);
  assert.throws(()=>m.validateCabinet({...cabinet,depth:0}),/Размеры шкафа/);
  assert.throws(()=>m.validateCabinet({...cabinet,mount:'unknown'}),/монтажа/);
  assert.throws(()=>round({...m.newCabinetProject(cabinet),cabinet:{...cabinet,height:0}}),/Размеры шкафа/);
  assert.throws(()=>round({...m.newCabinetProject(cabinet),cabinet:undefined}),/параметров шкафа/);
  const legacy=m.blankProject('Старый проект');
  assert.equal(round(legacy).cabinet,undefined);
  assert.equal(m.projectEnclosure(round(legacy)).free,undefined);
});

test('interface zoom never changes physical cabinet dimensions in the model',()=>{
  const p=m.newCabinetProject(cabinet);
  const config=structuredClone(p.cabinet);
  for(const zoom of [0.55,1,2.5,10]){
    const withView={...p,view:{zoom,x:120,y:-40}};
    const board=m.projectEnclosure(withView);
    assert.deepEqual([board.width,board.height,board.cabinet.depth],[1000,1600,400]);
    assert.deepEqual(withView.cabinet,config);
  }
  assert.deepEqual(round(p).cabinet,config);
});
