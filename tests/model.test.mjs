import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
const source=fs.readFileSync(new URL('../src/model.ts',import.meta.url),'utf8').replace("import equipmentLibrary from './equipment-library.json';",'const equipmentLibrary = '+fs.readFileSync(new URL('../src/equipment-library.json',import.meta.url),'utf8')+';').replace("import terminalCatalogData from './terminal-catalog.json';",'const terminalCatalogData = '+fs.readFileSync(new URL('../src/terminal-catalog.json',import.meta.url),'utf8')+';');
const js=stripTypeScriptTypes(source,{mode:'strip'});
const m=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));
const testBase = [ ['mcb1',18,1],['mcb2',36,2],['mcb3',54,3],['rcd4',72,4] ].map(([id,width,poles])=>({id,name:id,brand:'Test fixture',series:'',category:'Test fixture',code:id,prefix:'QF',width,height:60,svg:'<svg xmlns="http://www.w3.org/2000/svg"><rect width="18" height="60"/></svg>',source:'test only',license:'test',contacts:['top','bottom'].flatMap(side=>Array.from({length:poles},(_,pole)=>({side,id:side+'-'+pole,x:(pole+.5)*width/poles,y:side==='top'?0:60,name:String(pole*2+(side==='top'?1:2))}))),snapPoints:[],snapLines:[],variants:[]}));
assert.equal(m.getModel('mcb1'),undefined);m.registerEmbeddedFigures(m.exportFigureLibrary(testBase));
const round=p=>m.parseProject(JSON.stringify(p));
const device=(id,model,x,y,layerId='base')=>({id,model,x,y,layerId,label:id,notes:''});
test('legacy v1 loads, migrates contacts and keeps positions and connections',()=>{const p=m.exampleProject();p.devices[0].model='mcb2';p.devices[1].model='mcb1';p.devices[0].x=102;p.version=1;delete p.layers;delete p.guides;const migrated=round(p);assert.equal(migrated.version,4);assert.equal(migrated.devices.length,2);assert.equal(migrated.devices[0].x,102);assert.equal(migrated.wires[0].from.contactId,'bottom-1');assert.deepEqual(round(migrated),migrated);});
test('parameterized panel: 2 frames, 6 rails, 11 components',()=>{const p=m.generatePanel(m.defaultPanel);assert.equal(p.parts.length,11);assert.equal(p.parts.filter(x=>x.kind==='rail').length,6);assert.equal(p.parts.filter(x=>x.kind==='frame').length,2);assert.throws(()=>m.generatePanel({...m.defaultPanel,totalModules:71}));});
test('162 mm rail fits 18, 18, 54, 72; 161 mm rejects last',()=>{const run=width=>{const p={...m.blankProject('test','panel'),panel:{modulesPerRail:9,totalModules:9,rows:1,moduleWidth:width/9,rowSpacing:125,frameGap:0}};const b=m.projectEnclosure(p);for(const [i,id] of ['mcb1','mcb1','mcb3','rcd4'].entries()){const pt=m.findSlot(m.getModel(id),p.devices,b);if(!pt)return p.devices;p.devices.push(device(String(i),id,pt.x,pt.y));}return p.devices};assert.deepEqual(run(162).map(d=>d.x-40),[0,18,36,90]);assert.equal(run(161).length,3);});
test('free coordinates and guides persist',()=>{const p=m.blankProject('test','free');p.devices=[device('d','mcb1',-12,-20)];p.guides=[{id:'g',axis:'x',position:-10}];assert.equal(round(p).devices[0].x,-12);assert.deepEqual(m.guideSnap({x:-12,y:-20},p.guides),{x:-10,y:-20});});
test('nested layers inherit independent flags and invalid cycles are rejected',()=>{const p=m.blankProject('test','free');p.layers.push({id:'p',name:'P',hidden:true,locked:false,exclude:true},{id:'c',parentId:'p',name:'C',hidden:false,locked:true,exclude:false});p.devices=[device('d','mcb1',0,0,'c')];assert.equal(m.visibleDevice(p,p.devices[0]),false);assert.equal(m.layerFlag(p,'c','locked'),true);assert.equal(m.layerFlag(p,'c','exclude'),true);assert.deepEqual(round(p),p);p.layers.find(l=>l.id==='p').parentId='c';assert.throws(()=>round(p));});
test('v2 rejects overlap and orphan endpoints',()=>{const p=m.blankProject('x','free');p.devices=[device('1','mcb1',0,0),device('2','mcb1',1,1)];assert.throws(()=>round(p),/перекрываются/);p.devices.pop();p.wires=[{id:'w',from:{device:'1',side:'top',pole:0},to:{device:'missing',side:'top',pole:0},color:m.wireColors[0].value,section:1.5}];assert.throws(()=>round(p));});


const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 18 60"><rect width="18" height="60" fill="#ddd"/></svg>';
const figure={id:'own-test',name:'Test',brand:'Maker',series:'S',category:'Protection',code:'T1',prefix:'Q',width:18,height:60,svg,source:'own drawing',license:'own',contacts:[{id:'pin-a',name:'A',x:9,y:0,side:'top',role:'input'},{id:'pin-b',name:'B',x:9,y:60,side:'bottom',role:'output'}],snapPoints:[{id:'mount',name:'Mount',x:9,y:30,compatibility:'DIN'}],snapLines:[{id:'line',name:'Rail',axis:'y',position:30,from:0,to:18,compatibility:'DIN'}],variants:[{id:'sku',name:'variant',code:'T2',parameters:'B16'}]};
test('v2 imports to v3 without losing layer or panel config',()=>{const p={...m.blankProject('old','panel'),version:2,panel:m.defaultPanel};delete p.customFigures;assert.deepEqual(round(p).panel,m.defaultPanel);assert.equal(round(p).version,4);});
test('custom catalog, variant and project roundtrip with stable terminal IDs',()=>{const f=m.validateFigure(figure);assert.deepEqual(m.importFigureLibrary(m.exportFigureLibrary([f])),[f]);m.setCustomFigures([f]);assert.equal(m.getModel('own-test--sku').code,'T2');assert.equal(m.getModel('own-test--sku').contacts[0].id,'pin-a');const p=m.blankProject('own','free');p.customFigures=[f];p.devices=[device('d1','own-test',0,0),device('d2','own-test--sku',50,0)];p.wires=[{id:'w',index:1,from:{device:'d1',side:'bottom',pole:0,contactId:'pin-b'},to:{device:'d2',side:'top',pole:0,contactId:'pin-a'},color:m.wireColors[0].value,section:1.5,layerId:'base'}];const q=round(p);assert.deepEqual(q,p);assert.equal(m.endpointName(q.devices,q.wires[0].from),'d1:B');assert.equal(m.getModel('own-test--sku').code,'T2');});
test('SVG rejects scripts, handlers, external references, entities and foreign content',()=>{for(const x of ['<script/>','<image href="https://example.com/a.png"/>','<rect onclick="alert(1)"/>','<foreignObject/>','<!DOCTYPE svg>','<path fill="url(https://example.com/a)"/>'])assert.throws(()=>m.validateSvg(`<svg xmlns="http://www.w3.org/2000/svg">${x}</svg>`));assert.equal(m.validateSvg(svg),svg);});
test('figure validation rejects out of bounds pins, duplicate IDs and variants',()=>{assert.throws(()=>m.validateFigure({...figure,contacts:[{...figure.contacts[0],x:19}]}));assert.throws(()=>m.validateFigure({...figure,contacts:[figure.contacts[0],figure.contacts[0]]}));assert.throws(()=>m.validateLibrary([figure,figure]));assert.throws(()=>m.validateFigure({...figure,variants:[{...figure.variants[0],code:''}]}));});
test('mechanical point and line snapping require matching compatibility',()=>{m.setCustomFigures([m.validateFigure(figure)]);const model=m.getModel('own-test');const p=m.mechanicalSnap({x:42,y:102},model,[device('d','own-test',40,100)]);assert.deepEqual(p,{x:42,y:100});m.setCustomFigures([m.validateFigure({...figure,snapLines:[]})]);assert.deepEqual(m.mechanicalSnap({x:42,y:102},model,[device('d','own-test',40,100)]),{x:40,y:100});const other={...model,snapPoints:[{...model.snapPoints[0],compatibility:'OTHER'}]};assert.deepEqual(m.mechanicalSnap({x:42,y:102},other,[device('d','own-test',40,100)]),{x:42,y:102});});


