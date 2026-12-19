import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { fileURLToPath } from 'node:url';
const source=fs.readFileSync(new URL('../src/model.ts',import.meta.url),'utf8').replace("import equipmentLibrary from './equipment-library.json';",'const equipmentLibrary = '+fs.readFileSync(new URL('../src/equipment-library.json',import.meta.url),'utf8')+';').replace("import terminalCatalogData from './terminal-catalog.json';",'const terminalCatalogData = '+fs.readFileSync(new URL('../src/terminal-catalog.json',import.meta.url),'utf8')+';');
const js=stripTypeScriptTypes(source,{mode:'strip'});
const m=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));
const testBase = [ ['mcb1',18,1],['mcb2',36,2],['mcb3',54,3],['rcd4',72,4] ].map(([id,width,poles])=>({id,name:id,brand:'Test fixture',series:'',category:'Test fixture',code:id,prefix:'QF',width,height:60,svg:'<svg xmlns="http://www.w3.org/2000/svg"><rect width="18" height="60"/></svg>',source:'test only',license:'test',contacts:['top','bottom'].flatMap(side=>Array.from({length:poles},(_,pole)=>({side,id:side+'-'+pole,x:(pole+.5)*width/poles,y:side==='top'?0:60,name:String(pole*2+(side==='top'?1:2))}))),snapPoints:[],snapLines:[],variants:[]}));
m.registerEmbeddedFigures(m.exportFigureLibrary(testBase));
m.setCustomFigures([]);
const device=(id,model,x,y,layerId='base')=>({id,model,x,y,layerId,label:id,notes:''});
const panel=overrides=>({...m.blankProject('panel-test','panel'),panel:{...m.defaultPanel,...overrides}});
const railsOf=board=>board.panelParts.filter(part=>part.kind==='rail');
const railCenter=part=>part.y+9;
const onGrid=(x,part,pitch)=>Math.abs(((x-part.x)/pitch)-Math.round((x-part.x)/pitch))<1e-9;

test('panel: device snaps to a module slot on the nearest DIN rail',()=>{
  const board=m.projectEnclosure(panel());
  const rails=railsOf(board);
  assert.ok(rails.length>=2);
  const model=m.getModel('mcb2');
  const target=rails[1];
  const point=m.positionDevice({x:target.x+47,y:railCenter(target)+20},model,true,board);
  assert.ok(point);
  assert.equal(point.y,railCenter(target)-model.height/2);
  assert.ok(onGrid(point.x,target,board.pitch),'x должен стоять на модульной сетке');
  assert.ok(point.x>=target.x&&point.x+model.width<=target.x+target.width+1e-9);
});

test('panel: x never lands on a half-module slot',()=>{
  const board=m.projectEnclosure(panel());
  const model=m.getModel('mcb1');
  for(const x of [41,49,53,67,101,143]) {
    const point=m.positionDevice({x,y:railCenter(railsOf(board)[0])},model,true,board);
    assert.ok(point);
    assert.ok(onGrid(point.x,railsOf(board)[0],board.pitch),'x='+x+' дал '+point.x);
  }
});

test('panel: occupied slot resolves to the nearest free module on the same rail',()=>{
  const project=panel();
  const board=m.projectEnclosure(project);
  const rail=railsOf(board)[0];
  const model=m.getModel('mcb2');
  const first={...device('q1','mcb2',0,0),x:rail.x,y:railCenter(rail)-model.height/2};
  const point=m.positionDevice({x:rail.x+4,y:railCenter(rail)},model,true,board,[first]);
  assert.ok(point);
  assert.equal(point.x,rail.x+2*board.pitch);
  assert.equal(point.y,railCenter(rail)-model.height/2);
});

test('panel: real catalog graphics (frames, busbars, combs, pins) do not magnetize',()=>{
  const library=JSON.parse(fs.readFileSync(fileURLToPath(new URL('../src/equipment-library.json',import.meta.url)),'utf8'));
  const board=m.projectEnclosure(panel());
  const rail=railsOf(board)[0];
  const graphics=library.models.filter(model=>model.graphic);
  assert.ok(graphics.length>=8,'в каталоге должны быть графические фигуры');
  for(const sample of graphics){
    const model=m.getModel(sample.id);
    assert.equal(m.railMounted(model),false,sample.name+' не монтируется на рейку');
    const point=m.positionDevice({x:rail.x+31,y:railCenter(rail)+40},model,true,board);
    if(model.width<=board.width&&model.height<=board.height){
      assert.ok(point);
      assert.notEqual(point.y,railCenter(rail)-model.height/2,sample.name+' не должен вставать на рейку');
    } else assert.equal(point,undefined,sample.name+' больше щита');
  }
});

