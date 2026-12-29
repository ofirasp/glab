const assert=require('node:assert/strict');
module.exports=async(browser,url)=>{
 const page=await browser.newPage({offline:true,viewport:{width:390,height:800},locale:'en'});
 page.setDefaultTimeout(4500);
 const errors=[];
 page.on('pageerror',e=>errors.push(e.stack));
 try{
  await page.addInitScript(()=>{
   localStorage.setItem('practice.tour','1');
   localStorage.setItem('routines.tour','1');
  });
  await page.addInitScript(()=>localStorage.setItem('guitar.firstMinute','done'));
  await page.goto(url);
  await page.evaluate(()=>{
   featureTour.close();practiceTab.click();practiceCategory4.click();
   songEvent({type:'list',data:{songs:[{id:'demo',title:'Demo A',demo:true},{id:'blank',title:'Empty',demo:true}]}});
  });
  const f=page.frameLocator('iframe[title=routines]');
  await f.locator('header [aria-label=Back]').first().click();
  await page.locator('#practiceCategory4').click();
  const menu=async choice=>{
   await f.locator('[title="New routine"]').click();
   assert.equal(await f.locator('[data-create]').count(),4);
   await f.locator('[data-create='+choice+']').click();
  };
  await menu('time');
  await f.locator('#planTitle').waitFor();
  await f.locator('header a').first().click();
  await menu('skills');
  await page.click('#planClose');
  await f.locator('header .gl-back').click();
  await menu('song');
  const chords=(id,names)=>page.evaluate(({id,names})=>songEvent({type:'practiceSource',data:{id,owner:id,changes:names.map((name,time)=>({time,name}))}}),{id,names});
  await f.getByText('Empty',{exact:true}).click();
  await chords('blank',[]);
  assert(await f.locator('.mr-pick:disabled').filter({hasText:'No playable chords'}).count());
  await f.locator('input[type=search]').fill('demo');
  assert.equal(await f.locator('.mr-pick').count(),1);
  await f.locator('.mr-pick').click();
  await chords('demo',['G','C','D','G','C']);
  await page.click('#practiceStart');
  await f.locator('.mr-blocks .mr-card').first().waitFor();
  await f.getByRole('button',{name:'Save',exact:true}).click();
  await menu('song');
  await f.getByText('Open Practice',{exact:true}).click();
  assert.equal(await f.locator('#planTitle').innerText(),'Demo A');
  await f.locator('header a').first().click();
  await page.evaluate(()=>songEvent({type:'plan',data:{active:'yearly'}}));
  const openDraft=async()=>{
   await menu('skills');
   await f.locator('.mr-blocks .mr-card').first().waitFor();
   assert.equal(await page.locator('#progressPanel').isVisible(),false);
   return f.locator('label input').first().inputValue();
  };
  assert.equal(await openDraft(),'Balanced practice');
  assert.equal(await f.locator('.mr-blocks .mr-card').count(),5);
  await f.getByText(/No scores yet/).waitFor();
  await f.getByRole('button',{name:'Save',exact:true}).click();
  await page.evaluate(()=>{
   GuitarProgress.log({kind:'clean',score:75});
   GuitarProgress.log({kind:'scales',score:43});
  });
  assert.equal(await openDraft(),'Practice plan · Scale accuracy / Chord accuracy');
  assert.equal(await f.locator('.mr-blocks .mr-card').count(),4);
  assert.match(await f.locator('.mr-blocks .mr-card').nth(1).innerText(),/Scales/);
  await f.getByRole('button',{name:'Save',exact:true}).click();
  await f.getByText('Practice plan · Scale accuracy / Chord accuracy',{exact:true}).waitFor();
  assert.deepEqual(errors,[]);
  console.log('Routine menu, time, Pro, song search, empty sheet, save and reopen passed');
 }finally{await page.close()}
};
