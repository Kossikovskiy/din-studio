import assert from 'node:assert/strict';
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import {stripTypeScriptTypes} from 'node:module';
import {chromium} from 'playwright-core';
const historical='fa9121483770c5701e97968ee13802783347c9a1';
const read=(f,revision)=>revision?execFileSync('git',['show',revision+':src/'+f],{encoding:'utf8',maxBuffer:25_000_000}):fs.readFileSync(new URL('../src/'+f,import.meta.url),'utf8');
async function loadModel(revision){
 const source=read('model.ts',revision).replace(/import (equipmentLibrary|terminalCatalogData) from '\.\/(.*?)';/g,(_,name,file)=>'const '+name+'='+read(file,revision)+';');
 return import('data:text/javascript;base64,'+Buffer.from(stripTypeScriptTypes(source)).toString('base64'));
}
const old=await loadModel(historical), current=await loadModel();
const legacy=old.createMount(old.exampleProject(),{kind:'duct',name:'Канал старого проекта',x:30,y:40,width:100,height:20});
const legacyText=JSON.stringify(legacy.project);
const migrated=current.parseProject(legacyText);
assert.equal(migrated.mounts.find(x=>x.id===legacy.mount.id).kind,'duct');
const m=current;
const p=m.blankProject('Контрольная сборка','free');
p.layers.push({id:'reserve',name:'Резерв',locked:false,hidden:false,exclude:false},{id:'locked',name:'Заблокирован',locked:true,hidden:false,exclude:false});
const parts=[{id:'a',model:'dkc-vpr-1-5-gy'},{id:'b',model:'dkc-vpr-1-5-bu'},{id:'c',model:'dkc-vpr-1-5-gy'}];
const extras=[{brand:'DKC',code:'SBF-2-3.5',count:2}];
const initial=m.changeTerminalAssembly(p,'assembly',parts,'XT1','base',extras).project;
initial.wires=[{id:'w',from:{device:'a',side:'top',pole:0,contactId:'p1'},to:{device:'b',side:'bottom',pole:0,contactId:'p2'},color:m.wireColors[0].value,section:1.5,index:1,layerId:'base'}];
let reordered=m.changeTerminalAssembly(initial,'assembly',[parts[1],parts[0],parts[2]],'XT1','base',extras).project;
assert.deepEqual(reordered.wires,initial.wires);
assert.equal(reordered.devices.filter(d=>d.terminalExtras?.length).length,1);
assert.throws(()=>m.changeTerminalAssembly(reordered,'assembly',[parts[2]],'XT1','base'),/подключённую/);
const comb={id:'comb',model:'visio-1-4993',x:400,y:100,layerId:'base',label:'Comb',notes:''};
reordered.devices.push(comb);
const bus=m.busFromDevice(comb), contact=m.busContacts(bus)[0];
reordered.wires.push({...initial.wires[0],id:'wc',index:2,from:{device:'comb',side:contact.side,pole:0,contactId:contact.id}});
reordered=m.changeBus(reordered,comb.id,{...m.resizeBusContacts(bus,14),width:260,poles:3});
assert.equal(reordered.devices.find(d=>d.id==='comb').bus.contacts.length,14);
assert.equal(reordered.wires.find(w=>w.id==='wc').from.contactId,contact.id);
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'});
async function open(page,text){
 await page.goto(new URL('../dist/index.html',import.meta.url).href);
 await page.getByLabel('Файл проекта',{exact:true}).setInputFiles({name:'fixture.json',mimeType:'application/json',buffer:Buffer.from(text)});
 await page.locator('[data-device]').first().waitFor();
}
async function download(page,name){
 const [d]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name}).click()]);
 return fs.readFileSync(await d.path(),'utf8').replace(/^\uFEFF/,'');
}
try{
 const a=await browser.newPage({viewport:{width:1500,height:950}});await open(a,legacyText);
 const duct=a.locator('[data-mount-kind="duct"] [data-mount-surface]');
 assert.equal(await duct.getAttribute('width'),'100');
 const save=await download(a,/Скачать проект/), parsed=m.parseProject(save);
 for(const key of ['id','kind','x','y','width','height']) assert.equal(parsed.mounts.find(x=>x.id===legacy.mount.id)[key],legacy.mount[key]);
 assert.deepEqual(parsed.wires.map(w=>[w.id,w.from,w.to]),migrated.wires.map(w=>[w.id,w.from,w.to]));
 await open(a,save);assert.equal(await duct.getAttribute('height'),'20');await a.close();
 console.log('Legacy duct: source '+historical+' v'+legacy.project.version+', open/save/reopen and wire endpoints PASS');
 const b=await browser.newPage({viewport:{width:1500,height:950}});await open(b,JSON.stringify(reordered));
 await b.locator('[data-device="a"]').click();
 await b.getByRole('button',{name:'Выбрать всю сборку',exact:true}).click();
 const layer=b.getByLabel('Слой группы',{exact:true});
 await layer.selectOption('locked');
 assert((await b.getByText('Слой недоступен.',{exact:true}).count())>0);
 await layer.selectOption('reserve');
 let after=m.parseProject(await download(b,/Скачать проект/));
 assert(after.devices.every(d=>d.layerId===(d.id==='comb'?'base':'reserve')));
 assert.deepEqual(after.wires, m.parseProject(JSON.stringify(reordered)).wires);
 await b.keyboard.press('Control+z');after=m.parseProject(await download(b,/Скачать проект/));
 assert(after.devices.every(d=>d.layerId==='base'));
 await b.keyboard.press('Control+y');const saved=await download(b,/Скачать проект/);
 after=m.parseProject(saved);assert(after.devices.every(d=>d.layerId===(d.id==='comb'?'base':'reserve')));
 assert.deepEqual(after.devices.map(d=>d.id),reordered.devices.map(d=>d.id));
 await b.reload();await b.getByRole('button',{name:'Восстановить проект',exact:true}).click();
 assert.deepEqual(m.parseProject(await download(b,/Скачать проект/)).devices,after.devices);
 await open(b,saved);
 await b.getByRole('button',{name:'Ведомость',exact:true}).click();
 const csv=await download(b,'Скачать CSV');
 assert.match(csv,/"VPR-1\.5-GY";2/);assert.match(csv,/"VPR-1\.5-BU";1/);assert.match(csv,/"SBF-2-3\.5";2/);
 assert.equal(csv.split(/\r?\n/).filter(s=>s.includes('SBF-2-3.5')).length,1);
 const equipment=b.locator('.table-card').filter({has:b.getByRole('heading',{name:'Оборудование',exact:true})});
 for(const [sku,count] of [['VPR-1.5-GY','2'],['VPR-1.5-BU','1'],['SBF-2-3.5','2']]){
  const row=equipment.getByRole('row').filter({has:b.getByRole('cell',{name:sku,exact:true})});
  assert.equal(await row.count(),1);
  assert.equal(await row.getByRole('cell').last().innerText(),count);
 }
 assert.equal(await b.locator('.table-card').filter({has:b.getByRole('heading',{name:/^Провода/})}).locator('tbody tr').count(),2);
 console.log('Terminal order, jumper counts, CSV, group layer rejection/Undo/Redo, recovery and reopen PASS');
}finally{await browser.close()}
