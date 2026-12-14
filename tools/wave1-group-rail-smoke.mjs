import assert from 'node:assert/strict';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import {stripTypeScriptTypes} from 'node:module';
import {chromium} from 'playwright-core';
const source=fs.readFileSync('src/model.ts','utf8').replace(/import (equipmentLibrary|terminalCatalogData) from '\.\/(.*?)';/g,(_,name,file)=>'const '+name+'='+fs.readFileSync('src/'+file,'utf8')+';');
const m=await import('data:text/javascript;base64,'+Buffer.from(stripTypeScriptTypes(source)).toString('base64'));
const p=m.newCabinetProject({name:'Test',width:1000,height:1600,depth:400,mount:'combined'});
const A=m.createMount(p,{kind:'rail',name:'A',x:60,y:300,width:500}),B=m.createMount(A.project,{kind:'rail',name:'B',x:60,y:500,width:500});
const model='dkc-d-ipr-4-hesi',h=m.getModel(model).height,y=300+(m.RAIL_HEIGHT-h)/2;
const data={...B.project,devices:['a','b'].map((id,i)=>({id,model,x:120+i*90,y,label:id,notes:'',layerId:'base',mountId:A.mount.id}))};
const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'});
try{
const page=await browser.newPage({viewport:{width:1500,height:950}});
await page.goto(pathToFileURL(process.argv[2]).href);
await page.getByLabel('Файл проекта',{exact:true}).setInputFiles({name:'rails.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
const a=page.locator('[data-device="a"]');await a.waitFor();
await a.click();await page.keyboard.press('Control+a');await page.keyboard.press('Control+g');
await page.getByRole('button',{name:'Разгруппировать',exact:true}).waitFor();
const pos=await a.boundingBox(), from={x:pos.x+pos.width/2,y:pos.y+pos.height/2};
const screenDelta=await page.locator('[data-world]').evaluate(n=>200*n.getScreenCTM().d);
await page.mouse.move(from.x,from.y);await page.mouse.down();
await page.mouse.move(from.x,from.y+screenDelta,{steps:12});await page.mouse.up();
const [download]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:/Скачать проект/}).click()]);
const saved=JSON.parse(fs.readFileSync(await download.path(),'utf8')),actual=saved.devices.map(d=>[d.id,d.y,d.mountId===B.mount.id?'B':d.mountId===A.mount.id?'A':'free']);
console.log(JSON.stringify(actual));assert(actual.every(d=>Math.abs(d[1]-(y+200))<2),'group did not move to target position');assert.deepEqual(actual.map(d=>d[2]),['B','B']);
}finally{await browser.close()}