test('explicit din flag overrides the graphic heuristic',()=>{
  const model={...m.getModel('mcb2'),graphic:true,din:true,name:'Гребёнка 4Р'};
  assert.equal(m.railMounted(model),true);
  const off={...m.getModel('mcb2'),din:false};
  assert.equal(m.railMounted(off),false);
});

test('panel: oversized device is still placed instead of staying frozen',()=>{
  const board=m.projectEnclosure(panel());
  const wide={id:'wide-fixture',name:'wide',width:railsOf(board)[0].width+40,height:60,graphic:false,contacts:[]};
  const point=m.positionDevice({x:10,y:120},wide,true,board);
  assert.ok(point,'аппарат шире рейки не должен терять позицию');
  assert.ok(point.x>=0&&point.x+wide.width<=board.width+1e-9);
  assert.ok(point.y>=0&&point.y+wide.height<=board.height+1e-9);
  assert.notEqual(point.y,railCenter(railsOf(board)[0])-wide.height/2);
});

test('panel: disabling snap keeps free placement inside the sheet',()=>{
  const board=m.projectEnclosure(panel());
  const model=m.getModel('mcb2');
  const point=m.positionDevice({x:63.3,y:203.7},model,false,board);
  assert.deepEqual(point,m.clampFreePoint({x:63.3,y:203.7},model,board.width-model.width,board.height-model.height,board));
  assert.equal(point.x,63.3);
  assert.equal(point.y,203.7);
});

test('panel: auto placement fills whole module slots in order',()=>{
  const project=panel({modulesPerRail:6,totalModules:6,rows:1});
  const board=m.projectEnclosure(project);
  const rail=railsOf(board)[0];
  for(const [index,id] of ['mcb2','mcb2','mcb1'].entries()){
    const point=m.findSlot(m.getModel(id),project.devices,board);
    assert.ok(point);
    assert.ok(onGrid(point.x,rail,board.pitch),'findSlot дал '+point.x);
    project.devices.push(device('slot'+index,id,point.x,point.y));
  }
  assert.deepEqual(project.devices.map(item=>item.x-rail.x),[0,36,72]);
});

const panelWithDevices=()=>{
  const project=panel();
  const board=m.projectEnclosure(project);
  const rail=railsOf(board)[0];
  const model=m.getModel('mcb1');
  project.devices=[device('d1','mcb1',rail.x,railCenter(rail)-model.height/2),device('d2','mcb1',rail.x+board.pitch,railCenter(rail)-model.height/2)];
  return {project,board,rail};
};
const wireFixture=()=>({id:'w1',index:7,from:{device:'d1',side:'top',pole:0,contactId:'top-0'},to:{device:'d2',side:'top',pole:0,contactId:'top-0'},color:m.wireColors[0].value,section:1.5,layerId:'base',waypoints:[{x:0,y:12}],sourceRoute:[{x:0,y:0},{x:4,y:4}],conductor:'1',cableName:'W1',sourceEndLabels:{start:'X1:1',end:'X2:2'}});

test('endpoint magnet finds the contact under the pointer and ignores far drops',()=>{
  const {project}=panelWithDevices();
  const contact={device:'d2',side:'bottom',pole:0};
  const spot=m.contactPoint(project.devices,contact);
  assert.deepEqual(m.findEndpointAt(project.devices,{x:spot.x+2,y:spot.y+2},8),{...contact,contactId:'bottom-0'});
  assert.deepEqual(m.findEndpointAt(project.devices,spot,0),{...contact,contactId:'bottom-0'});
  assert.equal(m.findEndpointAt(project.devices,{x:spot.x+40,y:spot.y+40},8),undefined);
});

test('endpoint magnet prefers the nearest contact when several are in range',()=>{
  const {project}=panelWithDevices();
  const model=m.getModel('mcb1');
  const bottom=m.contactPoint(project.devices,{device:'d2',side:'bottom',pole:0});
  const target=m.findEndpointAt(project.devices,{x:bottom.x,y:bottom.y-6},8);
  assert.equal(target.side,'bottom');
  const top=m.contactPoint(project.devices,{device:'d2',side:'top',pole:0});
  const nearTop=m.findEndpointAt(project.devices,{x:top.x,y:top.y+6},8);
  assert.equal(nearTop.side,'top');
  assert.ok(model);
});

