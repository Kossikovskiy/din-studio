import fs from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { performance } from 'node:perf_hooks';
const source=fs.readFileSync(new URL('../src/model.ts',import.meta.url),'utf8').replace("import equipmentLibrary from './equipment-library.json';",'const equipmentLibrary = '+fs.readFileSync(new URL('../src/equipment-library.json',import.meta.url),'utf8')+';').replace("import terminalCatalogData from './terminal-catalog.json';",'const terminalCatalogData = '+fs.readFileSync(new URL('../src/terminal-catalog.json',import.meta.url),'utf8')+';');
const m=await import('data:text/javascript;base64,'+Buffer.from(stripTypeScriptTypes(source,{mode:'strip'})).toString('base64'));
m.registerEmbeddedFigures(fs.readFileSync(process.env.DIN_STUDIO_LIBRARY || '../DIN Studio — библиотека Visio.json','utf8').replace(/^\uFEFF/,''));
const p=m.blankProject('Тест DIN Studio — плотная компоновка (не монтажная схема)','free');
const model=(code)=>m.catalog.find(x=>x.familyId&&x.code===code&&x.contacts.length);
const add=(label,code,x,y)=>{const a=model(code);if(!a)throw Error(code);const d={id:label,model:a.id,label,notes:'Демонстрационный экземпляр, не монтажная схема',x,y,layerId:'base'};p.devices.push(d);return d;};
const top=[],mid=[],bottom=[];
for(let i=0;i<8;i++)top.push(add('QF'+(i+1),'S9F22116',i*25,0));
for(let i=0;i<8;i++)mid.push(add('QF'+(i+9),'M636116C',i*25,160));
for(let i=0;i<3;i++)bottom.push(add('A'+(i+1),'WB-AMPLED',i*50,330));
bottom.push(add('A4','WB-MCM8',155,330));
bottom.push(add('A5','WB-MR6C v.3',205,330));
const end=(d,side,pole)=>({device:d.id,side,pole,contactId:m.contactId(m.getModel(d.model),side,pole)});
function link(a,aside,ap,b,bside,bp,color=' #344055'){const index=p.wires.length+1;p.wires.push({id:'w'+index,index,layerId:'base',from:end(a,aside,ap),to:end(b,bside,bp),color:color.trim(),section:1.5,style:{...m.defaultWireStyle,labelMode:'endpoint',laneSpacing:5},avoidObstacles:true});}
for(let i=0;i<8;i++)link(top[i],'bottom',0,mid[7-i],'top',0);
for(let i=0;i<7;i++)link(mid[i],'bottom',0,top[i+1],'top',0,'#d83c44');
for(let i=0;i<3;i++)for(let j=0;j<2;j++)link(bottom[i],'bottom',2+j,bottom[(i+1)%3],'top',1+j,'#2568cc');
for(let j=0;j<4;j++)link(bottom[3],'bottom',j,bottom[4],'bottom',j,'#287644');
const project=m.parseProject(JSON.stringify(p));const direct={...project,wires:project.wires.map(w=>({...w,avoidObstacles:false}))};
function report(p){const t=performance.now(); const paths=p.wires.map(w=>m.wireRoute(p.devices,w,p)); const elapsed=performance.now()-t;return {conflictingWires:p.wires.filter(w=>m.routeConflicts(p.devices,w,p)>0).length,obstacleSegments:p.wires.reduce((s,w)=>s+m.routeConflicts(p.devices,w,p),0),length:Math.round(paths.reduce((s,v)=>s+m.routeLength(v),0)),milliseconds:Math.round(elapsed),paths};}
const before=report(direct),after=report(project);
function overlap(paths){let n=0;for(let i=0;i<paths.length;i++)for(let j=i+1;j<paths.length;j++){for(let u=1;u<paths[i].length;u++)for(let v=1;v<paths[j].length;v++){const a=paths[i][u-1],b=paths[i][u],c=paths[j][v-1],d=paths[j][v];if(a.x===b.x&&c.x===d.x&&a.x===c.x)n+=Math.max(0,Math.min(Math.max(a.y,b.y),Math.max(c.y,d.y))-Math.max(Math.min(a.y,b.y),Math.min(c.y,d.y)));if(a.y===b.y&&c.y===d.y&&a.y===c.y)n+=Math.max(0,Math.min(Math.max(a.x,b.x),Math.max(c.x,d.x))-Math.max(Math.min(a.x,b.x),Math.min(c.x,d.x)));}}return Math.round(n);}
for(const r of [before,after]){r.coincidentLength=overlap(r.paths);delete r.paths;}
const result={devices:project.devices.length,wires:project.wires.length,before,after};
console.log(JSON.stringify(result,null,2));
if(after.obstacleSegments>before.obstacleSegments)throw Error('routing regression');
fs.writeFileSync(process.argv[2]||'../DIN Studio — тест плотного щита.json',JSON.stringify(project,null,2));