test('catalog contains equipment only, technical fragments stay available for legacy projects',()=>{const lib=JSON.parse(fs.readFileSync(new URL('../src/equipment-library.json',import.meta.url),'utf8'));assert.equal(lib.models.length,44);assert.equal(lib.legacyModels.length,29);assert.ok(m.catalog.every(x=>x.category!=='Проводка'&&!x.name.includes('Маркировка (пустая)')));assert.equal(m.isCatalogModel('visio-1-6863'),false);assert.ok(m.getModel('glaydino-1-6863'));const item=lib.models.find(i=>i.code==='S9F21116');const p={...m.blankProject('Глядино'),version:2,layout:'glaydino'};delete p.customFigures;p.devices=[device('old','glaydino-'+item.id.slice(6),0,0)];const q=round(p);assert.equal(q.layout,'expanded');assert.equal(q.title,'Монтажное поле');assert.equal(q.devices[0].model,item.id);assert.deepEqual(round(q),q);});

const e=(device,side='top',pole=0)=>({device,side,pole,contactId:`${side}-${pole}`});
const wire=(id,index,from,to,extra={})=>({id,index,from,to,color:'#d83c44',section:1.5,layerId:'base',style:{...m.defaultWireStyle},...extra});
const fixture=()=>{const p=m.blankProject('connections','free');p.devices=[device('a','mcb1',0,0),device('b','mcb1',60,100),device('c','mcb1',120,100)];return p;};
test('v3 wire project loads into v4 with stable independent indices',()=>{const p=fixture();p.version=3;p.wires=[{...wire('w',1,e('a','bottom'),e('b'))}];delete p.wires[0].index;delete p.wires[0].style;const q=round(p);assert.equal(q.version,4);assert.equal(q.wires[0].index,1);assert.equal(m.nextWireIndex(q.wires),2);assert.deepEqual(round(q),q);});
test('multiple wires share a terminal but fan out separately',()=>{const p=fixture(),w1=wire('a',1,e('a','bottom'),e('b')),w2=wire('b',2,e('a','bottom'),e('c'));p.wires=[w1,w2];assert.equal(m.terminalWires(p.wires,e('a','bottom')).length,2);assert.equal(m.terminalOffset(p.wires,w1,w1.from),-1.8);assert.equal(m.terminalOffset(p.wires,w2,w2.from),1.8);const r1=m.wireRoute(p.devices,w1,p),r2=m.wireRoute(p.devices,w2,p);assert.deepEqual(r1[0],r2[0]);assert.notDeepEqual(r1[2],r2[2]);assert.ok(m.routeLength(r1)>0);assert.deepEqual(round(p).wires,p.wires);});
test('double ferrule groups exactly two equal wires and is counted once',()=>{const p=fixture(),a=wire('w1',1,e('a','bottom'),e('b'),{style:{...m.defaultWireStyle,doubleFerrule:true}}),b=wire('w2',2,e('a','bottom'),e('c'));p.wires=[a,b];assert.equal(m.sharedFerrule(p.wires,a,'start').owner,'w1');assert.deepEqual(m.ferruleSummary(p.wires),[{name:'НШВИ-2 1.5',count:1},{name:'НШВИ 1.5',count:2}]);b.section=2.5;assert.equal(m.sharedFerrule(p.wires,a,'start'),undefined);});
test('wire styles, group, profile and endpoint marking are preserved through JSON',()=>{const p=fixture();const a=wire('w1',3,e('a','bottom'),e('b'),{groupId:'g',conductor:'1/2',style:{...m.defaultWireStyle,kind:'twisted',labelMode:'endpoint',separator:'-',withIndex:true,rounding:0,lineWidth:7,guideX:true}});p.wires=[a];p.wireDefaults={...m.defaultWireDraft,profileRules:[{curve:'C',maxCurrent:20,section:2.5}]};const q=round(p);assert.deepEqual(q,p);assert.equal(m.wireLabel(p.devices,a,p.wires,'start'),'3 b-1');assert.equal(m.nextWireIndex(p.wires),1);assert.throws(()=>m.validateWireStyle({...a.style,lineWidth:0}));});
test('guide route follows explicit nearby guide and recomputes after movement',()=>{const p=fixture();p.guides=[{id:'g',axis:'x',position:45}];const a=wire('w',1,e('a','bottom'),e('b'),{style:{...m.defaultWireStyle,guideX:true,guideDistanceX:10}});p.wires=[a];const r=m.wireRoute(p.devices,a,p);assert.ok(r.some(x=>x.x===45));p.devices[1].x=200;assert.ok(!m.wireRoute(p.devices,a,p).some(x=>x.x===45));});
test('automatic profile uses only user-supplied thresholds with no implicit tables',()=>{assert.equal(m.sectionFromProfile([], 'C',16),undefined);assert.equal(m.sectionFromProfile([{curve:'C',maxCurrent:20,section:2.5},{curve:'C',maxCurrent:10,section:1}], 'C',16),2.5);assert.equal(m.sectionFromProfile([{curve:'C',maxCurrent:20,section:2.5}], 'B',16),undefined);});

test('ferrule palette uses only explicitly saved system and size colors',()=>{const draft={...m.defaultWireDraft,style:{...m.defaultWireStyle,ferruleColorMode:'palette',ferruleSystem:'KVT'},ferrulePalette:[{system:'KVT',section:1.5,color:'#ff0000'}]};assert.equal(m.resolveFerruleColor(draft,1.5),'#ff0000');assert.equal(m.resolveFerruleColor(draft,2.5),draft.style.ferruleColor);assert.equal(m.resolveFerruleColor({...draft,style:{...draft.style,ferruleSystem:'IEK'}},1.5),draft.style.ferruleColor);assert.deepEqual(m.validateWireDraft(draft),draft);});