test('retargeting a wire end keeps identity, markings and waypoints',()=>{
  const {project}=panelWithDevices();
  const wire=wireFixture();
  const target={device:'d1',side:'bottom',pole:0,contactId:'bottom-0'};
  const result=m.retargetWire(wire,'end',target,[wire]);
  assert.ok(!('error' in result));
  assert.equal(result.wire.id,wire.id);
  assert.equal(result.wire.index,wire.index);
  assert.equal(result.wire.color,wire.color);
  assert.equal(result.wire.section,wire.section);
  assert.equal(result.wire.layerId,wire.layerId);
  assert.deepEqual(result.wire.waypoints,wire.waypoints,'ручные точки маршрута сохраняются');
  assert.equal(result.wire.conductor,'1');
  assert.equal(result.wire.cableName,'W1');
  assert.deepEqual(result.wire.sourceEndLabels,{start:'X1:1',end:''},'подпись второго конца остаётся');
  assert.deepEqual(result.wire.from,wire.from);
  assert.deepEqual(result.wire.to,target);
  assert.equal(result.wire.sourceRoute,undefined,'импортированная трасса должна сбрасываться');
  assert.ok(project.devices.length===2);
});

test('retargeting the start end only touches from',()=>{
  const wire=wireFixture();
  const target={device:'d2',side:'bottom',pole:0,contactId:'bottom-0'};
  const result=m.retargetWire(wire,'start',target,[wire]);
  assert.ok(!('error' in result));
  assert.deepEqual(result.wire.from,target);
  assert.deepEqual(result.wire.to,wire.to);
});

test('dropping a wire end on its own contact keeps route and labels',()=>{
  const wire=wireFixture();
  const result=m.retargetWire(wire,'start',wire.from,[wire]);
  assert.ok(!('error' in result));
  assert.equal(result.wire,wire,'провод не меняется');
  assert.deepEqual(result.wire.sourceRoute,wire.sourceRoute);
  assert.deepEqual(result.wire.sourceEndLabels,wire.sourceEndLabels);
  assert.deepEqual(result.wire.waypoints,wire.waypoints);
});

test('retargeting rejects a loop on one contact and duplicate wires',()=>{
  const wire=wireFixture();
  const same=m.retargetWire(wire,'end',wire.from,[wire]);
  assert.ok('error' in same);
  assert.match(same.error,/различаться/);
  const twin={...wire,id:'w2',from:wire.from,to:{device:'d1',side:'bottom',pole:0,contactId:'bottom-0'}};
  const duplicate=m.retargetWire(wire,'end',twin.to,[wire,twin]);
  assert.ok('error' in duplicate);
  assert.match(duplicate.error,/уже есть провод/);
});

test('retargeted wire keeps route recomputation and survives JSON roundtrip',()=>{
  const {project}=panelWithDevices();
  const wire=wireFixture();
  project.wires=[wire];
  const target={device:'d1',side:'bottom',pole:0,contactId:'bottom-0'};
  const result=m.retargetWire(wire,'end',target,[wire]);
  assert.ok(!('error' in result));
  project.wires=[result.wire];
  const saved=m.parseProject(JSON.stringify(project));
  assert.deepEqual(saved.wires[0].to,target);
  assert.equal(saved.wires[0].index,7);
  assert.deepEqual(saved.wires[0].waypoints,wire.waypoints);
  const points=m.wireRoute(saved.devices,saved.wires[0],saved);
  const end=m.contactPoint(saved.devices,target);
  const reached=points[points.length-1];
  assert.ok(Math.hypot(reached.x-end.x,reached.y-end.y)<1e-6,'маршрут должен заканчиваться на новом контакте');
});

test('panel: findSlot keeps a tall device inside the panel vertically',()=>{
  const project=panel({modulesPerRail:6,totalModules:6,rows:1});
  const board=m.projectEnclosure(project);
  const tall={...m.getModel('mcb1'),height:board.height-20};
  const point=m.findSlot(tall,[],board);
  assert.ok(point,'findSlot должен найти свободную позицию в листе');
  assert.ok(point.y>=-1e-9&&point.y+tall.height<=board.height+1e-9,
    `findSlot дал y=${point.y} при высоте ${tall.height} и высоте щита ${board.height}`);
  for(const rail of railsOf(board))assert.notEqual(point.y,railCenter(rail)-tall.height/2,'высокий аппарат не должен висеть на рейке');
});

