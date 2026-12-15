import fs from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
const s=fs.readFileSync('src/model.ts','utf8').replace("import equipmentLibrary from './equipment-library.json';",'const equipmentLibrary = '+fs.readFileSync('src/equipment-library.json','utf8')+';');
const m=await import('data:text/javascript;base64,'+Buffer.from(stripTypeScriptTypes(s,{mode:'strip'})).toString('base64'));
try{
m.registerEmbeddedFigures(fs.readFileSync('../DIN Studio — библиотека Visio.json','utf8'));
const p=m.parseProject(fs.readFileSync('../DIN Studio — Skandi на раме S9.json','utf8'));m.setCustomFigures(p.customFigures);
const q=m.parseProject(JSON.stringify(p));console.log(JSON.stringify({devices:p.devices.length,wires:p.wires.length,customFigures:p.customFigures.length,exactRoutes:p.wires.filter(w=>w.sourceRoute&&JSON.stringify(m.wireRoute(p.devices,w,p))===JSON.stringify(w.sourceRoute)).length,routeLength:p.wires.reduce((s,w)=>s+m.routeLength(m.wireRoute(p.devices,w,p)),0),roundTrip:JSON.stringify(p)===JSON.stringify(q)}));
fs.writeFileSync('../DIN Studio — Skandi на раме S9.json',JSON.stringify(p));
}catch(e){console.error(e.message);process.exitCode=1}