test('endpoint collars are aligned to wire exit and two shared wires split after collar',()=>{const p=fixture(),a=wire('w1',1,e('a','bottom'),e('b'),{style:{...m.defaultWireStyle,doubleFerrule:true}}),b=wire('w2',2,e('a','bottom'),e('c'));p.wires=[a,b];const t=m.terminalGeometry(p.devices,a,'start',p.wires),u=m.terminalGeometry(p.devices,b,'start',p.wires);assert.equal(t.collarX,u.collarX);assert.equal(t.owner,true);assert.equal(u.owner,false);assert.deepEqual(t.points[0],u.points[0]);assert.notEqual(t.points.at(-1).x,u.points.at(-1).x);});
test('manual waypoints and bundle survive round trip with orthogonal segments',()=>{const p=fixture();const w=wire('w',1,e('a','bottom'),e('b'),{waypoints:[{x:42,y:82}],bundle:{name:'A',axis:'x',position:45},avoidObstacles:true});p.wires=[w];const q=round(p);assert.deepEqual(q.wires[0],w);const path=m.wireRoute(p.devices,w,p);assert.ok(path.some(v=>v.x===42&&v.y===82));assert.ok(path.slice(1).every((v,i)=>v.x===path[i].x||v.y===path[i].y));w.waypoints=[];assert.ok(m.wireRoute(p.devices,w,p).some(v=>v.x===45));});
test('simple obstacle detour avoids interior',()=>{const points=m.avoidRectangles({x:0,y:0},{x:100,y:0},[{x:40,y:-10,width:20,height:20}]);assert.ok(points.length>=4);assert.ok(points.some(p=>Math.abs(p.y)>=10));});

test('edge snap joins devices at exact width and preserves nonoverlap',()=>{const p=m.blankProject('test','free');p.devices=[device('a','mcb2',10,20)];const b=m.projectEnclosure(p),model=m.getModel('mcb1');assert.deepEqual(m.edgeSnap({x:43,y:20},model,p.devices,b),{x:46,y:20});assert.deepEqual(m.edgeSnap({x:-10,y:20},model,p.devices,b),{x:-8,y:20});assert.deepEqual(m.edgeSnap({x:100,y:20},model,p.devices,b),{x:100,y:20});});
test('phase colors explicit and manual, auto falls back on numeric contacts, profile roundtrip',()=>{const p=fixture(),w=wire('phase',1,e('a','bottom'),e('b')),d=structuredClone(m.defaultWireDraft);p.wires=[w];for(const phase of m.phases){d.style.phaseMode=phase;assert.equal(m.resolvePhaseColor(p.devices,w.from,w.to,d),d.phaseColors[phase]);}d.style.phaseMode='auto';assert.equal(m.resolvePhaseColor(p.devices,w.from,w.to,d),d.color);p.wireDefaults=d;assert.deepEqual(round(p).wireDefaults.phaseColors,d.phaseColors);});
test('guide axes use separate distances',()=>{const guides=[{axis:'x',position:20},{axis:'y',position:20}];assert.deepEqual(m.guideSnap({x:15,y:15},guides,{x:10,y:0}),{x:20,y:15});});

test('automatic phase reads named contacts, detects conflict and leaves unknown alone',()=>{const model=m.catalog.find(x=>x.contacts.some(c=>c.name==='L1'));assert.ok(model);const c=model.contacts.find(c=>c.name==='L1'),p=m.blankProject('test','free');p.devices=[device('a',model.id,0,0),device('b',model.id,200,0)];const end={device:'a',side:c.side,pole:m.contactsOn(model,c.side).indexOf(c)},to={...end,device:'b'},d=structuredClone(m.defaultWireDraft);d.style.phaseMode='auto';assert.equal(m.resolvePhaseColor(p.devices,end,to,d),d.phaseColors.L1);const n=m.catalog.find(x=>x.contacts.some(c=>/^N[12]?$/.test(c.name)));assert.ok(n);const nc=n.contacts.find(c=>/^N[12]?$/.test(c.name));p.devices.push(device('n',n.id,400,0));const ne={device:'n',side:nc.side,pole:m.contactsOn(n,nc.side).indexOf(nc)};assert.equal(m.resolvePhaseColor(p.devices,ne,ne,d),d.phaseColors.N);assert.equal(m.resolvePhaseColor(p.devices,end,ne,d),d.color);});
test('empty free project has no equipment, wires, or rails',()=>{const p=m.blankProject('Новый проект','free');assert.equal(p.devices.length,0);assert.equal(p.wires.length,0);assert.equal(m.projectEnclosure(round(p)).rails.length,0);assert.equal(m.projectEnclosure(p).free,true);});

test('mark is directly after ferrule and stays on reserved straight lead',()=>{const p=fixture(),w=wire('mark',1,e('a','bottom'),e('b'));p.wires=[w];for(const end of ['start','end']){const g=m.terminalGeometry(p.devices,w,end,p.wires),m1=m.wireMarkGeometry(p.devices,w,end,p.wires);assert.ok(g.markStart>=g.collarStart+g.collarLength);assert.ok(g.lead>=g.markStart+g.markLength);assert.equal(m1.point.x,g.x);assert.equal(m1.angle,90);assert.ok(m1.length>0);}});
test('bundle lanes separate with adjustable spacing and auto phase inherits only declared connection',()=>{const p=fixture(),w=wire('a',1,e('a','bottom'),e('b'),{bundle:{name:'A',axis:'x',position:45}}),v=wire('b',2,e('a','bottom'),e('c'),{bundle:{name:'A',axis:'x',position:45}});w.style={...w.style,phaseMode:'L2',laneSpacing:6};v.style={...v.style,laneSpacing:6};p.wires=[w,v];assert.equal(m.wireLane(v,p.wires)-m.wireLane(w,p.wires),6);const d=structuredClone(m.defaultWireDraft);d.style.phaseMode='auto';assert.equal(m.resolvePhaseColor(p.devices,v.from,v.to,d,[w]),d.phaseColors.L2);d.style.phaseMode='PE';assert.equal(m.resolvePhaseColor(p.devices,v.from,v.to,d),d.phaseColors.PE);});
test('moving segment produces orthogonal manual route and preserves endpoints',()=>{const p=fixture(),w=wire('segment',1,e('a','bottom'),e('b'));p.wires=[w];const route=m.wireRoute(p.devices,w,p),a=m.terminalGeometry(p.devices,w,'start',p.wires).points.length,b=m.terminalGeometry(p.devices,w,'end',p.wires).points.length,i=a-1;const shifted=m.shiftWireSegment(route,i,8,a,b);assert.ok(shifted.length);const result=m.wireRoute(p.devices,{...w,waypoints:shifted},p);assert.deepEqual(result[0],route[0]);assert.deepEqual(result.at(-1),route.at(-1));assert.ok(result.slice(1).every((v,i)=>v.x===result[i].x||v.y===result[i].y));});
test('repeated vertical segment shifts keep route points and endpoints stable',()=>{
  const p=fixture(),w=wire('shift',1,e('a','bottom'),e('b'));p.wires=[w];
  const route=m.wireRoute(p.devices,w,p),ends=[route[0],route.at(-1)];
  const start=m.terminalGeometry(p.devices,w,'start',p.wires).points.length,end=m.terminalGeometry(p.devices,w,'end',p.wires).points.length;
  const vertical=r=>r.findIndex((v,i)=>i>=start-1&&i+1<=r.length-end&&v.x===r[i+1].x&&v.y!==r[i+1].y);
  assert.ok(vertical(route)>=0);
  let current=route,waypoints=[];
  for(const delta of [8,-8,8,-8,8,-8]){
    waypoints=m.shiftWireSegment(current,vertical(current),delta,start,end);
    assert.ok(waypoints.length);
    current=m.wireRoute(p.devices,{...w,waypoints},p);
    assert.equal(current.length,route.length);
    assert.deepEqual([current[0],current.at(-1)],ends);
    assert.ok(current.slice(1).every((v,i)=>v.x===current[i].x||v.y===current[i].y));
  }
  assert.deepEqual(current,route);
  const q=round({...p,wires:[{...w,waypoints}]});assert.deepEqual(q.wires[0].waypoints,waypoints);assert.deepEqual(m.wireRoute(q.devices,q.wires[0],q),current);assert.deepEqual(round(q),q);
});

