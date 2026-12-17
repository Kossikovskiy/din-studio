import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { loadAppV3 } from './load-app-v3.mjs';

const { app } = await loadAppV3();

const source=fs.readFileSync(new URL('../src/model.ts',import.meta.url),'utf8')
  .replace("import equipmentLibrary from './equipment-library.json';",'const equipmentLibrary = '+fs.readFileSync(new URL('../src/equipment-library.json',import.meta.url),'utf8')+';')
  .replace("import terminalCatalogData from './terminal-catalog.json';",'const terminalCatalogData = '+fs.readFileSync(new URL('../src/terminal-catalog.json',import.meta.url),'utf8')+';');
const m=await import('data:text/javascript;base64,'+Buffer.from(stripTypeScriptTypes(source,{mode:'strip'})).toString('base64'));

const figure=(id,width,height,contacts,flags={})=>({id,name:id,brand:'Тест',series:'',category:'Тест',code:id,prefix:'X',width,height,
  svg:'<svg xmlns="http://www.w3.org/2000/svg"><rect width="'+width+'" height="'+height+'"/></svg>',source:'тестовая фикстура',license:'тест',
  contacts,snapPoints:[],snapLines:[],variants:[],...flags});
m.registerEmbeddedFigures(m.exportFigureLibrary([
  figure('din-slot',18,60,['top','bottom'].flatMap(side=>[{side,id:side+'-0',x:9,y:side==='top'?0:60,name:'1'}])),
  figure('panel-box',80,50,[],{graphic:true,din:false}),
  figure('free-box',40,30,[{side:'top',id:'top-0',x:20,y:0,name:'1'}]),
]));
const round=p=>m.parseProject(JSON.stringify(p));
const device=(id,model,x,y,extra={})=>({id,model,x,y,layerId:'base',label:id,notes:'',...extra});
const cabinet={name:'Щит',width:1000,height:1600,depth:400,mount:'combined'};
const base=()=>m.newCabinetProject(cabinet);
const wire=(a,b)=>({id:'w',index:1,from:{device:a,side:'bottom',pole:0,contactId:'bottom-0'},to:{device:b,side:'top',pole:0,contactId:'top-0'},color:m.wireColors[0].value,section:1.5,layerId:'base',waypoints:[{x:100,y:390}]});

test('mounting panel and DIN rail are separate background elements with millimetre geometry',()=>{
  const p=base();
  const panel=m.createMount(p,{kind:'panel',name:'Панель',x:40,y:200,width:600,height:900}).project;
  const rail=m.createMount(panel,{kind:'rail',name:'Рейка 1',x:60,y:300,width:500}).project;
  const [p1,r1]=m.projectMounts(rail);
  assert.deepEqual([p1.kind,p1.x,p1.y,p1.width,p1.height],['panel',40,200,600,900]);
  assert.deepEqual([r1.kind,r1.x,r1.y,r1.width,r1.height],['rail',60,300,500,m.RAIL_HEIGHT]);
  assert.deepEqual(m.railMountPositions(rail),[300+m.RAIL_HEIGHT/2]);
  assert.deepEqual(m.projectEnclosure(rail).rails,[300+m.RAIL_HEIGHT/2]);
  // Панель не создаёт DIN-слоты и не занимает место.deviceFits
  const panelDevice=device('box','panel-box',100,400);
  const withDevice={...rail,devices:[panelDevice]};
  assert.equal(m.railMounted(m.deviceModel(panelDevice)),false);
  assert.equal(m.deviceFits(panelDevice,m.deviceModel(panelDevice),rail.devices),true);
  assert.equal(m.deviceMountKind(withDevice,panelDevice),'panel');
});

test('mount validation rejects wrong types, sizes and out-of-cabinet coordinates',()=>{
  assert.throws(()=>m.validateMount({kind:'cable',name:'x',x:0,y:0,width:100}),/тип монтажного элемента/);
  assert.throws(()=>m.validateMount({kind:'panel',name:'',x:0,y:0,width:100,height:100}),/наименование/);
  assert.throws(()=>m.validateMount({kind:'panel',name:'x',x:0,y:0,width:5,height:100}),/координаты и размеры/);
  assert.throws(()=>m.createMount(base(),{kind:'rail',name:'x',x:900,y:100,width:500}),/монтажное поле/);
  assert.throws(()=>m.parseMount({kind:'rail',name:'x',x:0,y:0,width:100,id:'a b'}),/идентификатор/);
});

