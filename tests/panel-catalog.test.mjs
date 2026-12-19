import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
const source=fs.readFileSync(new URL('../src/model.ts',import.meta.url),'utf8').replace("import equipmentLibrary from './equipment-library.json';",'const equipmentLibrary = '+fs.readFileSync(new URL('../src/equipment-library.json',import.meta.url),'utf8')+';').replace("import terminalCatalogData from './terminal-catalog.json';",'const terminalCatalogData = '+fs.readFileSync(new URL('../src/terminal-catalog.json',import.meta.url),'utf8')+';');
const js=stripTypeScriptTypes(source,{mode:'strip'});
const m=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));
const library=JSON.parse(fs.readFileSync(new URL('../src/equipment-library.json',import.meta.url),'utf8'));
const device=(id,model,x,y,layerId='base')=>({id,model,x,y,layerId,label:id,notes:''});
const panel=overrides=>({...m.blankProject('panel-catalog','panel'),panel:{...m.defaultPanel,...overrides}});
const railsOf=board=>board.panelParts.filter(part=>part.kind==='rail');
const railCenter=part=>part.y+9;
const onGrid=(x,part,pitch)=>Math.abs(((x-part.x)/pitch)-Math.round((x-part.x)/pitch))<1e-9;

test('real catalog: a modular device snaps to the rail and module grid',()=>{
  const board=m.projectEnclosure(panel());
  const rail=railsOf(board)[0];
  const sample=library.models.find(model=>!model.graphic&&model.width<=board.pitch*2&&model.height<=120);
  assert.ok(sample,'в каталоге должен быть модульный аппарат');
  const model=m.getModel(sample.id);
  const point=m.positionDevice({x:rail.x+board.pitch+4,y:railCenter(rail)+30},model,true,board);
  assert.ok(point);
  const railHit=railsOf(board).find(part=>Math.abs(railCenter(part)-model.height/2-point.y)<1e-9);
  assert.ok(railHit,'аппарат должен стоять на одной из реек');
  assert.ok(onGrid(point.x,railHit,board.pitch));
  assert.ok(point.x+model.width<=railHit.x+railHit.width+1e-9);
});

test('real catalog: group snapping uses the leader slot and keeps every member on the grid',()=>{
  const board=m.projectEnclosure(panel());
  const rail=railsOf(board)[0];
  const sample=library.models.find(model=>!model.graphic&&model.width<=board.pitch&&model.height<=board.height/2);
  assert.ok(sample);
  const model=m.getModel(sample.id);
  const leader=device('lead',sample.id,rail.x,railCenter(rail)-model.height/2);
  const companion=device('mate',sample.id,rail.x+board.pitch*3,railCenter(rail)-model.height/2);
  const project=panel();
  project.devices=[leader,companion];
  const raw={x:leader.x+board.pitch+11,y:leader.y+13};
  const delta=m.snapGroupDelta(raw,leader,model,board,m.occupancyDevices(project,['lead','mate']));
  assert.equal(delta.x%board.pitch,0,'смещение группы должно быть кратно модулю');
  assert.ok(onGrid(leader.x+delta.x,rail,board.pitch));
  assert.equal(leader.y+delta.y,railCenter(rail)-model.height/2);
  assert.equal(companion.x+delta.x,leader.x+delta.x+board.pitch*3);
});

test('real catalog: graphics do not snap but an explicit din flag does',()=>{
  const board=m.projectEnclosure(panel());
  const rail=railsOf(board)[0];
  const graphics=library.models.filter(model=>model.graphic);
  assert.ok(graphics.length>=8);
  for(const sample of graphics){
    const model=m.getModel(sample.id);
    assert.equal(m.railMounted(model),false,sample.name);
    const raw={x:rail.x+31,y:railCenter(rail)+40};
    const point=m.positionDevice(raw,model,true,board);
    if(model.width<=board.width&&model.height<=board.height){
      assert.ok(point);
      assert.notEqual(point.y,railCenter(rail)-model.height/2,sample.name+' не должен вставать на рейку');
    } else {
      assert.equal(point,undefined,sample.name+' больше щита и не может быть размещён');
    }
    const leader=device('g',sample.id,50,50);
    const delta=m.snapGroupDelta({x:59,y:57},leader,model,board,[]);
    if(model.width<=board.width&&model.height<=board.height){
      const free=m.clampFreePoint({x:59,y:57},model,board.width-model.width,board.height-model.height,board);
      assert.deepEqual(delta,{x:free.x-50,y:free.y-50},'группа с графической фигурой не должна прыгать на сетку');
    } else {
      assert.deepEqual(delta,{x:9,y:7},'негабаритная фигура сдвигается без привязки');
    }
  }
  const dinGraphic={...m.getModel(graphics[0].id),din:true};
  assert.equal(m.railMounted(dinGraphic),true);
});

