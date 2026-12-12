import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const executablePath=process.env.CHROME_PATH || ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','C:/Program Files/Google/Chrome/Application/chrome.exe'].find(existsSync);
const browser=await chromium.launch({executablePath,headless:true});
try {
  const page=await browser.newPage({viewport:{width:1500,height:950}});
  await page.goto(new URL('../dist/index.html',import.meta.url).href);
  await page.getByText('Открыть пример',{exact:true}).click();
  const wire=page.locator('[data-wire="demo-wire"].wire-target');
  const path=()=>wire.getAttribute('d');
  const original=await path();
  const start=await wire.evaluate(n=>{
    const p=new DOMPoint(130,125.5).matrixTransform(n.getScreenCTM());
    return {x:p.x,y:p.y};
  });
  async function drag(x,y,dx,dy){
    await page.mouse.move(x,y);
    await page.mouse.down();
    await page.mouse.move(x+dx,y+dy,{steps:6});
    await page.mouse.up();
    await page.waitForTimeout(60);
  }
  await drag(start.x,start.y,0,4);
  assert.equal(await path(),original);
  await page.mouse.click(start.x,start.y+65);
  await drag(start.x,start.y,0,40);
  const moved=await path();
  assert.notEqual(moved,original);
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(80);
  assert.equal(await path(),original);
  await page.keyboard.press('Control+y');
  await page.waitForTimeout(80);
  assert.equal(await path(),moved);
  await page.mouse.click(start.x,start.y+40);
  const handles=page.locator('rect[aria-label^="Переместить участок"]');
  const count=await handles.count();
  for(let i=0;i<16;i++){
    const box=await page.locator('rect[aria-label="Переместить участок 3"]').boundingBox();
    assert.ok(box);
    await drag(box.x+box.width/2,box.y+box.height/2,0,i%2?-20:20);
    assert.equal(await handles.count(),count);
    assert.equal((await path()).split(' Q').length,moved.split(' Q').length);
    if(i%2)assert.equal(await path(),moved);
    else assert.notEqual(await path(),moved);
  }
  // Stop four screen pixels short of the original horizontal axis.
  const box=await page.locator('rect[aria-label="Переместить участок 3"]').boundingBox();
  const x=box.x+box.width/2, y=box.y+box.height/2;
  await page.keyboard.down('Alt');
  await drag(x,y,0,-36);
  await page.keyboard.up('Alt');
  assert.notEqual(await path(),original);
  assert.notEqual(await path(),moved);
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(80);
  assert.equal(await path(),moved);
  await drag(x,y,0,-36);
  assert.equal(await path(),original);
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(100);
  assert.equal(await path(),moved);
  await page.mouse.click(start.x,start.y+40);
  const tip=page.locator('[data-wire-end="start"]');
  const bend=page.locator('circle[aria-label="Переместить точку маршрута 1"]');
  const lane=await bend.getAttribute('cy');
  const scale=await wire.evaluate(n=>n.getScreenCTM().a);
  for(const dx of [18,-18]){
    const oldX=Number(await tip.getAttribute('cx'));
    const b=await tip.boundingBox();
    await drag(b.x+b.width/2,b.y+b.height/2,dx*scale,0);
    assert.equal(Number(await tip.getAttribute('cx')),oldX+dx);
    assert.equal(Number(await bend.getAttribute('cx')),oldX+dx);
    assert.equal(await bend.getAttribute('cy'),lane);
  }
  assert.equal(await path(),moved);
  console.log('DIN-0007 + DIN-0013 OK');
} finally { await browser.close(); }