test('JSON and DINPROJ roundtrip keeps mounts, bindings and old projects readable',async ()=>{
  const p=base();
  const withMounts=m.createMount(p,{kind:'rail',name:'Рейка',x:60,y:300,width:400}).project;
  const rail=m.projectMounts(withMounts)[0];
  const q=m.parseProject(JSON.stringify({...withMounts,devices:[
    device('a','din-slot',100,300+m.RAIL_HEIGHT/2-30,{mountId:rail.id}),
    device('b','din-slot',140,300+m.RAIL_HEIGHT/2-30,{mountId:rail.id}),
  ],wires:[wire('a','b')]}));
  assert.deepEqual(m.projectMounts(q),m.projectMounts(withMounts));
  assert.deepEqual(q.devices.map(d=>d.mountId),[rail.id,rail.id]);
  assert.deepEqual(q.wires[0].from.device,'a');
  const {bytes}=await app.packUnifiedDinproj(q,{electrical:null,ifcBytes:null,ifcName:null},{parseProject:m.parseProject});
  const unpacked=await app.unpackUnifiedDinproj(bytes,{parseProject:m.parseProject});
  assert.deepEqual(m.projectMounts(unpacked.project),m.projectMounts(q));
  assert.deepEqual(unpacked.project.devices,q.devices);
  const legacy=round(m.blankProject('Старый проект'));
  assert.equal(legacy.mounts,undefined);
  assert.equal(m.deviceMountKind(legacy,device('a','free-box',10,10)),'free');
});

test('moving a rail carries bound equipment, implicit attachments and internal wire routes',()=>{
  const p=base();
  const created=m.createMount(p,{kind:'rail',name:'Рейка',x:100,y:300,width:400});
  const rail=created.mount,id=rail.id;
  const y=300+m.RAIL_HEIGHT/2-30;
  let project={...created.project,devices:[device('a','din-slot',120,y),device('b','din-slot',200,y),device('legacy','din-slot',280,y)],wires:[wire('a','b')]};
  // Два устройства получили явную привязку как при добавлении в редакторе.
  project.devices=project.devices.map(d=>d.id==='legacy'?d:m.bindDeviceMount(project,d));
  const before=structuredClone(project.devices);
  const moved=m.moveMount(project,id,{x:140,y:340});
  assert.deepEqual(moved.overflow,[]);
  assert.deepEqual(moved.project.devices.map(d=>[d.id,d.x,d.y,d.mountId]),[
    ['a',160,327.5,id],['b',240,327.5,id],['legacy',320,327.5,id],
  ]);
  assert.deepEqual(moved.project.devices.map(d=>d.id),before.map(d=>d.id));
  assert.deepEqual(moved.project.wires[0].from,project.wires[0].from);
  assert.deepEqual(moved.project.wires[0].waypoints,[{x:140,y:430}]);
  assert.deepEqual(round(moved.project).devices,moved.project.devices);
  // Возврат прежних координат — то же, что Undo в редакторе.
  const back=m.moveMount(moved.project,id,{x:100,y:300});
  assert.deepEqual(back.project.devices.map(d=>[d.x,d.y]),before.map(d=>[d.x,d.y]));
});

