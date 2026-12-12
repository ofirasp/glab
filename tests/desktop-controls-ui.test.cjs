// Invoked by desktop-controls-api.test.py against a real host and simulated desktop helper.
const {chromium}=require('playwright'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.GPL_TEST_CHROME});
 try{
  const page=await browser.newPage({viewport:{width:800,height:480},hasTouch:true}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  // A missing framework connection and missing styles must not disable desktop actions
  // or expose the template's normally hidden Reload bar.
  await page.route(/\/_framework\/|\.css(?:\?|$)/,route=>route.abort());
  await page.goto(process.env.GPL_DESKTOP_TEST_BASE+'/');
  const frame=page.frameLocator('#practiceFrame');
  await frame.locator('#exitDesktop').waitFor({state:'visible'});
  assert.equal(await page.locator('#desktopAction').count(),0);
  assert.equal(await page.locator('#blazor-error-ui').isVisible(),false);
  await frame.locator('body').evaluate(e=>e.dataset.exitTest='original-document');
  let intercepted=0;
  await page.route('**/api/desktop/exit-desktop',async route=>{
   assert.equal(route.request().method(),'POST');intercepted++;
   if(intercepted===1)return route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'Desktop temporarily unavailable'})});
   return route.continue();
  });
  await frame.locator('#exitDesktop').tap();
  await frame.locator('#homeActionStatus').filter({hasText:'Desktop temporarily unavailable'}).waitFor();
  assert.equal(await frame.locator('#exitDesktop').isEnabled(),true,'Failure allows a retry without reloading');
  const completed=page.waitForResponse(r=>r.url().endsWith('/api/desktop/exit-desktop')&&r.status()===200);
  await frame.locator('#exitDesktop').tap();await completed;
  assert.equal(await frame.locator('body').getAttribute('data-exit-test'),'original-document');
  assert.equal(await frame.locator('#sleepScreen').isEnabled(),true);
  await frame.locator('#sleepScreen').tap();
  await page.waitForFunction(()=>document.querySelector('#practiceFrame').contentDocument.getElementById('homeActionStatus').textContent==='');
  await frame.locator('#shutdownButton').tap();assert.equal(await frame.locator('#shutdownConfirm').evaluate(e=>e.open),true);
  await frame.locator('#shutdownConfirm').evaluate(e=>e.close());
  assert.deepEqual(errors,[]);
  console.log('PASS Exit to Desktop without Blazor or styles, hidden Reload bar, retry after helper error without page reload, and preserved Sleep/shutdown controls');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