test('panel: a full rail makes panelRailSlot return no occupied position',()=>{
  const project=panel({modulesPerRail:6,totalModules:6,rows:1});
  const board=m.projectEnclosure(project);
  const rail=railsOf(board)[0];
  const model=m.getModel('mcb1');
  const devices=Array.from({length:6},(_,i)=>device('full-'+i,'mcb1',rail.x+i*board.pitch,railCenter(rail)-model.height/2));
  const occupied=devices[3];
  assert.equal(m.panelRailSlot({x:occupied.x,y:occupied.y},model,board,devices),undefined,'полная рейка не должна возвращать занятый слот');
  assert.ok(m.positionDevice({x:occupied.x,y:occupied.y},model,true,board,devices),'полная рейка не должна замораживать размещение');
});

test('explicit din:false survives figure validation, project reopen and panel rail logic',()=>{
  const source={...testBase[0],id:'din-off',name:'Графика без рейки',graphic:true,din:false};
  const figures=m.validateLibrary([source]);
  assert.equal(figures[0].din,false,'валидация фигуры не должна терять явный false');
  const project=panel();
  project.customFigures=figures;
  project.devices=[device('d','din-off',0,0)];
  const saved=m.parseProject(JSON.stringify(project));
  assert.equal(saved.layout,'panel','тест должен проверять путь panelRailSlot');
  assert.equal(saved.customFigures[0].din,false,'после открытия проекта флаг должен остаться');
  m.setCustomFigures(saved.customFigures);
  try{
    const model=m.getModel('din-off');
    assert.ok(model);
    assert.equal(model.din,false,'figureModels должны сохранять явный false');
    assert.equal(m.railMounted(model),false);
    assert.equal(m.deviceFits({x:0,y:0},model,[device('q','mcb1',0,0)]),true);
    const board=m.projectEnclosure(saved);
    assert.ok(board.panelParts?.some(part=>part.kind==='rail'),'щит должен содержать panelParts');
    const rail=railsOf(board)[0];
    const probe={x:rail.x+board.pitch,y:railCenter(rail)+20};
    const mounted={...model,din:true};
    const slot=m.panelRailSlot(probe,mounted,board);
    assert.ok(slot,'контроль: монтируемая модель получает слот на рейке');
    assert.equal(slot.y,railCenter(rail)-model.height/2);
    assert.deepEqual(m.positionDevice(probe,mounted,true,board),slot,'positionDevice должен идти через panelRailSlot');
    const point=m.positionDevice(probe,model,true,board);
    assert.ok(point);
    assert.notEqual(point.y,slot.y,'din:false не должен прилипать к рейке в layout: panel');
  }finally{m.setCustomFigures([]);}
});

test('old graphic figures without explicit din still open and remain overlays',()=>{
  const legacy={...testBase[0],id:'legacy-graphic',name:'Старая накладка',category:'Прочее',graphic:true};
  const figures=m.validateLibrary([legacy]);
  assert.equal('din' in figures[0],false,'в старой фигуре поля din нет');
  const project=panel();
  project.customFigures=figures;
  project.devices=[device('old','legacy-graphic',0,0)];
  const saved=m.parseProject(JSON.stringify(project));
  assert.equal(saved.layout,'panel');
  assert.equal('din' in saved.customFigures[0],false,'старый проект не получает поле din');
  m.setCustomFigures(saved.customFigures);
  try{
    const model=m.getModel('legacy-graphic');
    assert.ok(model,'старая фигура должна открываться по прежнему ID');
    assert.equal(model.graphic,true);
    assert.equal(model.din,undefined);
    assert.equal(m.railMounted(model),false,'графика без din не монтируется');
    const board=m.projectEnclosure(saved);
    const rail=railsOf(board)[0];
    const occupied=device('q','mcb1',rail.x,railCenter(rail)-m.getModel('mcb1').height/2);
    const onRail={x:rail.x,y:railCenter(rail)-model.height/2};
    assert.equal(m.deviceFits(onRail,model,[occupied]),true,'старая графика не вытесняет аппарат со слота');
    const probe={x:rail.x+2*board.pitch,y:railCenter(rail)+20};
    const point=m.positionDevice(probe,model,true,board);
    assert.ok(point);
    assert.notEqual(point.y,onRail.y,'старая графика не прилипает к рейке');
    const mountedPoint=m.positionDevice(probe,{...model,din:true},true,board);
    assert.ok(mountedPoint);
    assert.equal(mountedPoint.y,onRail.y,'фигура с явным din:true сохраняет монтаж на рейку');
  }finally{m.setCustomFigures([]);}
});

