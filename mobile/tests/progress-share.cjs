const assert=require('node:assert/strict');
module.exports=async(browser,url)=>{
 for(const lang of ['he','en','fr','de','es','pt','ar','ru','it','tr','ja','ko','pl']){
  const page=await browser.newPage({locale:lang,viewport:{width:390,height:810}});
  page.setDefaultTimeout(3600);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  try{
   await page.addInitScript(()=>{
    const now=new Date(),day=Date.UTC(now.getFullYear(),now.getMonth(),now.getDate())/86400000;
    const book={};
    for(let i=0;i<30;i++){
     book['a'.repeat(32)+':'+(day-i)]={seconds:600,points:20,rounds:1,keys:[],song:true,
      samples:['clean','changes','strum','scales','match'].map(k=>[Date.now()-86400000*i,k,90-i])};
    }
    localStorage.setItem('guitar.progress.days.v2',JSON.stringify(book));
   });
   await page.addInitScript(()=>localStorage.setItem('guitar.firstMinute','done'));
   await page.goto(url);
   await page.evaluate(()=>{
    featureTour.close();progressEntry.click();
    window.webkit??={messageHandlers:{songs:{}}};
    window.routineNative=(action,value)=>{window.sent={action,value};window.scoreShareDone(true)};
   });
   await page.click('.pg-export');
   const box=page.locator('.pg-cards'),select=box.locator('select').first();
   await select.selectOption('report');
   assert.equal(await box.count(),0);
   await page.evaluate(()=>{
    document.querySelectorAll('dialog[open]').forEach(d=>d.close());
    songEvent({type:'plan',data:{active:'monthly'}});
    progressEntry.click();
   });
   await page.click('.pg-export');
   const cards=new Set();
   for(const mode of ['overview','week','badge','report']){
    await select.selectOption(mode);
    cards.add(await box.locator('canvas').evaluate(c=>c.toDataURL().length));
    assert.equal(await box.evaluate(e=>e.scrollWidth<=e.clientWidth+1),true);
    assert.equal(await box.locator('canvas').evaluate(c=>c.width*16===c.height*9),true);
   }
   assert.equal(cards.size,4);
   await box.locator('.pg-send').click();
   if(!await page.evaluate(()=>!!window.androidBack)){
    await page.fill('.pg-consent input','20200102');
    await page.click('.pg-consent button:last-child');
    assert.equal(await page.evaluate(()=>window.sent),undefined);
    await page.fill('.pg-consent input','19800102');
    await page.click('.pg-consent button:last-child');
   }
   const result=await page.evaluate(()=>[sent.action,Object.keys(sent.value),sent.value.png.slice(0,8),sent.value.png.length]);
   assert.deepEqual(result.slice(0,3),['scoreShare',['png','progress'],'iVBORw0K']);
   assert(result[3]<4000000);assert.deepEqual(errors,[]);
   console.log(lang,result[3]);
  }finally{await page.close()}
 }
};
