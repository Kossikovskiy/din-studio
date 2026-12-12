// DIN-0019: смарт-направляющие и расстояния при перетаскивании аппарата.
// Сценарий работает на свободном холсте: три аппарата без наложения, затем
// реальный drag одиночного аппарата до общей горизонтали с соседним.
// Требует собранного приложения (dist/index.html) и playwright-core.
// Дополнено по поручению владельца: точный зазор 20 мм, разные масштабы,
// групповой drag, отмена Escape, скрытый объект и скрытый родитель.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const executablePath=process.env.CHROME_PATH || ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','C:/Program Files/Google/Chrome/Application/chrome.exe'].find(existsSync);
const browser=await chromium.launch({executablePath,headless:true});
try {
  const page=await browser.newPage({viewport:{width:1500,height:950}});
  await page.goto(new URL('../dist/index.html',import.meta.url).href);
  page.setDefaultTimeout(4000);
  // Один обработчик на все замены проекта: once-хендлеры складывались и ломали accept.
  page.on('dialog',async dialog=>{await dialog.accept();});

  // visio-1-8184: 36 × 85 мм. Аппараты разнесены, пересечений нет.
  const W=36,H=85;
  const project={format:'panel-workbench',version:4,title:'Тест направляющих',layout:'free',
    layers:[{id:'base',name:'Основной',locked:false,hidden:false,exclude:false}],
    customFigures:[],wires:[],guides:[],
    devices:[
      {id:'d0',model:'visio-1-8184',x:-180,y:-60,label:'QF0',notes:'',layerId:'base'},
      {id:'d1',model:'visio-1-8184',x:-60,y:120,label:'QF1',notes:'',layerId:'base'},
      {id:'d2',model:'visio-1-8184',x:160,y:150,label:'QF2',notes:'',layerId:'base'}
    ]};
  await page.getByLabel('Файл проекта',{exact:true}).setInputFiles({name:'test.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(project))});
  await page.locator('[data-device="d0"]').waitFor();

  const world=page.locator('[data-world]');
  const toScreen=(x,y)=>world.evaluate((node,[x,y])=>{
    const point=new DOMPoint(x,y).matrixTransform(node.getScreenCTM());
    return [point.x,point.y];
  },[x,y]);
  const scaleOf=()=>world.evaluate(node=>node.getScreenCTM().a);
  const devicePosition=id=>page.locator(`[data-device="${id}"]`).evaluate(node=>{
    const matrix=node.transform.baseVal.getItem(0).matrix;
    return [matrix.e,matrix.f];
  });
  const guides=page.locator('g[data-smart-guides]');
  const alignY=page.locator('[data-align-axis="y"]');
  const gapLabels=page.locator('text[data-gap-mm]');
  const gapValues=()=>gapLabels.evaluateAll(nodes=>nodes.map(node=>{
    const raw=node.getAttribute('data-gap-mm');
    const attr=raw!==null&&raw.trim()!==''?Number(raw):NaN;
    if(Number.isFinite(attr))return attr;
    const match=(node.textContent||'').replace(',','.').match(/-?\d+(?:\.\d+)?/);
    return match?Number(match[0]):NaN;
  }));
  const startDrag=async(id,target)=>{
    const [x,y]=await devicePosition(id);
    const from=await toScreen(x+W/2,y+H/2);
    const to=await toScreen(target.x+W/2,target.y+H/2);
    await page.mouse.move(...from);
    await page.mouse.down();
    await page.mouse.move((from[0]+to[0])/2,(from[1]+to[1])/2,{steps:8});
    await page.mouse.move(...to,{steps:8});
    await page.waitForTimeout(150);
  };
  const assertClean=async label=>{
    assert.equal(await guides.count(),0,`${label}: осталось g[data-smart-guides]`);
    assert.equal(await alignY.count(),0,`${label}: осталась ось y`);
    assert.equal(await gapLabels.count(),0,`${label}: остались метки расстояний`);
  };
  const clickDevice=async id=>{
    const [x,y]=await devicePosition(id);
    await page.mouse.click(...await toScreen(x+W/2,y+H/2));
  };
  const loadProject=async(source,title)=>{
    const next={...source,title};
    await page.getByLabel('Файл проекта',{exact:true}).setInputFiles({name:`${next.title}.json`,mimeType:'application/json',buffer:Buffer.from(JSON.stringify(next))});
    await page.locator(`[data-device="${next.devices[0].id}"]`).waitFor();
    await page.waitForTimeout(100);
  };

  await assertClean('начало');

  // Одиночный аппарат d1 ведём до общей горизонтали с d0. Зазор по ширине
  // корпуса должен составить 24 мм: (-120) - (-180 + 36).
  await startDrag('d1',{x:-120,y:-60});
  assert.ok(await guides.count()>0,'во время drag нет g[data-smart-guides]');
  assert.ok(await alignY.count()>0,'во время drag нет [data-align-axis="y"]');
  assert.ok(await gapLabels.count()>0,'во время drag нет text[data-gap-mm]');
  const [x0]=await devicePosition('d0');
  const [x1,y1]=await devicePosition('d1');
  const expectedGap=x1-(x0+W);
  assert.ok(Math.abs(expectedGap-24)<0.11,`неожиданный зазор сцены: ${expectedGap}`);
  assert.ok(Math.abs(y1-(-60))<0.11,`аппарат не вышел на общую горизонталь: y=${y1}`);
  const values=await gapValues();
  assert.ok(values.length>0&&values.every(Number.isFinite),'значение data-gap-mm не является числом');
  assert.ok(values.some(value=>Math.abs(value-expectedGap)<0.11),`нет метки зазора ${expectedGap} мм: ${values.join(', ')}`);

  await page.mouse.up();
  await page.waitForTimeout(150);
  await assertClean('после pointerup');

  // Второй жест: Alt отключает смарт-подсказки, хотя d2 тоже ставится
  // на общую горизонталь с соседями.
  await page.keyboard.down('Alt');
  await startDrag('d2',{x:60,y:-60});
  assert.equal(await guides.count(),0,'Alt не отключил g[data-smart-guides]');
  assert.equal(await alignY.count(),0,'Alt не отключил [data-align-axis="y"]');
  assert.equal(await gapLabels.count(),0,'Alt не отключил text[data-gap-mm]');
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await page.waitForTimeout(150);
  await assertClean('после Alt-drag');

  // Групповой drag: при выделении двух аппаратов направляющие не показываются,
  // но оба аппарата действительно перемещаются на один и тот же вектор.
  await clickDevice('d0');
  await page.keyboard.down('Control');
  await clickDevice('d1');
  await page.keyboard.up('Control');
  await startDrag('d0',{x:-140,y:-60});
  assert.equal(await guides.count(),0,'групповой drag показал g[data-smart-guides]');
  assert.equal(await gapLabels.count(),0,'групповой drag показал метки расстояний');
  await page.mouse.up();
  await page.waitForTimeout(150);
  const [groupX0]=await devicePosition('d0');
  const [groupX1]=await devicePosition('d1');
  assert.ok(Math.abs(groupX0-(-140))<0.11,`группа не сдвинулась: d0.x=${groupX0}`);
  assert.ok(Math.abs(groupX1-(-80))<0.11,`ведущий и ведомый сдвинулись по-разному: d1.x=${groupX1}`);
  await assertClean('после группового drag');

  // Сценарий 2: иерархия слоёв — дочерний слой со скрытым родительским слоем.
  // Аппарат на дочернем слое не должен создавать направляющие при совпадении
  // геометрии с видимым соседом на родительском слое.
  const hierarchyProject={format:'panel-workbench',version:4,title:'Тест иерархии слоёв',layout:'free',
    layers:[
      {id:'parent',name:'Родительский',locked:false,hidden:true,exclude:false},
      {id:'child',name:'Дочерний',locked:false,hidden:false,exclude:false,parentId:'parent'},
      {id:'base',name:'Основной',locked:false,hidden:false,exclude:false}
    ],
    customFigures:[],wires:[],guides:[],
    devices:[
      {id:'h0',model:'visio-1-8184',x:-100,y:-50,label:'H0',notes:'',layerId:'base'},
      {id:'h1',model:'visio-1-8184',x:-50,y:-50,label:'H1',notes:'',layerId:'child'}
    ]};
  // Диалог подтверждения замены проекта (mayReplace) принимает общий обработчик.
  await page.getByLabel('Файл проекта',{exact:true}).setInputFiles({name:'hierarchy.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(hierarchyProject))});
  await page.locator('[data-device="h0"]').waitFor();

  // Аппарат h1 на дочернем слое со скрытым родителем не виден и не должен
  // создавать направляющие при перетаскивании h0.
  await startDrag('h0',{x:-50,y:-50});
  await assertClean('скрытый родитель');
  await page.mouse.up();
  await page.waitForTimeout(150);

  // Контрольный сценарий: родительский слой виден — направляющие и метки
  // расстояний должны появиться. Цель x=-70 оставляет зазор 20 мм до v1:
  // edgeSnap притягивает к контакту только в пределах 10 мм (x=-50),
  // поэтому при нулевом зазоре метки расстояний не создавались бы.
  const visibleProject={format:'panel-workbench',version:4,title:'Тест видимого родителя',layout:'free',
    layers:[
      {id:'parent',name:'Родительский',locked:false,hidden:false,exclude:false},
      {id:'child',name:'Дочерний',locked:false,hidden:false,exclude:false,parentId:'parent'},
      {id:'base',name:'Основной',locked:false,hidden:false,exclude:false}
    ],
    customFigures:[],wires:[],guides:[],
    devices:[
      {id:'v0',model:'visio-1-8184',x:-100,y:-50,label:'V0',notes:'',layerId:'base'},
      {id:'v1',model:'visio-1-8184',x:-14,y:-50,label:'V1',notes:'',layerId:'child'}
    ]};
  // Диалог подтверждения замены проекта принимает общий обработчик.
  await page.getByLabel('Файл проекта',{exact:true}).setInputFiles({name:'visible.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(visibleProject))});
  await page.locator('[data-device="v0"]').waitFor();

  // Аппарат v1 на дочернем слое с видимым родителем виден и должен создавать
  // направляющие и метку зазора при перетаскивании v0. Цель x=-70 даёт зазор
  // (-14) - (-70 + 36) = 20 мм без притягивания к контакту.
  await startDrag('v0',{x:-70,y:-50});
  const guidesCount=await guides.count();
  const alignYCount=await alignY.count();
  const gapLabelsCount=await gapLabels.count();
  assert.ok(guidesCount>0,`видимый родительский слой не создал g[data-smart-guides] (count=${guidesCount})`);
  assert.ok(alignYCount>0,`видимый родительский слой не создал [data-align-axis="y"] (count=${alignYCount})`);
  assert.ok(gapLabelsCount>0,`видимый родительский слой не создал text[data-gap-mm] (count=${gapLabelsCount})`);
  // Точный зазор: позиция после привязки и числовая подпись должны быть 20 мм.
  const [visibleX]=await devicePosition('v0');
  assert.ok(Math.abs(visibleX-(-70))<0.11,`позиция до зазора не -70: ${visibleX}`);
  const exact=page.locator('text[data-gap-mm="20"]');
  assert.equal(await exact.count(),1,`нет ровно одной подписи зазора 20 мм: ${(await gapValues()).join(', ')}`);
  assert.equal((await exact.textContent())?.trim(),'20','текст подписи зазора отличается от «20»');
  assert.ok(!(await gapValues()).some(value=>Math.abs(value)<0.11),'зазор стянулся к нулю из-за edgeSnap');
  await page.mouse.up();
  await page.waitForTimeout(150);

  // Разные масштабы: реально меняем zoom колесом мыши и проверяем и зазор,
  // и постоянство толщины линии/размера шрифта в экранных пикселях.
  const board=await page.locator('svg[aria-label="Рабочее поле щита"]').boundingBox();
  assert.ok(board,'не найдено рабочее поле щита');
  await page.mouse.move(board.x+board.width/2,board.y+board.height/2);
  for(const [name,delta] of [['zoom-in',-400],['zoom-out',800]]){
    await loadProject(visibleProject,`${name} зазор`);
    await page.mouse.wheel(0,delta);
    await page.waitForTimeout(150);
    const s=await scaleOf();
    await startDrag('v0',{x:-70,y:-50});
    assert.ok(await guides.count()>0,`${name}: направляющие пропали при scale=${s}`);
    const scaledGap=page.locator('text[data-gap-mm="20"]');
    assert.equal(await scaledGap.count(),1,`${name}: зазор не 20 мм при scale=${s}: ${(await gapValues()).join(', ')}`);
    const style=await page.evaluate(()=>{
      const root=document.querySelector('g[data-smart-guides]');
      return {
        stroke:parseFloat(root.querySelector('line[data-align-axis]').getAttribute('stroke-width')),
        font:parseFloat(root.querySelector('text[data-gap-mm]').getAttribute('font-size'))
      };
    });
    assert.ok(Math.abs(style.stroke*s-1)<0.05,`${name}: толщина линии ${style.stroke*s} px вместо 1 px`);
    assert.ok(Math.abs(style.font*s-10)<0.2,`${name}: шрифт ${style.font*s} px вместо 10 px`);
    console.log(`DIN-0019 ${name}: CTM=${s.toFixed(4)}, stroke=${(style.stroke*s).toFixed(3)} px, font=${(style.font*s).toFixed(3)} px`);
    await page.mouse.up();
    await page.waitForTimeout(150);
    await assertClean(`${name} после pointerup`);
  }

  // Отмена жеста клавишей Escape: подсказки гаснут, а ghosts возвращают
  // аппарат на исходную позицию без коммита после последующего pointerup.
  await loadProject(visibleProject,'Отмена Escape');
  await startDrag('v0',{x:-70,y:-50});
  assert.ok(await guides.count()>0,'Escape: направляющие не появились до отмены');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  await assertClean('Escape во время drag');
  const [escapeX]=await devicePosition('v0');
  assert.ok(Math.abs(escapeX-(-100))<0.11,`Escape не вернул позицию: x=${escapeX}`);
  await page.mouse.up();
  await page.waitForTimeout(150);
  const [escapeCommitted]=await devicePosition('v0');
  assert.ok(Math.abs(escapeCommitted-(-100))<0.11,`после Escape позиция зафиксирована: x=${escapeCommitted}`);

  // Скрытый объект: аппарат на скрытом слое не должен участвовать в расчёте
  // зазоров, даже если его геометрия совпадает с перетаскиваемым.
  const hiddenProject={format:'panel-workbench',version:4,title:'Скрытый объект',layout:'free',
    layers:[
      {id:'base',name:'Основной',locked:false,hidden:false,exclude:false},
      {id:'hidden',name:'Скрытый',locked:false,hidden:true,exclude:false}
    ],
    customFigures:[],wires:[],guides:[],
    devices:[
      {id:'b0',model:'visio-1-8184',x:-100,y:-50,label:'B0',notes:'',layerId:'base'},
      {id:'b1',model:'visio-1-8184',x:-14,y:-50,label:'B1',notes:'',layerId:'hidden'}
    ]};
  await loadProject(hiddenProject,'Скрытый объект');
  await startDrag('b0',{x:-70,y:-50});
  assert.equal(await guides.count(),0,'скрытый объект создал направляющие');
  assert.equal(await gapLabels.count(),0,'скрытый объект создал метки расстояний');
  const [hiddenX]=await devicePosition('b0');
  assert.ok(Math.abs(hiddenX-(-70))<0.11,`скрытый объект: drag не выполнен, x=${hiddenX}`);
  await page.mouse.up();
  await page.waitForTimeout(150);
  await assertClean('скрытый объект после pointerup');

  console.log('DIN-0019 OK: зазор 20 мм, масштабы, группа, Escape, скрытые объекты и родитель');
} finally {await browser.close();}