const manifest=(figures,version=2)=>({name:'package.json',text:JSON.stringify({format:'panel-workbench-figures',version,figures})});
test('batch import resolves external SVG and per-variant artwork, preserves contacts and reports brands',()=>{const f={...figure,svg:undefined,svgFile:'base.svg',variants:[{...figure.variants[0],svgFile:'variant.svg'}]};const files=[manifest([f]),{name:'base.svg',text:svg},{name:'variant.svg',text:svg}];const plan=m.prepareFigureImport(files);assert.equal(plan.added,1);assert.equal(plan.variants,1);assert.equal(plan.brands.Maker,2);assert.equal(plan.figures[0].svg,svg);assert.equal(plan.figures[0].variants[0].svg,svg);assert.deepEqual(plan.figures[0].contacts,figure.contacts);assert.equal(m.prepareFigureImport(files,plan.figures).unchanged,1);});
test('batch merges old and new manifests atomically, rejects conflicting revision and broken assets',()=>{const f=m.validateFigure(figure),g={...f,id:'another',code:'A1'};const p=m.prepareFigureImport([manifest([f],1),{...manifest([g],1),name:'other.json'}]);assert.equal(p.added,2);assert.throws(()=>m.prepareFigureImport([manifest([{...g,id:f.id}],1)],[f]),/Конфликт/);assert.throws(()=>m.prepareFigureImport([manifest([{...f,svg:undefined,svgFile:'missing.svg'}])]),/Не найден SVG/);assert.throws(()=>m.prepareFigureImport([manifest([f],1),{name:'orphan.svg',text:svg}]),/SVG без ссылки/);assert.throws(()=>m.prepareFigureImport([manifest([{...f,svg:undefined,svgFile:'a.svg'}]),{name:'a.svg',text:'<svg><script>bad</script></svg>'}]),/SVG/);});

