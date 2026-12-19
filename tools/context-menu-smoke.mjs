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
  const d0=page.locator('[data-device="d0"]');
  await d0.waitFor();

  const menu=page.locator('[role="menu"]');
  const item=label=>page.locator(`[role="menuitem"][aria-label="${label}"]`);
  const key=async k=>{await page.keyboard.press('Control+'+k);await page.waitForTimeout(100);};
  const rightClick=async target=>{await target.click({button:'right'});await menu.waitFor();};

  // ctrl+a -> контекстное меню по d0 -> Сгруппировать
  await key('a');
  await rightClick(d0);
  const groupItem=item('Сгруппировать');
  await groupItem.waitFor();
  await groupItem.click();
  await menu.waitFor({state:'hidden'});
  await page.getByRole('button',{name:'Разгруппировать',exact:true}).waitFor();

  // повторный правый клик: Разгруппировать виден, Копировать доступен
  await rightClick(d0);
  const [ungroupVisible,copyEnabled]=await Promise.all([
    item('Разгруппировать').isVisible(),
    item('Копировать').isEnabled()
  ]);
  assert.ok(ungroupVisible,'Разгруппировать доступно');
  assert.ok(copyEnabled,'Копировать доступно');
  await item('Копировать').click();
  await menu.waitFor({state:'hidden'});

  // правый клик по пустому месту у правого нижнего угла рабочего поля
  const field=page.locator('svg[aria-label="Рабочее поле щита"]');
  const box=await field.boundingBox();
  assert.ok(box,'Рабочее поле найдено');
  const vp=page.viewportSize();
  const x=Math.min(box.x+box.width-25,vp.width-25);
  const y=Math.min(box.y+box.height-65,vp.height-25);
  await page.mouse.click(x,y,{button:'right'});
  await menu.waitFor();
  const paste=item('Вставить');
  const [menuBox,pasteEnabled]=await Promise.all([menu.boundingBox(),paste.isEnabled()]);
  assert.ok(menuBox,'Меню отрисовано');
  assert.ok(menuBox.x>=-0.5&&menuBox.y>=-0.5&&menuBox.x+menuBox.width<=vp.width+0.5&&menuBox.y+menuBox.height<=vp.height+0.5,'Меню в пределах окна');
  assert.ok(pasteEnabled,'Вставить доступно');
  await page.keyboard.press('Escape');
  await menu.waitFor({state:'hidden'});
  assert.equal(await menu.isVisible(),false);

  // правый клик по d0 -> Удалить группу -> Ctrl+z восстанавливает
  await rightClick(d0);
  await item('Удалить').click();
  await menu.waitFor({state:'hidden'});
  await page.waitForFunction(()=>!document.querySelector('[data-device="d0"]'));
  assert.equal(await d0.count(),0);
  await key('z');
  await d0.waitFor();

  const world=page.locator('[data-world]');
  async function openAt(x,y){
    const screen=await world.evaluate((node,[x,y])=>{
      const p=new DOMPoint(x,y).matrixTransform(node.getScreenCTM());
      return [p.x,p.y];
    },[x,y]);
    await page.mouse.click(...screen,{button:'right'});
    await menu.waitFor();
  }
  await openAt(-300,200);
  await item('Вставить').click();
  await page.waitForFunction(()=>document.querySelectorAll('[data-device]').length===6);
  const pasted=await page.locator('[data-device]').nth(3).evaluate(n=>{
    const m=n.transform.baseVal.getItem(0).matrix;
    return [m.e,m.f];
  });
  assert.ok(Math.abs(pasted[0]+300)<2&&Math.abs(pasted[1]-200)<2);
  await openAt(-250,-220);
  await item('Кабельный канал').click();
  const dialog=page.getByRole('dialog');
  assert.ok(Math.abs(Number(await dialog.getByLabel('X монтажного элемента, мм').inputValue())+250)<2);
  await dialog.getByRole('button',{name:'Создать канал'}).click();
  const duct=page.locator('[data-mount-kind="duct"] rect');
  await rightClick(duct);
  await page.keyboard.press('Enter');
  await menu.waitFor({state:'hidden'});
  const rect=await duct.boundingBox();
  assert.ok(rect.height>rect.width);
  await page.reload();
  await page.getByText('Открыть пример',{exact:true}).click();
  const path=page.locator('.wire-target[data-wire="demo-wire"]');
  const original=await path.getAttribute('d');
  await openAt(130,125.5);
  await item('Свойства').click();
  await rightClick(page.locator('[data-wire-end="start"]'));
  assert.ok(await item('Автоматический маршрут').isVisible());
  await page.keyboard.press('Escape');
  assert.equal(await path.getAttribute('d'),original);
  console.log('DIN-0016 OK');
} finally {await browser.close();}