test('rail mounting and slot occupancy use the same explicit rule',()=>{
  const placed=device('q','mcb1',0,0);
  const graphic={...m.getModel('mcb1'),graphic:true,category:'Прочее',name:'Накладка',din:undefined};
  assert.equal(m.railMounted(graphic),false,'графика без явного din не монтируется');
  assert.equal(m.deviceFits({x:0,y:0},graphic,[placed]),true,'такая графика не занимает слот');
  const mounted={...graphic,din:true};
  assert.equal(m.railMounted(mounted),true);
  assert.equal(m.deviceFits({x:0,y:0},mounted,[placed]),false,'din:true занимает слот');
  const off={...m.getModel('mcb1'),din:false};
  assert.equal(m.railMounted(off),false);
  assert.equal(m.deviceFits({x:0,y:0},off,[placed]),true,'явный false не занимает слот');
  assert.equal(m.deviceFits({x:0,y:0},m.getModel('mcb1'),[placed]),false,'обычный аппарат занимает слот');
});

test('wire endpoint handles are painted after device figures',()=>{
  const source=fs.readFileSync(new URL('../src/Board.tsx',import.meta.url),'utf8');
  const handles=source.indexOf('data-wire-end="start"');
  const figures=source.indexOf('figures.filter(({ model }) => !model.graphic).map(drawDevice)');
  assert.ok(handles>0&&figures>0);
  assert.ok(handles>figures,'ручки data-wire-end должны рисоваться поверх фигур устройств');
});

test('DIN-0013: reconnect either end twice without a step at the old terminal',()=>{
  const devices=['a','b','c'].map((id,i)=>device(id,'mcb1',i*60,40));
  const e=(device,side)=>({device,side,pole:0});
  for(const end of ['start','end']){
    const w={id:'lead',index:1,from:e('a','bottom'),to:e('b','bottom'),color:m.wireColors[0].value,section:1.5};
    const x=id=>m.contactPoint(devices,e(id,'bottom')).x;
    w.waypoints=[{x:x('a'),y:200},{x:x('b'),y:200}];
    const before=structuredClone(w);
    const moved=m.retargetWire(w,end,e('c','bottom'),[w],devices).wire;
    const expected=[{x:x(end==='start'?'c':'a'),y:200},{x:x(end==='end'?'c':'b'),y:200}];
    assert.deepEqual(moved.waypoints,expected);
    const path=m.wireRoute(devices,moved);
    assert.ok(path.every(p=>expected.some(b=>b.x===p.x)));
    assert.deepEqual(m.retargetWire(moved,end,end==='start'?w.from:w.to,[moved],devices).wire.waypoints,w.waypoints);
    assert.deepEqual(w,before);
  }
});

test('DIN-0014: arrangeSelection top выравнивает верхние кромки',()=>{
  const project=m.blankProject('T','free');
  project.devices=[device('a','mcb1',0,10),device('b','mcb2',40,50),device('c','mcb1',100,30)];
  const result=m.arrangeSelection(project,['a','b','c'],'top');
  assert.ok(result&&Array.isArray(result.devices),'arrangeSelection должен вернуть Project');
  const byId=id=>result.devices.find(d=>d.id===id);
  for(const id of ['a','b','c']) assert.equal(byId(id).y,10,`${id}: верхняя кромка`);
  assert.deepEqual(['a','b','c'].map(id=>byId(id).x),[0,40,100],'top не должен менять x');
});

test('DIN-0014: arrangeSelection gapX даёт равные зазоры при разных ширинах и фиксирует крайние',()=>{
  const project=m.blankProject('T','free');
  const w1=m.getModel('mcb1').width, w2=m.getModel('mcb2').width;
  project.devices=[device('a','mcb1',0,10),device('b','mcb2',100,10),device('c','mcb1',200,10)];
  const result=m.arrangeSelection(project,['a','b','c'],'gapX');
  assert.ok(result&&Array.isArray(result.devices),'arrangeSelection должен вернуть Project');
  const byId=id=>result.devices.find(d=>d.id===id);
  const a=byId('a'), b=byId('b'), c=byId('c');
  assert.equal(a.x,0,'левая крайняя кромка зафиксирована');
  assert.equal(c.x,200,'правая крайняя кромка зафиксирована');
  const gap1=b.x-(a.x+w1), gap2=c.x-(b.x+w2);
  assert.ok(gap1>0&&gap2>0,'зазоры должны быть положительными');
  assert.ok(Math.abs(gap1-gap2)<1e-9,`зазоры ${gap1} и ${gap2} должны быть равны`);
});