test('real catalog: hidden-layer devices keep occupying rail slots',()=>{
  const project=panel();
  const board=m.projectEnclosure(project);
  const rail=railsOf(board)[0];
  const hiddenSample=library.models.find(item=>!item.graphic&&item.width<=board.pitch);
  assert.ok(hiddenSample,'нужен модульный аппарат шириной с модуль');
  const model=m.getModel(hiddenSample.id);
  const base=project.layers.find(layer=>layer.id==='base');
  project.layers.push({...base,id:'hidden',name:'Скрытый',hidden:true});
  const hidden=device('hidden-qf',model.id,rail.x,railCenter(rail)-model.height/2,'hidden');
  project.devices=[hidden];
  assert.equal(m.visibleDevice(project,hidden),false);
  assert.deepEqual(m.occupancyDevices(project).map(item=>item.id),['hidden-qf']);
  const point=m.positionDevice({x:rail.x+4,y:railCenter(rail)},model,true,board,m.occupancyDevices(project));
  assert.ok(point);
  assert.equal(point.x,rail.x+board.pitch,'занятый скрытым слоем слот не переиспользуется');
});

test('real catalog: free placement is clamped into the mounting frames',()=>{
  const board=m.projectEnclosure(panel());
  const frames=board.panelParts.filter(part=>part.kind==='frame');
  assert.ok(frames.length>=2,'нужно минимум две рамы монтажного поля');
  const sample=library.models.find(model=>!model.graphic&&model.width<=board.pitch&&model.height<=120);
  assert.ok(sample);
  const model=m.getModel(sample.id);
  const gapX=frames[0].x+frames[0].width+3;
  const point=m.positionDevice({x:gapX,y:frames[0].y+40},model,false,board);
  assert.ok(point);
  assert.ok(frames.some(frame=>point.x>=frame.x-1e-9&&point.x+model.width<=frame.x+frame.width+1e-9
    &&point.y>=frame.y-1e-9&&point.y+model.height<=frame.y+frame.height+1e-9),'свободная установка остаётся в раме');
});

test('real catalog: a device wider than a rail is not rejected by findSlot but placed freely like a drag',()=>{
  const project=panel();
  const board=m.projectEnclosure(project);
  const rail=railsOf(board)[0];
  const wide=library.models.find(model=>!model.graphic&&model.width>rail.width);
  assert.ok(wide,'в каталоге нужен аппарат шире рейки');
  const model=m.getModel(wide.id);
  const point=m.findSlot(model,project.devices,board);
  assert.ok(point,'findSlot не должен отказывать модели шире рейки');
  assert.ok(point.x>=0&&point.x+model.width<=board.width+1e-9);
  const drag=m.positionDevice({x:board.width/2,y:board.height/2},model,true,board,[]);
  assert.ok(drag,'перетаскивание использует ту же свободную установку');
});

test('real catalog: busbars may overlap devices, but din graphics collide',()=>{
  const placedModel=library.models.find(item=>!item.graphic&&item.width<=100);
  assert.ok(placedModel,'нужен модульный аппарат в каталоге');
  const model=m.getModel(placedModel.id);
  const placed=device('q1',placedModel.id,40,20);
  const busbar=library.models.find(item=>item.graphic&&item.width<100);
  assert.ok(busbar,'нужна графическая шина/гребёнка');
  const busbarModel=m.getModel(busbar.id);
  assert.equal(m.deviceFits({x:40,y:20},busbarModel,[placed]),true,'шина может лежать поверх аппарата');
  assert.equal(m.deviceFits({x:40,y:20},{...busbarModel,din:true},[placed]),false,'модульная графика занимает место');
  assert.equal(m.deviceFits({x:40,y:20},model,[placed]),false);
});
