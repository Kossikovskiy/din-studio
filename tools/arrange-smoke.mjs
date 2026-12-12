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
  await key('a');
  await click('По верхнему краю');
  const row=[[-240,-100],[-120,-100],[120,-100]];
  assert.deepEqual(await positions(),row);
  await click('По горизонтали');
  const spaced=[[-240,-100],[-60,-100],[120,-100]];
  assert.deepEqual(await positions(),spaced);
  await click('По левому краю');
  assert.match(await page.getByRole('alert').innerText(),/перекрываются/);
  assert.deepEqual(await positions(),spaced);
  await key('z');
  assert.deepEqual(await positions(),row);
  await key('y');
  assert.deepEqual(await positions(),spaced);
  console.log('DIN-0014 OK');
} finally {await browser.close();}