test('DIN-0014: arrangeSelection left бросает Error при наложении',()=>{
  const project=m.blankProject('T','free');
  // Интервалы y пересекаются (10..70 и 20..80), но разные x не дают наложения до выравнивания.
  project.devices=[device('a','mcb1',0,10),device('b','mcb2',100,20)];
  assert.throws(()=>m.arrangeSelection(project,['a','b'],'left'),Error,'left должен отказать при наложении');
});

test('DIN-0014: vertical gaps, locked layers and a complete assembly',()=>{
  const p=m.blankProject('T','free'),ids=['a','b','c'];
  p.devices=ids.map((id,i)=>device(id,'mcb1',0,[0,80,260][i]));
  assert.deepEqual(m.arrangeSelection(p,ids,'gapY').devices.map(d=>d.y),[0,130,260]);
  assert.deepEqual(p.devices.map(d=>d.y),[0,80,260]);
  p.layers[0].locked=true;
  assert.throws(()=>m.arrangeSelection(p,ids,'gapY'),/недоступные/);
  p.layers[0].locked=false;
  p.devices[0].assembly=p.devices[1].assembly='block';
  p.devices[2].x=80;
  assert.throws(()=>m.arrangeSelection(p,['a','c'],'right'),/целиком/);
  assert.deepEqual(m.arrangeSelection(p,ids,'right').devices.map(d=>d.x),[80,80,80]);
});

test('DIN-0014: aligned devices carry the internal manual route; locked wire blocks changes',()=>{
  const p=m.blankProject('T','free'),ids=['d1','d2','d3'];
  p.devices=ids.map((id,i)=>device(id,'mcb1',i*60,i===2?0:50));
  p.wires=[{...wireFixture(),layerId:'din-wires',waypoints:[{x:9,y:30},{x:69,y:30}]}];
  const q=m.arrangeSelection(p,ids,'top');
  assert.deepEqual(q.wires[0].waypoints,[{x:9,y:-20},{x:69,y:-20}]);
  assert.equal(q.wires[0].sourceRoute[0].y,-50);
  p.layers.find(l=>l.id==='din-wires').locked=true;
  assert.throws(()=>m.arrangeSelection(p,ids,'top'),/заблокированном/);
});

test('DIN-0015: groupSelection помечает выделение общим layoutGroup и сохраняет его в JSON',()=>{
  const p=m.blankProject('T','free');
  p.devices=[device('a','mcb1',0,0),device('b','mcb1',40,0),device('c','mcb1',80,0)];
  const grouped=m.groupSelection(p,['a','b']);
  assert.ok(grouped&&Array.isArray(grouped.devices),'groupSelection должен вернуть Project');
  assert.notEqual(grouped,p,'должен возвращаться новый Project');
  const byId=id=>grouped.devices.find(d=>d.id===id);
  const group=byId('a').layoutGroup;
  assert.equal(typeof group,'string','layoutGroup должен быть строкой');
  assert.ok(group.length>0,'layoutGroup не должен быть пустым');
  assert.equal(byId('b').layoutGroup,group,'участники группы получают один layoutGroup');
  assert.ok(!byId('c').layoutGroup,'невыделенный аппарат не входит в группу');
  assert.ok(p.devices.every(d=>!d.layoutGroup),'исходный проект не меняется');
  const saved=m.parseProject(JSON.stringify(grouped));
  const savedById=id=>saved.devices.find(d=>d.id===id);
  assert.equal(savedById('a').layoutGroup,group,'layoutGroup переживает JSON roundtrip');
  assert.equal(savedById('b').layoutGroup,group);
  assert.ok(!savedById('c').layoutGroup);
});

