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
  await key('g');
  const grouped=page.getByRole('button',{name:'Разгруппировать',exact:true});
  await grouped.waitFor();
  await page.keyboard.press('Escape');
  await page.locator('[data-device="d0"]').click();
  await grouped.waitFor();
  const world=page.locator('[data-world]');
  const move=async(x,y)=>{
    const p=await world.evaluate((n,[x,y])=>{
      const q=new DOMPoint(x,y).matrixTransform(n.getScreenCTM());
      return [q.x,q.y];
    },[x,y]);
    await page.mouse.move(...p);
  };
  await key('c');
  await move(-210,160);
  await key('v');
  const copies=await positions();
  assert.equal(copies.length,6);
  assert.ok(Math.abs(copies[3][0]+210)<2&&Math.abs(copies[3][1]-160)<2);
  await key('x');
  assert.equal((await positions()).length,3);
  await move(-240,-300);
  await key('v');
  assert.equal((await positions()).length,6);
  await key('z');
  assert.equal((await positions()).length,3);
  await key('v');

  assert.equal((await positions()).length,6);
  await key('Shift+g');
  assert.equal(await grouped.count(),0);
  await key('z');
  await page.waitForTimeout(450);
  await page.reload();
  await click('Восстановить проект');
  await page.locator('[data-device="d0"]').click();
  await grouped.waitFor();
  assert.equal((await positions()).length,6);
  console.log('DIN-0015 OK');
} finally {await browser.close();}
