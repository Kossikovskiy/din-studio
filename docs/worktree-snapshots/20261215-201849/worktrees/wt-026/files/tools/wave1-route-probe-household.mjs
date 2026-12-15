import fs from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
const metrics=()=>({signatureMs:0,obstaclesMs:0,searchMs:0,routeCalls:0,searchCalls:0});
globalThis.perfCounts=metrics();
const source=fs.readFileSync('src/model.ts','utf8').replaceAll('\r\n','\n')
 .replace(/import (equipmentLibrary|terminalCatalogData) from '\.\/(.*?)';/g,(_,name,file)=>'const '+name+'='+fs.readFileSync('src/'+file,'utf8')+';')
 .replace('[]=[]):Point[]{\n if(wire.sourceRoute','[]=[]):Point[]{\n globalThis.perfCounts.routeCalls++;\n if(wire.sourceRoute')
 .replace('const obstacles=devices.filter','const startObstacles=performance.now();const obstacles=devices.filter')
 .replace('middle=avoidRectangles(a,b,obstacles,traffic,s.laneSpacing);','globalThis.perfCounts.obstaclesMs+=performance.now()-startObstacles;const startSearch=performance.now();middle=avoidRectangles(a,b,obstacles,traffic,s.laneSpacing);globalThis.perfCounts.searchMs+=performance.now()-startSearch;globalThis.perfCounts.searchCalls++;')
 .replace('const signature=JSON.stringify','const startSignature=performance.now();const signature=JSON.stringify')
 .replace('let cache=routeCache.get(project);','globalThis.perfCounts.signatureMs+=performance.now()-startSignature;let cache=routeCache.get(project);')
 .replaceAll('globalThis.perfCounts','globalThis.perfCounts');
const m=await import('data:text/javascript;base64,'+Buffer.from(stripTypeScriptTypes(source)).toString('base64'));
const scenarios=[];
const synthetic=m.parseProject(fs.readFileSync(process.argv[2],'utf8'));
const example=m.exampleProject();
const household={...example,wires:[{id:'probe',index:1,from:{device:'demo-1',side:'bottom',pole:0},to:{device:'demo-2',side:'top',pole:0},avoidObstacles:true,color:m.wireColors[0].value,section:1.5}]};
const boardSlice=(max)=>{const devices=synthetic.devices.slice(0,max);const ids=new Set(devices.map(d=>d.id));return {...synthetic,devices,wires:synthetic.wires.filter(w=>ids.has(w.from.device)&&ids.has(w.to.device))}};
for(const [fixture,p] of [['example-with-wire',household],['compact-synthetic',boardSlice(24)],['large-household-synthetic',boardSlice(54)],['200-100',synthetic]]){
 const w=p.wires.find(w=>w.avoidObstacles&&!w.waypoints?.length&&!w.bundle&&!w.sourceRoute?.length);
 if(!w)continue;
 function measure(op,project,devices=project.devices) {
  globalThis.perfCounts=metrics();const before=performance.now();m.wireRoute(devices,project.wires.find(x=>x.id===w.id),project);
  scenarios.push({fixture,op,devices:devices.length,wires:project.wires.length,totalMs:performance.now()-before,...globalThis.perfCounts,heapMB:process.memoryUsage().heapUsed/1048576});
 }
 const translate=(n)=>p.devices.map((d,i)=>i<n?{...d,x:d.x+1}:d);
 measure('cold',p);measure('same object',p);measure('one moved',p,translate(1));measure('five moved',p,translate(5));
 measure('wire settings changed',{...p,wires:p.wires.map(x=>x.id===w.id?{...x,avoidObstacles:true,section:2.5}:x)});
 measure('new project object, no route input changes',{...p});
 measure('mount metadata changed',{...p,mounts:[{id:'probe-duct',kind:'duct',x:100,y:100,width:15,height:200}]});
}
console.log(JSON.stringify({node:process.version,scenarios},null,2));