test('shrinking a rail warns about outside equipment but never moves or deletes it',()=>{
  const p=base(),created=m.createMount(p,{kind:'rail',name:'Рейка',x:100,y:300,width:400});
  const id=created.mount.id,y=300+m.RAIL_HEIGHT/2-30;
  let project={...created.project,devices:[device('a','din-slot',120,y),device('b','din-slot',400,y)]};
  project.devices=project.devices.map(d=>m.bindDeviceMount(project,d));
  const devices=structuredClone(project.devices),wires=structuredClone(project.wires);
  const short=m.changeMount(project,id,{...created.mount,width:150},false);
  assert.deepEqual(short.overflow.map(d=>d.id),['b']);
  assert.deepEqual(short.project.devices,devices);
  assert.deepEqual(short.project.wires,wires);
  assert.equal(m.projectMounts(short.project)[0].width,150);
  assert.deepEqual(round(short.project).devices,devices);
  const restored=m.changeMount(short.project,id,created.mount,false);
  assert.deepEqual(restored.overflow,[]);
  assert.deepEqual(restored.project.devices,devices);
});

test('duplicating and removing a mount keeps equipment untouched',()=>{
  const p=base(),created=m.createMount(p,{kind:'rail',name:'Рейка',x:100,y:300,width:400});
  const id=created.mount.id,y=300+m.RAIL_HEIGHT/2-30;
  const project={...created.project,devices:[device('a','din-slot',120,y,{mountId:id})]};
  const copy=m.duplicateMount(project,id);
  assert.notEqual(copy.mount.id,id);
  assert.equal(copy.project.devices.length,1);
  assert.deepEqual(copy.project.devices,project.devices);
  const removed=m.removeMount(project,id);
  assert.deepEqual(removed.attached.map(d=>d.id),['a']);
  assert.deepEqual(removed.project.devices.map(d=>[d.id,d.x,d.y]),[['a',120,y]]);
  assert.equal(removed.project.devices[0].mountId,undefined);
  assert.deepEqual(m.projectMounts(removed.project),[]);
});

test('panel equipment is distinguished from DIN and free figures and does not change with zoom',()=>{
  const p=base();
  const withPanel=m.createMount(p,{kind:'panel',name:'Панель',x:40,y:200,width:600,height:900}).project;
  const panel=m.projectMounts(withPanel)[0];
  const panelDevice=m.bindDeviceMount(withPanel,device('box','panel-box',100,300));
  const free=m.bindDeviceMount(withPanel,device('free','free-box',100,1400));
  const din=m.bindDeviceMount(withPanel,device('din','din-slot',100,300));
  const populated={...withPanel,devices:[panelDevice,free,din]};
  assert.equal(panelDevice.mountId,panel.id);
  assert.equal(free.mountId,undefined);
  assert.equal(din.mountId,undefined);
  assert.equal(m.deviceMountKind(populated,panelDevice),'panel');
  assert.equal(m.deviceMountKind(populated,free),'free');
  for(const zoom of [0.55,1,2.5,10]){
    const view={...withPanel,view:{zoom,x:120,y:-40}};
    assert.deepEqual(m.projectMounts(view),m.projectMounts(withPanel));
    assert.deepEqual([m.projectEnclosure(view).width,m.projectEnclosure(view).height],[1000,1600]);
  }
});

test('group translation rebinds both devices and detaches them from the old rail',()=>{
  const first=m.createMount(base(),{kind:'rail',name:'A',x:60,y:300,width:500});
  const second=m.createMount(first.project,{kind:'rail',name:'B',x:60,y:500,width:500});
  const devices=['a','b'].map((id,i)=>device(id,'din-slot',110+i*60,300+m.RAIL_HEIGHT/2-30,{mountId:first.mount.id}));
  const project={...second.project,devices};
  const moved=m.translateSelection(project,['a','b'],{x:0,y:200});
  assert.deepEqual(moved.devices.map(d=>d.mountId),[second.mount.id,second.mount.id]);
  assert.deepEqual(round(moved).devices.map(d=>d.mountId),[second.mount.id,second.mount.id]);
  const oldRailMoved=m.moveMount(moved,first.mount.id,{x:70,y:310}).project;
  assert.deepEqual(oldRailMoved.devices,moved.devices);
  const detached=m.translateSelection(moved,['a','b'],{x:0,y:100});
  assert.deepEqual(detached.devices.map(d=>d.mountId),[undefined,undefined]);
  assert.deepEqual(project.devices.map(d=>d.mountId),[first.mount.id,first.mount.id]);
});
