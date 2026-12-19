import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
const browser = await chromium.launch({executablePath: process.env.CHROME_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'});
try {
 const page = await browser.newPage({offline:true});
 const errors = [];
 page.on('pageerror',error=>errors.push(error.message));
 await page.goto(new URL('../dist-probe/browser-probe.html', import.meta.url).href);
 await page.waitForFunction(()=>document.querySelector('#result')?.textContent?.startsWith('{'),undefined,{timeout:25000});
 const result = JSON.parse(await page.locator('#result').innerText());
 console.log(JSON.stringify({result, errors}));
 assert.equal(result.pass,true,result.error);
 assert.deepEqual(errors,[]);
} finally { await browser.close(); }