test('catalog classifies imported manufacturer aliases and device categories',()=>{assert.equal(m.catalogBrand({name:'WB-LED WirenBoard',brand:'WirenBoard'}),'Wiren Board');assert.equal(m.catalogBrand({name:'HDR-60 Mean Well',brand:'Блоки питания'}),'Mean Well');assert.equal(m.catalogType({name:'1P 6kA Systeme9',category:'Защита',source:'Автоматические выключатели Systeme9'}),'Автоматические выключатели');assert.equal(m.catalogType({name:'АВДТ 1P+N',category:'Защита'}),'АВДТ');});
test('Visio SVG local use accepted but external or executable use rejected',()=>{assert.ok(m.validateSvg('<svg xmlns="http://www.w3.org/2000/svg"><defs><path id="p" d="M0 0L1 1"/></defs><use href="#p"/></svg>'));assert.throws(()=>m.validateSvg('<svg><use href="https://example.com/a.svg#p"/></svg>'));assert.throws(()=>m.validateSvg('<svg><use href="#p" onload="alert(1)"/></svg>'));});
test('embedded catalog is available without import, migrates exact copies and preserves user edits',()=>{const f=m.validateFigure(figure),g={...f,id:'user-copy'};m.registerEmbeddedFigures(m.exportFigureLibrary([...testBase,f]));try{assert.ok(m.catalog.some(x=>x.id===f.id&&!x.customId));const p=m.blankProject('test','free');p.customFigures=[f,g];p.devices=[device('a',f.id,0,0)];const q=round(p);assert.deepEqual(q.customFigures,[g]);assert.equal(q.devices[0].model,f.id);assert.equal(m.prepareFigureImport([manifest([f],1)]).unchanged,1);assert.equal(m.prepareFigureImport([manifest([f],1)]).added,0);const changed={...f,name:'Edited'};p.customFigures=[changed];assert.deepEqual(round(p).customFigures,[changed]);m.setCustomFigures([changed]);assert.equal(m.catalog.filter(x=>x.id===f.id).length,1);assert.equal(m.getModel(f.id).name,'Edited');}finally{m.registerEmbeddedFigures(m.exportFigureLibrary(testBase));}});
test('marquee selects fully contained visible unlocked devices only',()=>{const p=fixture();p.layers.push({...m.defaultLayer,id:'locked',locked:true});p.devices[2].layerId='locked';assert.deepEqual(m.devicesInRectangle(p,{x:-1,y:-1},{x:200,y:200}),['a','b']);assert.deepEqual(m.devicesInRectangle(p,{x:80,y:200},{x:-1,y:-1}),['a','b']);});
test('group translation preserves geometry and internal manual points, rejects overlap',()=>{const p=fixture();p.wires=[wire('w',1,e('a','bottom'),e('b'),{waypoints:[{x:40,y:80}]})];const q=m.translateSelection(p,['a','b'],{x:0,y:200});assert.ok(q);assert.equal(q.devices[0].y,200);assert.equal(q.devices[1].y,300);assert.deepEqual(q.wires[0].waypoints,[{x:40,y:280}]);assert.equal(m.translateSelection(p,['a','b'],{x:60,y:0}),undefined);assert.deepEqual(round(q),q);});
test('duplicate selection remaps internal endpoints, preserves original and chooses unique labels and indices',()=>{const p=fixture();p.devices[0].label='QF1';p.devices[1].label='QF2';p.devices[2].x=400;p.wires=[wire('w',1,e('a','bottom'),e('b'),{waypoints:[{x:40,y:80}]}),wire('external',2,e('a','bottom'),e('c'))];const q=m.duplicateSelection(p,['a','b']);assert.ok(q);assert.equal(q.project.devices.length,5);assert.equal(q.project.wires.length,3);assert.equal(q.project.wires[2].from.device,q.ids[0]);assert.equal(q.project.wires[2].to.device,q.ids[1]);assert.equal(q.project.wires[2].index,3);assert.notEqual(q.project.devices[3].label,'QF1');assert.deepEqual(round(q.project),q.project);});
test('variant replacement remaps contact IDs, preserves location, rejects unrelated or locked models',()=>{const f=m.validateFigure({...figure,attributes:{'Номинал':'16'},variants:[{...figure.variants[0],attributes:{'Номинал':'20'}}]});m.setCustomFigures([f]);const p=m.blankProject('test','free');p.customFigures=[f];p.devices=[device('a',f.id,0,0),device('b','mcb1',60,100)];p.wires=[wire('w',1,{device:'a',side:'bottom',pole:0,contactId:'pin-b'},e('b'))];const q=m.changeEquipmentVariant(p,'a',f.id+'--sku');assert.ok(q);assert.equal(q.devices[0].model,f.id+'--sku');assert.equal(q.devices[0].x,0);assert.equal(q.wires[0].from.contactId,'pin-b');assert.equal(m.getModel(f.id+'--sku').attributes['Номинал'],'20');assert.deepEqual(round(q),q);assert.equal(m.changeEquipmentVariant(p,'a','mcb2'),undefined);});
test('maze router navigates multiple alternating barriers deterministically',()=>{const a={x:0,y:0},b={x:100,y:0},rects=[{x:15,y:-18,width:20,height:30},{x:40,y:-12,width:20,height:30},{x:65,y:-18,width:20,height:30}];const r=m.avoidRectangles(a,b,rects);assert.deepEqual(r[0],a);assert.deepEqual(r.at(-1),b);assert.ok(r.slice(1).every((q,i)=>m.segmentClear(r[i],q,rects)));assert.deepEqual(m.avoidRectangles(a,b,rects),r);});
test('route traffic separates coincident parallel channels',()=>{const a={x:0,y:0},b={x:100,y:0},traffic=[{a:{x:10,y:0},b:{x:90,y:0}}];const r=m.avoidRectangles(a,b,[],traffic,5);assert.ok(r.some(p=>Math.abs(p.y)>=5));assert.deepEqual(r[0],a);assert.deepEqual(r.at(-1),b);});
test('imported orthogonal route and endpoint markings roundtrip and adapt after a device moves',()=>{const p=fixture();const a=m.contactPoint(p.devices,e('a','bottom')),b=m.contactPoint(p.devices,e('b'));const points=[a,{x:a.x,y:80},{x:b.x,y:80},b];const w=wire('source',1,e('a','bottom'),e('b'),{sourceRoute:points,sourceEndLabels:{start:'KV-1',end:'QF2'},waypoints:points.slice(1,-1)});p.wires=[w];const q=round(p);assert.deepEqual(q.wires[0].sourceRoute,points);assert.deepEqual(m.wireRoute(q.devices,q.wires[0],q),points);assert.equal(m.wireLabel(q.devices,q.wires[0],q.wires,'start'),'KV-1');q.devices[1].x+=30;const r=m.wireRoute(q.devices,q.wires[0],q);assert.notDeepEqual(r,points);assert.deepEqual(r.at(-1),m.contactPoint(q.devices,q.wires[0].to));});
test('project-only graphic fixtures retain contacts, can overlay equipment, and keep source position',()=>{const f=m.validateFigure({...figure,id:'source-graphic',graphic:true});m.setCustomFigures([f]);const p=m.blankProject('source','free');p.customFigures=[f];p.devices=[device('a',f.id,0,0),device('b','mcb1',0,0)];assert.equal(m.getModel(f.id).graphic,true);assert.deepEqual(round(p),p);});
test('frame validates independent rail positions, width and stand dimensions; rejects overlap',()=>{const f=m.validateFrame(m.defaultFrame);assert.equal(f.rails.length,9);assert.equal(m.railBounds(f,f.rails[0]).width,614);assert.throws(()=>m.validateFrame({...f,rails:[{id:'a',y:40,height:35},{id:'b',y:50,height:35}]}));assert.throws(()=>m.validateFrame({...f,width:20}));});
test('frame edits move mounted equipment by rail delta and preserve internal wire route, deletion keeps equipment',()=>{const p=m.blankProject('frame','free'),f=m.validateFrame({...m.defaultFrame,width:200,height:300,railLeft:15,railRight:15,rails:[{id:'one',y:50,height:35},{id:'two',y:150,height:35}]});const frame={...device('frame','visio-1-7726',0,0),frame:f,label:''};p.devices=[frame,device('a','mcb1',30,20),device('b','mcb1',70,20),device('c','mcb1',30,120)];p.wires=[wire('w',1,e('a','bottom'),e('b','bottom'),{waypoints:[{x:39,y:90},{x:79,y:90}]})];const q=m.changeFrame(p,'frame',{...f,width:240,standWidth:35,rails:[{...f.rails[0],y:70},f.rails[1]]});assert.equal(q.devices[1].y,40);assert.equal(q.devices[3].y,120);assert.equal(q.wires[0].waypoints[0].y,110);assert.equal(m.deviceModel(q.devices[0]).width,240);assert.deepEqual(round(q),q);const r=m.changeFrame(q,'frame',{...q.devices[0].frame,rails:[]});assert.equal(r.devices.length,4);assert.equal(r.wires.length,1);});
test('existing static frame converts to editable geometry with separate rail merged and no wires lost',()=>{const p=m.blankProject('frame','free');p.devices=[device('frame','visio-1-7726',0,0),device('rail','visio-1-7661',30,1010),device('a','mcb1',30,20)];const q=m.convertFrame(p,'frame');assert.ok(q.devices[0].frame);assert.equal(q.devices[0].frame.rails.length,7);assert.equal(q.devices.length,2);assert.deepEqual(round(q),q);});
test('parameterized bus preserves original connected contact IDs and coordinates on conversion',()=>{const p=m.blankProject('bus','free');const n=device('bus','visio-1-11358',10,10),a=device('a','mcb1',100,100);p.devices=[n,a];const base=m.deviceModel(n),c=base.contacts[0],endpoint={device:n.id,side:c.side,pole:0,contactId:c.id};p.wires=[wire('w',1,endpoint,e('a'))];const b=m.busFromDevice(n),q=m.changeBus(p,n.id,b);assert.equal(b.role,'neutral');assert.deepEqual(m.contactPoint(p.devices,endpoint),m.contactPoint(q.devices,q.wires[0].from));assert.equal(q.wires[0].from.contactId,c.id);assert.equal(m.deviceModel(q.devices[0]).code,'');assert.equal(m.equipmentSummary(q).find(r=>r.id.startsWith(n.model+'::')).code,'');assert.deepEqual(round(q),q);});
test('bus edits retain contact ID and update wire endpoints; connected contact removal rejected',()=>{const p=m.blankProject('bus','free'),d=device('bus','visio-1-11358',0,0);p.devices=[d,device('a','mcb1',100,100)];const b=m.busFromDevice(d);p.wires=[wire('w',1,{device:d.id,side:'bottom',pole:1,contactId:b.contacts[1].id},e('a'))];const q=m.changeBus(p,d.id,b);const next=m.changeBus(q,d.id,{...b,pitch:25,side:'top',contactY:0});assert.equal(next.wires[0].from.contactId,b.contacts[1].id);assert.equal(next.wires[0].from.side,'top');assert.equal(m.contactPoint(next.devices,next.wires[0].from).x,b.firstX+25);assert.throws(()=>m.changeBus(q,d.id,m.resizeBusContacts(b,1)),/подключён/);assert.throws(()=>m.validateBus({...b,width:1}));assert.deepEqual(round(next),next);});
test('comb pole count/teeth and dimensions are instance-specific without synthetic SKU',()=>{const p=m.blankProject('comb','free'),d=device('comb','visio-1-4993',0,0);p.devices=[d];const b=m.busFromDevice(d);assert.equal(b.kind,'comb');assert.equal(b.poles,4);const edited={...m.resizeBusContacts(b,14),width:260,poles:3};const q=m.changeBus(p,d.id,edited);assert.equal(m.deviceModel(q.devices[0]).contacts.length,14);assert.equal(m.deviceModel(q.devices[0]).width,260);assert.equal(m.deviceModel(q.devices[0]).code,'');assert.deepEqual(round(q),q);assert.equal(m.getModel(d.model).width,216.355);});
test('cross module 4×15 converts to independent rows, keeps size and produces no invented SKU',()=>{const p=m.blankProject('cross','free'),d=device('cross','visio-1-10998',0,0);p.devices=[d];const q=m.convertCross(p,d.id),c=q.devices[0].cross;assert.equal(c.rows.length,4);assert.equal(c.rows.reduce((n,r)=>n+r.contacts.length,0),60);assert.equal(m.deviceModel(q.devices[0]).code,'');assert.deepEqual(round(q),q);assert.equal(m.equipmentSummary(q)[0].count,1);});
test('cross conversion preserves sparse imported ports, absorbs cover, protects connected row',()=>{const f=m.validateFigure({...figure,id:'cross-source',name:'Блок шин 3L+PEN 4×7',width:65.265,height:87.265,graphic:true,contacts:[{id:'p0',name:'X3',x:8.632,y:37.132,side:'top'},{id:'p1',name:'X4',x:8.632,y:59.132,side:'bottom'},{id:'p2',name:'X5',x:8.632,y:81.132,side:'bottom'}],snapPoints:[],snapLines:[],variants:[]});const cover=m.validateFigure({...f,id:'cover',name:'Крышка 4×7',width:59,height:87,contacts:[]});m.setCustomFigures([f,cover]);const p=m.blankProject('cross','free');p.customFigures=[f,cover];p.devices=[device('cross',f.id,0,0),device('cover',cover.id,3,0),device('a','mcb1',100,100)];p.wires=[wire('w1',1,{device:'cross',side:'top',pole:0,contactId:'p0'},e('a')),wire('w2',2,{device:'cross',side:'bottom',pole:0,contactId:'p1'},e('a','bottom'))];const before=p.wires.map(w=>m.contactPoint(p.devices,w.from)),q=m.convertCross(p,'cross'),c=q.devices[0].cross;assert.equal(q.devices.length,2);assert.equal(c.cover,true);assert.equal(c.rows.length,4);assert.deepEqual(q.wires.map(w=>m.contactPoint(q.devices,w.from)),before);assert.equal(q.wires[0].from.contactId,'p0');assert.throws(()=>m.changeCross(q,'cross',{...c,rows:c.rows.filter(r=>!r.contacts.some(p=>p.id==='p0'))}),/подключён/);const next=m.changeCross(q,'cross',{...c,cover:false,rows:c.rows.map(r=>r.contacts.some(p=>p.id==='p0')?{...r,y:r.y+2}:r)});assert.equal(m.contactPoint(next.devices,next.wires[0].from).y,37.132+2);assert.equal(next.wires.length,2);assert.deepEqual(round(next),next);});
test('cross module rejects row overlap and duplicate port IDs, supports contact count change',()=>{const d=device('cross','visio-1-10998',0,0),c=m.crossFromDevice(d);assert.throws(()=>m.validateCross({...c,rows:[c.rows[0],{...c.rows[1],y:c.rows[0].y}]}),/перекрываться/);const r=m.resizeCrossContacts(c.rows[0],10);assert.equal(r.contacts.length,10);assert.equal(r.contacts[0].id,c.rows[0].contacts[0].id);assert.throws(()=>m.validateCross({...c,rows:[c.rows[0],{...c.rows[1],contacts:c.rows[0].contacts}]}),/уникальных/);});
test('terminal assembly uses manufacturer SKU dimensions and preserves connected part IDs on reorder',()=>{
 const model='dkc-vpr-1-5-gy',blue='dkc-vpr-1-5-bu',p=m.blankProject('terminals','free');
 const first=m.changeTerminalAssembly(p,'assembly-1',[{id:'a',model},{id:'b',model:blue}],'XT1','base').project;
 assert.equal(first.devices[1].x-first.devices[0].x,3.5);assert.equal(first.devices[1].label,'XT1:2');
 first.wires=[{id:'w',from:{device:'a',side:'top',pole:0,contactId:'p1'},to:{device:'b',side:'bottom',pole:0,contactId:'p2'},color:'#344055',section:1.5,index:1,layerId:'base'}];
 const changed=m.changeTerminalAssembly(first,'assembly-1',[{id:'b',model:blue},{id:'a',model},{id:'c',model}],'XT1','base').project;
 assert.equal(changed.devices.find(d=>d.id==='a').label,'XT1:2');assert.deepEqual(changed.wires,first.wires);
 assert.deepEqual(round(changed),changed);assert.equal(m.equipmentSummary(changed).find(r=>r.code==='VPR-1.5-GY').count,2);
 assert.throws(()=>m.changeTerminalAssembly(changed,'assembly-1',[{id:'b',model:blue}],'XT1','base'),/подключённую/);
 const duplicate=m.duplicateSelection(changed,['a','b','c']);assert.ok(duplicate);assert.notEqual(duplicate.project.devices.at(-1).assembly,'assembly-1');
});
test('official terminal snapshot has unique SKUs, complete direct-rail terminal dimensions and distinct SVG model IDs',()=>{
 const records=m.terminalCatalog;assert.equal(new Set(records.map(r=>r.brand+':'+r.code.toLowerCase())).size,records.length);
 for(const [brand,expected] of [['DKC',206],['EKF',136]]){
  const terms=records.filter(r=>r.brand===brand&&r.kind==='terminal');assert.equal(terms.length,expected);assert.ok(terms.every(r=>m.terminalPlaceable(r)&&r.ports>0));
  const models=m.terminalModels(brand).filter(model=>terms.some(r=>r.code===model.code));assert.equal(models.length,expected);assert.equal(new Set(models.map(x=>x.id)).size,expected);
  for(const model of models){const r=m.terminalProduct(brand,model.code);assert.equal(model.width,r.width);assert.equal(model.height,r.length);assert.equal(model.contacts.length,r.ports);assert.ok(model.contacts.every(c=>c.x>=0&&c.x<=model.width&&c.y>=0&&c.y<=model.height));assert.ok(model.artwork.image.startsWith('data:image/svg+xml'));assert.ok(model.source.startsWith('https://'));}
 }
 assert.notEqual(m.terminalModels('EKF').find(x=>x.code==='plc-jxb-2.4/35gy').id,m.terminalModels('EKF').find(x=>x.code==='plc-jxb-2-4/35gy').id);
 assert.equal(m.getModel('dkc-vpr-2-5-twin-gy').contacts[2].y,53.7);
});
test('terminal accessory BOM positions persist, aggregate, reorder and duplicate without occupying DIN space',()=>{
 const p=m.blankProject('extras','free'),parts=[{id:'a',model:'dkc-vpr-1-5-gy'},{id:'b',model:'dkc-vpr-1-5-bu'},{id:'stop',model:'dkc-uk-e'}];
 const extras=[{brand:'DKC',code:'SBF-2-3.5',count:2},{brand:'DKC',code:'UK-E',count:1},{brand:'EKF',code:'zb-st-1.5-0',count:3}];
 const q=m.changeTerminalAssembly(p,'assembly',parts,'XT1','base',extras).project;
 assert.deepEqual(round(q),q);assert.equal(q.devices.length,3);assert.equal(q.devices[2].x-q.devices[0].x,7);
 const bom=m.equipmentSummary(q);assert.equal(bom.find(r=>r.code==='UK-E').count,2);assert.equal(bom.find(r=>r.code==='SBF-2-3.5').count,2);assert.equal(bom.find(r=>r.code==='zb-st-1.5-0').count,3);
 const reordered=m.changeTerminalAssembly(q,'assembly',[parts[2],parts[1],parts[0]],'XT1','base').project;assert.deepEqual(reordered.devices[0].terminalExtras,extras);assert.equal(reordered.devices.filter(d=>d.terminalExtras).length,1);
 const dup=m.duplicateSelection(reordered,reordered.devices.map(d=>d.id));assert.ok(dup);assert.equal(m.equipmentSummary(dup.project).find(r=>r.code==='SBF-2-3.5').count,4);
 assert.throws(()=>m.validateTerminalExtras([{brand:'DKC',code:'not-a-real-sku',count:1}]));
 assert.throws(()=>m.validateTerminalExtras([{brand:'DKC',code:'VPR-1.5-GY',count:1}]));
 assert.throws(()=>m.validateTerminalExtras([{brand:'DKC',code:'SBF-2-3.5',count:0}]));
 assert.throws(()=>m.validateTerminalExtras([extras[0],extras[0]]));
});
test('accessory candidate matches source SKU explicitly, not arbitrary same-brand equipment',()=>{
 const plate=m.terminalProduct('EKF','sak-st-1.5/2.5'),model=m.terminalModels('EKF').find(m=>m.code==='plc-jxb-st-1.5');assert.ok(m.accessoryMatches(plate,[model]));assert.equal(m.accessoryMatches(plate,[m.getModel('dkc-vpr-1-5-gy')]),false);
});
test('end plate with official thickness and exact host match gets explicitly schematic envelope, not fabricated dimensions',()=>{
 const r=m.terminalProduct('DKC','D-TUR-16'),d=m.terminalDrawableRecord(r);assert.equal(r.length,undefined);assert.equal(d.width,2.2);assert.equal(d.length,m.terminalProduct('DKC','TUR-16').length);assert.equal(d.envelope,true);
 assert.ok(m.terminalModels('DKC').find(x=>x.code===r.code).parameters.includes('условная длина'));
 assert.equal(m.terminalDrawableRecord(m.terminalProduct('DKC','SBF-2-3.5')),undefined);
});
test('local CAD visual overlay changes artwork only and survives catalog resets',()=>{
 const old=m.getModel('dkc-vpr-1-5-gy'),source='https://www.dkc.ru/ru/support/drawings/3000362/';
 const v={brand:'DKC',code:'VPR-1.5-GY',width:3.5,height:45.5,cadWidth:3.5,cadLength:45.2,source,license:'Local test fixture',svg:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 3.5 45.5"><rect x="0" y="0" width="3.5" height="45.2" fill="#456"/></svg>'};
 const pack=visuals=>JSON.stringify({format:'din-studio-terminal-visuals',version:1,visuals});
 m.registerTerminalVisuals(pack([v]));const model=m.getModel(old.id);
 assert.equal(m.terminalVisualCount(),1);assert.notEqual(model.artwork.image,old.artwork.image);assert.deepEqual(model.contacts,old.contacts);assert.equal(model.id,old.id);assert.equal(model.width,old.width);assert.equal(model.height,old.height);assert.equal(model.attributes['Источник визуала'],source);
 m.setCustomFigures([]);assert.equal(m.getModel(old.id).artwork.image,model.artwork.image);
 assert.throws(()=>m.registerTerminalVisuals(pack([{...v,cadLength:36}])));assert.equal(m.terminalVisualCount(),1);
 assert.throws(()=>m.registerTerminalVisuals(pack([{...v,svg:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 45.5"><rect width="4" height="45.5"/></svg>'}])));
 assert.throws(()=>m.registerTerminalVisuals(pack([{...v,svg:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 3.5 45.5"><script>alert(1)</script></svg>'}])));
 assert.throws(()=>m.registerTerminalVisuals(pack([{...v,code:'UNKNOWN'}])));
 assert.throws(()=>m.registerTerminalVisuals(pack([v,v])));
 m.registerTerminalVisuals(pack([]));assert.equal(m.terminalVisualCount(),0);assert.equal(m.getModel(old.id).artwork.image,old.artwork.image);
});
test('CAD port hints are opt-in per existing instance and default only on new terminals',()=>{
 const model=m.getModel('dkc-vpr-2-5-twin-gy'),v={brand:'DKC',code:model.code,width:model.width,height:model.height,cadWidth:5.15,cadLength:60.64,source:'https://www.dkc.ru/ru/support/drawings/2248831/',license:'local fixture',svg:`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${model.width} ${model.height}"><rect width="${model.width}" height="${model.height}"/></svg>`,portHints:[{id:'p1',x:2.81,y:7.09,side:'top'},{id:'p2',x:2.81,y:17.41,side:'top'},{id:'p3',x:2.82,y:55.01,side:'bottom'}],portHintBasis:'reviewed fixture'};
 const pack=visuals=>JSON.stringify({format:'din-studio-terminal-visuals',version:1,visuals});m.registerTerminalVisuals(pack([v]));
 const a=device('a',model.id,10,10);assert.deepEqual(m.deviceModel(a).contacts,model.contacts);
 const b=m.withNewTerminalPorts(device('b',model.id,30,10));assert.equal(b.terminalPorts.source,'cad');assert.equal(m.deviceModel(b).contacts[1].side,'top');
 const p=m.blankProject('port fixture','free');p.devices=[a,b];p.wires=[{id:'w',from:{device:'a',side:'bottom',pole:0,contactId:'p2'},to:{device:'b',side:'top',pole:0,contactId:'p1'},color:'#344055',section:1.5,index:1,layerId:'base',sourceRoute:[m.contactPoint(p.devices,{device:'a',side:'bottom',pole:0,contactId:'p2'}),m.contactPoint(p.devices,{device:'b',side:'top',pole:0,contactId:'p1'})]}];
 const q=m.changeTerminalPorts(p,'a',m.terminalCadLayout(model));assert.equal(q.wires[0].from.contactId,'p2');assert.equal(q.wires[0].from.side,'top');assert.equal(q.wires[0].from.pole,1);assert.equal(q.wires[0].sourceRoute,undefined);assert.deepEqual(m.contactPoint(q.devices,q.wires[0].from),{x:12.81,y:27.41});
 assert.deepEqual(round(q),q);
 const lock={...p,layers:[{...m.defaultLayer},{id:'locked',name:'locked',hidden:false,locked:true,exclude:false}],wires:p.wires.map(w=>({...w,layerId:'locked'}))};assert.throws(()=>m.changeTerminalPorts(lock,'a',m.terminalCadLayout(model)),/заблокирован/);
 const bad={source:'manual',ports:v.portHints.map((p,i)=>i===1?{...p,x:v.portHints[0].x,y:v.portHints[0].y}:p)};assert.throws(()=>m.validateTerminalPorts(bad,model),/совпадают/);
 assert.throws(()=>m.validateTerminalPorts({source:'manual',ports:v.portHints.slice(0,2)},model));
 assert.throws(()=>m.validateTerminalPorts({source:'manual',ports:v.portHints.map((p,i)=>i===1?{...p,id:'unknown'}:p)},model));
 const reset=m.changeTerminalPorts(q,'a',undefined);assert.equal(reset.devices[0].terminalPorts,undefined);assert.equal(reset.wires[0].from.side,'bottom');assert.equal(reset.wires[0].from.contactId,'p2');
 const newGroup=m.changeTerminalAssembly(m.blankProject('row','free'),'assembly-1',[{id:'c',model:model.id}], 'XT1','base').project;assert.equal(newGroup.devices[0].terminalPorts.source,'cad');
 m.registerTerminalVisuals(pack([]));assert.deepEqual(round(q),q);assert.equal(m.contactPoint(q.devices,q.wires[0].from).y,27.41);
});
test('shiftWireSegment tolerance merges shifted span into a nearby bend',()=>{
  const points=[{x:0,y:0},{x:0,y:20},{x:30,y:20},{x:30,y:40},{x:60,y:40},{x:60,y:60}];
  assert.deepEqual(m.shiftWireSegment(points,1,18,1,1,3),[{x:0,y:40},{x:60,y:40}]);
});
test('shiftWireSegment keeps four inner bends when tolerance is too small',()=>{
  const points=[{x:0,y:0},{x:0,y:20},{x:30,y:20},{x:30,y:40},{x:60,y:40},{x:60,y:60}];
  assert.deepEqual(m.shiftWireSegment(points,1,18,1,1,1),[{x:0,y:38},{x:30,y:38},{x:30,y:40},{x:60,y:40}]);
});
test('shiftWireSegment tolerance behaves the same under x/y reflection',()=>{
  const swap=p=>({x:p.y,y:p.x});
  const points=[{x:0,y:0},{x:0,y:20},{x:30,y:20},{x:30,y:40},{x:60,y:40},{x:60,y:60}].map(swap);
  assert.deepEqual(m.shiftWireSegment(points,1,18,1,1,3),[{x:40,y:0},{x:40,y:60}]);
  assert.deepEqual(m.shiftWireSegment(points,1,18,1,1,1),[{x:38,y:0},{x:38,y:30},{x:40,y:30},{x:40,y:60}]);
});

test('DIN-0011C: refuse equipment bound to a duct in JSON',()=>{
  const {project,mount}=m.createMount(fixture(),{kind:'duct',name:'Канал',x:0,y:0,width:200,height:40});
  const saved=round(project);
  assert.deepEqual(saved.mounts,[mount]);
  saved.devices[0].mountId=mount.id;
  assert.throws(()=>round(saved),/кабельному каналу/);
});
test('DIN-0011C: overlapping duct moves independently from devices and manual wires',()=>{
  const p=fixture();
  p.wires=[{...wire('duct-wire',1,e('a','bottom'),e('b')),waypoints:[{x:20,y:85}]}];
  const raw={kind:'duct',name:'Канал',x:0,y:0,width:200,height:200};
  assert.throws(()=>m.createMount(p,{...raw,height:0}));
  const {project,mount}=m.createMount(p,raw);
  assert.deepEqual(m.mountAttachments(project,mount),[]);
  const changed=m.changeMount(project,mount.id,{...mount,x:25,width:40}).project;
  assert.deepEqual(changed.devices,p.devices);
  assert.deepEqual(changed.wires,p.wires);
  const copy=m.duplicateMount(changed,mount.id);
  assert.notEqual(copy.mount.id,mount.id);
  assert.deepEqual(m.removeMount(copy.project,copy.mount.id).project.mounts,changed.mounts);
});
test('DIN-0012: hidden base keeps the demo wire on din-wires visible',()=>{
  const p=m.exampleProject();
  assert.deepEqual(p.layers.map(l=>[l.id,l.name]),[['base','Автоматика'],['din-case','Щит'],['din-ducts','Кабельные каналы'],['din-wires','Провода']]);
  assert.equal(p.wires[0].layerId,'din-wires');
  assert.equal(m.visibleWire(p,p.wires[0]),true);
  p.layers.find(l=>l.id==='base').hidden=true;
  assert.equal(m.visibleWire(p,p.wires[0]),true);
});
test('DIN-0012: locked base excludes demo devices from marquee selection',()=>{
  const p=m.exampleProject(),lo={x:-1e9,y:-1e9},hi={x:1e9,y:1e9};
  assert.deepEqual(m.devicesInRectangle(p,lo,hi),p.devices.map(d=>d.id));
  p.layers.find(l=>l.id==='base').locked=true;
  assert.deepEqual(m.devicesInRectangle(p,lo,hi),[]);
});
test('DIN-0012: upgrade single-layer projects once and keep manual wire assignments',()=>{
  const p=fixture();
  p.layers=[{...m.defaultLayer}];
  p.wires=[{...wire('legacy',1,e('a','bottom'),e('b')),layerId:'base'}];
  const next=round(p);
  assert.equal(next.layers.length,4);
  assert.equal(next.wires[0].layerId,'din-wires');
  next.wires[0].layerId='base';
  assert.deepEqual(round(next),next);
  p.layers[0].locked=true;
  assert.equal(round(p).wires[0].layerId,'base');
});
