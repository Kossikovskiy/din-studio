import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const executablePath=process.env.CHROME_PATH || ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','C:/Program Files/Google/Chrome/Application/chrome.exe'].find(existsSync);
const browser=await chromium.launch({executablePath,headless:true});
try {
  const page=await browser.newPage({viewport:{width:1500,height:950}});
  await page.goto(new URL('../dist/index.html',import.meta.url).href);
  page.setDefaultTimeout(4000);
  const project={format:'panel-workbench',version:4,title:'Тест компоновки',layout:'free',
    layers:[{id:'base',name:'Основной',locked:false,hidden:false,exclude:false}],
    customFigures:[],wires:[],guides:[],
    devices:[[-240,-100],[-120,10],[120,60]].map(([x,y],i)=>({
      id:'d'+i,model:'visio-1-8184',x,y,label:'QF'+i,notes:'',layerId:'base'
    }))};
  await page.getByLabel('Файл проекта',{exact:true}).setInputFiles({name:'test.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(project))});
  await page.locator('[data-device="d0"]').waitFor();
  const positions=()=>page.locator('[data-device]').evaluateAll(nodes=>nodes.map(n=>{
    const m=n.transform.baseVal.getItem(0).matrix;return [m.e,m.f];
  }));
  const click=name=>page.getByRole('button',{name,exact:true}).click();
  const key=async k=>{await page.keyboard.press('Control+'+k);await page.waitForTimeout(100);};

  const waitPositions=expected=>page.waitForFunction(expected=>{
    const actual=[...document.querySelectorAll('[data-device]')].map(n=>{
      const m=n.transform.baseVal.getItem(0).matrix;return [m.e,m.f];
    });
    return JSON.stringify(actual)===JSON.stringify(expected);
  },expected);
  const waitInput=(label,value)=>page.waitForFunction(([label,value])=>document.querySelector(`input[aria-label="${label}"]`)?.value===value,[label,value]);
  const waitTextarea=(label,value)=>page.waitForFunction(([label,value])=>document.querySelector(`textarea[aria-label="${label}"]`)?.value===value,[label,value]);

  const initial=[[-240,-100],[-120,10],[120,60]];
  const moved=[[-210.5,-90],[-120,10],[120,60]];
  const x=page.getByLabel('X, мм',{exact:true});
  const y=page.getByLabel('Y, мм',{exact:true});

  await page.locator('[data-device="d0"]').click();
  await x.waitFor();
  await waitInput('X, мм','-240');
  await waitInput('Y, мм','-100');

  await x.fill('-210,5');
  await y.fill('-90');
  await y.press('Enter');
  await waitPositions(moved);
  assert.deepEqual(await positions(),moved);

  await key('z');
  await waitPositions(initial);
  assert.deepEqual(await positions(),initial);
  await key('y');
  await waitPositions(moved);
  assert.deepEqual(await positions(),moved);

  await page.locator('[data-device="d0"]').click();
  await x.fill('-120');
  await y.fill('10');
  await y.press('Enter');
  await page.waitForFunction(()=>[...document.querySelectorAll('[role="alert"]')].some(n=>/Позиция недоступна/.test(n.textContent??'')));
  assert.deepEqual(await positions(),moved);

  await page.keyboard.press('Escape');
  await page.waitForFunction(()=>{
    const input=document.querySelector('input[aria-label="X, мм"]');
    return !input||input.value==='-210,5';
  });

  await key('a');
  const groupDescription=page.getByLabel('Описание группы',{exact:true});
  await groupDescription.waitFor();
  const description='Общее описание группы';
  await groupDescription.fill(description);
  await click('Применить описание');
  await page.keyboard.press('Escape');

  await page.locator('[data-device="d1"]').click();
  const deviceDescription=page.getByLabel('Описание',{exact:true});
  await deviceDescription.waitFor();
  await waitTextarea('Описание',description);
  assert.equal(await deviceDescription.inputValue(),description);
  await page.reload();
  await page.getByText('Открыть пример',{exact:true}).click();
  const p=await page.locator('.wire-target').evaluate(n=>{
    const q=new DOMPoint(130,125.5).matrixTransform(n.getScreenCTM());
    return [q.x,q.y];
  });
  await page.mouse.click(...p);
  const route=page.getByText('Маршрут и жгут',{exact:true});
  await route.waitFor();
  await click('+ Точка');
  await route.click();
  await page.getByText('Удалить точку',{exact:true}).waitFor();
  await click('Автомаршрут');
  await page.getByText('Удалить точку',{exact:true}).waitFor({state:'detached'});
  await page.getByText('Геометрия и трасса',{exact:true}).click();
  assert.equal(await page.locator('details[open]').filter({hasText:'Толщина линии'}).count(),1);
  await page.reload();
  const cabinet={...project,layout:'cabinet',cabinet:{name:'Тест',width:1000,height:1600,depth:400,mount:'din'},
    devices:[{...project.devices[0],x:200,y:200}]};
  await page.getByLabel('Файл проекта',{exact:true}).setInputFiles({name:'cabinet.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(cabinet))});
  await page.locator('[data-device="d0"]').click();
  await x.fill('300,5');
  await y.fill('1050');
  await click('Применить');
  await waitPositions([[300.5,1050]]);
  await x.fill('999');
  await click('Применить');
  await page.getByRole('alert').filter({hasText:'Позиция недоступна'}).waitFor();
  assert.deepEqual(await positions(),[[300.5,1050]]);
  console.log('DIN-0017 OK');
} finally {await browser.close();}
