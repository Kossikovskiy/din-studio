import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const executablePath=process.env.CHROME_PATH || ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','C:/Program Files/Google/Chrome/Application/chrome.exe'].find(existsSync);
const browser=await chromium.launch({executablePath,headless:true});
try {
  const page=await browser.newPage({viewport:{width:1500,height:950}});
  await page.goto(new URL('../dist/index.html',import.meta.url).href);
  await page.getByText('Открыть пример',{exact:true}).click();
  page.setDefaultTimeout(4500);
  const catalog=page.locator('.library');
  const inspector=page.locator('.inspector');
  const swap=page.getByRole('button',{name:'Поменять панели местами'});
  const check=async swapped=>{
    const a=await catalog.boundingBox(),b=await inspector.boundingBox();
    assert.equal(a.x>b.x,swapped);
    assert.equal(a.y,b.y);
    assert.equal(a.height,b.height);
    assert.ok(a.height>600);
    assert.ok((await page.locator('.drawing-area').boundingBox()).width>350);
  };
  await check(false);
  await swap.click();
  await check(true);
  const width=async()=>Math.round((await catalog.boundingBox()).width);
  const before=await width();
  const grip=await page.locator('.left-grip').boundingBox();
  await page.mouse.move(grip.x+2,grip.y+60);

  await page.mouse.down();
  await page.mouse.move(grip.x-38,grip.y+60,{steps:5});
  await page.mouse.up();
  await page.waitForTimeout(100);
  assert.equal(await width(),before+40);
  await page.getByLabel('Показать или скрыть свойства').click();
  await inspector.waitFor({state:'hidden'});
  await page.waitForTimeout(500);
  await page.reload();
  await page.getByText('Восстановить проект',{exact:true}).click();
  await catalog.waitFor();
  assert.equal(await inspector.count(),0);
  assert.equal(await width(),before+40);
  await page.getByLabel('Показать или скрыть свойства').click();
  await check(true);
  await catalog.locator('.pane-heading').dragTo(inspector.locator('.pane-heading'));
  await page.waitForTimeout(120);
  await check(false);
  await inspector.locator('.pane-heading').dragTo(catalog.locator('.pane-heading'));
  await page.waitForTimeout(120);
  await check(true);
  console.log('DIN-0018 OK');
} finally {await browser.close();}