test('DIN-0015: expandGroups находит всю группу по одному участнику',()=>{
  const p=m.blankProject('T','free');
  p.devices=['a','b','c'].map((id,i)=>device(id,'mcb1',i*40,0));
  const grouped=m.groupSelection(p,['a','b','c']);
  for(const id of ['a','b','c']){
    const expanded=m.expandGroups(grouped,[id]);
    assert.ok(Array.isArray(expanded),'expandGroups должен вернуть массив');
    assert.ok(expanded.every(x=>typeof x==='string'),'элементы должны быть строками ID');
    assert.deepEqual([...expanded].sort(),['a','b','c'],`выбор по ${id} должен вернуть всю группу`);
  }
  assert.deepEqual([...m.expandGroups(p,['a'])].sort(),['a'],'без группы возвращается только сам аппарат');
});

test('DIN-0015: duplicateSelection даёт копиям отдельные ID и новые layoutGroup',()=>{
  const p=m.blankProject('T','free');
  p.devices=['a','b'].map((id,i)=>device(id,'mcb1',i*40,0));
  const grouped=m.groupSelection(p,['a','b']);
  const sourceGroup=grouped.devices[0].layoutGroup;
  const dup=m.duplicateSelection(grouped,['a','b']).project;
  assert.ok(dup&&Array.isArray(dup.devices),'duplicateSelection должен вернуть Project');
  const originalIds=new Set(grouped.devices.map(d=>d.id));
  const copies=dup.devices.filter(d=>!originalIds.has(d.id));
  assert.equal(copies.length,2,'должно появиться две копии');
  assert.equal(new Set(copies.map(d=>d.id)).size,2,'ID копий должны различаться');
  for(const copy of copies){
    assert.equal(typeof copy.layoutGroup,'string','копия должна получить строковый layoutGroup');
    assert.ok(copy.layoutGroup.length>0,'layoutGroup копии не должен быть пустым');
    assert.notEqual(copy.layoutGroup,sourceGroup,'копия не должна остаться в исходной группе');
  }
  const saved=m.parseProject(JSON.stringify(dup));
  for(const copy of copies)assert.equal(saved.devices.find(d=>d.id===copy.id).layoutGroup,copy.layoutGroup,'группа копии переживает JSON roundtrip');
});

test('DIN-0015: groupSelection с флагом true снимает группировку',()=>{
  const p=m.blankProject('T','free');
  p.devices=['a','b','c'].map((id,i)=>device(id,'mcb1',i*40,0));
  const grouped=m.groupSelection(p,['a','b','c']);
  assert.ok(grouped.devices.every(d=>d.layoutGroup));
  const ungrouped=m.groupSelection(grouped,['a','b'],true);
  assert.ok(ungrouped&&Array.isArray(ungrouped.devices),'разгруппировка должна вернуть Project');
  const byId=id=>ungrouped.devices.find(d=>d.id===id);
  assert.ok(!byId('a').layoutGroup&&!byId('b').layoutGroup,'выделенные аппараты разгруппированы');
  assert.equal(byId('c').layoutGroup,undefined,'разгруппировка охватывает всю группу');
  assert.ok(grouped.devices.every(d=>d.layoutGroup),'исходный проект не меняется');
  assert.deepEqual([...m.expandGroups(ungrouped,['a'])].sort(),['a'],'разгруппированный аппарат не тянет за собой других');
});

test('DIN-0015: clipboard remaps internal wires, cut restores external contacts',()=>{
  const p=m.blankProject('T','free');
  p.devices=['d1','d2','d3'].map((id,i)=>device(id,'mcb1',i*40,0));
  const w=wireFixture();
  p.wires=[w,{...w,id:'ext',index:8,from:w.to,to:{...w.to,device:'d3'}}];
  const ids=['d1','d2'];
  const copy=m.captureDevices(p,ids,false);
  const pasted=m.pasteDevices(p,copy.clip,{x:200,y:100});
  assert.equal(pasted.project.wires.length,3);
  const added=pasted.project.wires.at(-1);
  assert.deepEqual([added.from.device,added.to.device],pasted.ids);
  assert.deepEqual(added.waypoints,[{x:200,y:112}]);
  const cut=m.captureDevices(p,ids,true);
  assert.equal(cut.project.wires.length,0);
  const restored=m.pasteDevices(cut.project,cut.clip,{x:0,y:120}).project;
  assert.deepEqual(restored.wires.map(v=>[v.id,v.from,v.to]),p.wires.map(v=>[v.id,v.from,v.to]));
  assert.equal(restored.devices.find(d=>d.id==='d1').y,120);
  assert.equal(p.devices[0].y,0);
});
