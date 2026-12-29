const assert=require('node:assert/strict');
module.exports=async function plans(browser,url){
 const page=await browser.newPage({offline:true,viewport:{width:390,height:844}});
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.setDefaultTimeout(3500);
 try{
  await page.addInitScript(()=>{
   window.commands=[];
   window.webkit={messageHandlers:{songs:{postMessage:s=>commands.push(JSON.parse(s).action)}}};
  });
  await page.goto(url);
  const emit=data=>page.evaluate(data=>songEvent({type:'plan',data}),data);
  const last=()=>page.evaluate(()=>commands.at(-1));
  const prices={monthly:'₪19.90',yearly:'₪149.90',monthlyEquivalent:'₪12.49',savingPercent:37};
  await emit({});
  await page.click('#timingSettings');
  assert.equal(await page.locator('#globalSettings #openPlans').count(),0);
  await page.click('#openLicences');
  await page.click('#licencesDialog #openPlans');
  assert.deepEqual(await page.locator('#plans tbody tr').evaluateAll(rows =>
   rows.filter(r=>['Skill scores','Practice history','Charts & trends','Personalized practice plans'].includes(r.cells[0].textContent))
    .map(r=>Array.from(r.cells,c=>c.textContent))),[
   ['Skill scores','✓','✓'],['Practice history','7 days','Full history'],
   ['Charts & trends','—','✓'],['Personalized practice plans','—','✓']
  ]);
  assert.equal(await page.innerText('#planBuy'),'Checking trial eligibility…');
  assert(await page.isDisabled('#planBuy'));
  await emit({});
  assert(await page.isDisabled('#planBuy'));
  await page.click('#planRetry');
  assert.equal(await last(),'planPrices');
  assert(!await page.isVisible('#yearlySaving'));
  await emit(prices);
  assert.equal(await page.innerText('#yearlySaving'),'Save 37%');
  assert.equal(await page.innerText('#yearlyEquivalent'),'₪12.49/month');
  await emit({yearly:'₪149.90'});
  assert(!await page.isVisible('#yearlySaving'));
  assert(!await page.isVisible('#yearlyEquivalent'));
  await emit(prices);
  assert(!await page.isVisible('#trialLabel'));
  for(const trialCheck of ['Yearly offer: missing. Group eligible: yes.', 'Yearly offer: 7-day free trial. Group eligible: no.']){
    await emit({...prices,yearlyTrial:false,trialCheck});
    assert.equal(await page.innerText('#planStatus'),'');
    assert(!await page.isVisible('#trialLabel'));
    await page.click('#monthlyPlan');
    assert.equal(await page.innerText('#planStatus'),'');
    await page.click('#yearlyPlan');
  }
  await emit({...prices,yearlyTrial:true});
  assert.equal(await page.innerText('#planBuy'),'Start 7-day free trial');
  assert.equal(await page.innerText('#trialRenewal'),'Then ₪149.90/year');
  assert(!await page.isVisible('#planCharge'));
  await page.click('#monthlyPlan');
  assert(!await page.isVisible('#trialRenewal'));
  assert(await page.isVisible('#planCharge'));
  assert.match(await page.innerText('#planBuy'),/Subscribe.*19.90/);
  await page.click('#yearlyPlan');
  for(const [width,height] of [[320,568],[667,320],[844,390],[430,932],[768,1024]]){
   await page.setViewportSize({width,height});
   assert(await page.evaluate(()=>['plans','planBody'].every(id=>{
    const node=document.getElementById(id);
    return node.scrollWidth<=node.clientWidth+1;
   })),String(width));
  }
  await page.click('#planBuy');
  assert.equal(await last(),'planYearly');
  assert(await page.isDisabled('#planBuy'));
  await emit({...prices,loading:true,yearlyTrial:true});
  assert.equal(await page.innerText('#planBuy'),'Checking trial eligibility…');
  assert.equal(await page.getAttribute('#planBuy','aria-busy'),'true');
  assert(await page.isDisabled('#planBuy'));
  assert(!await page.isVisible('#trialLabel'));
  assert(!await page.isVisible('#trialRenewal'));
  assert(!await page.isVisible('#planCharge'));
  assert.equal(await page.innerText('#yearlyPrice'),prices.yearly);
  await emit({...prices,yearlyTrial:false});
  assert.equal(await page.getAttribute('#planBuy','aria-busy'),'false');
  assert(await page.isEnabled('#planBuy'));
  assert(!await page.isVisible('#trialLabel'));
  assert(!await page.isVisible('#trialRenewal'));
  assert.match(await page.innerText('#planBuy'),/Subscribe.*149.90/);
  await page.click('#planPrivacy');
  await page.click('#privacyDialog form button');
  await page.click('#yearlyPlan');
  assert.match(await page.innerText('#planBuy'),/149.90/);
  await page.click('#planBuy');
  assert.equal(await last(),'planYearly');
  await emit({...prices,message:'Waiting for purchase approval.'});
  await page.click('#planClose');
  assert(await page.isVisible('#licencesDialog'));
  await page.click('#licencesDialog form button');
  await page.click('#settingsExit');
  await page.click('#songsTab');
  const list=length=>page.evaluate(length=>songEvent({type:'list',data:{linked:false,library:'private',songs:[
   {id:'a'.repeat(32),title:'Demo A',demo:true},{id:'b'.repeat(32),title:'Demo B',demo:true},
   ...Array.from({length},(_,i)=>({id:String(i+1).repeat(32),revision:'rev',title:'Personal '+i}))]}}),length);
  for(const n of [0,1,2,1]){
   await list(n);
   if(!n)await page.click('#tourSkip');
   assert(!await page.isVisible('#featureTour'));
   await page.click('#songImport');
   if(n===2){assert(await page.isVisible('#plans'));await page.click('#planClose');}
   else{assert.match(await page.innerText('#freeSlots'),new RegExp(n+' of 2'));await page.click('#addClose');}
  }
  await page.evaluate(()=>songEvent({type:'cloudState',data:{phone:'private',library:'private',linked:false}}));
  await emit({...prices,active:'yearly'});
  await list(4);
  const badges=page.locator('.song-access');
  assert.equal(await badges.count(),0);
  await emit(prices);
  assert.equal(await badges.count(),4);
  const personal=i=>page.locator('.song-name').filter({hasText:'Personal '+i});
  const choices=page.locator('#pickList input');
  assert(await page.isVisible('#freePicker'));
  assert.equal(await choices.count(),4);
  await list(8);
  await page.setViewportSize({width:667,height:320});
  assert(await page.evaluate(()=>{
   const list=document.querySelector('#pickList'),button=document.querySelector('#pickConfirm').getBoundingClientRect();
   return list.clientHeight>90&&list.scrollHeight>list.clientHeight&&button.bottom<=innerHeight;
  }));
  await page.setViewportSize({width:390,height:844});
  await list(4);
  await choices.first().check();
  assert(await page.isDisabled('#pickConfirm'));
  await page.click('#pickLater');
  await personal(2).click();
  assert.equal(await page.innerText('#pickConfirm'),'Confirm (1/2)');
  await page.getByLabel('Personal 3',{exact:true}).check();
  assert(await choices.first().isDisabled());
  await page.getByLabel('Personal 2',{exact:true}).uncheck();
  await page.getByLabel('Personal 2',{exact:true}).check();
  assert.equal(await page.innerText('#pickConfirm'),'Confirm (2/2)');
  await page.click('#pickConfirm');
  await list(4);
  assert.equal(await badges.filter({hasText:'Pro'}).count(),2);
  await personal(0).click();
  assert.match(await page.innerText('#planIntro'),/two active/);
  await page.click('#planClose');
  await page.click('[aria-label="Manage Personal 0"]');
  await page.click('#removeSong');
  await page.click('#confirmRemove');
  await page.waitForFunction(()=>commands.at(-1)==='removeSong');
  await page.evaluate(()=>songEvent({type:'done',data:{}}));
  await page.click('[aria-label="Manage Personal 3"]');
  await page.click('#removeSong');
  await page.click('#confirmRemove');
  await page.waitForFunction(()=>commands.filter(a=>a==='removeSong').length===2);
  await page.evaluate(()=>songEvent({type:'done',data:{}}));
  await list(3);
  assert.equal(await badges.filter({hasText:'Choose'}).count(),2);
  assert(await page.isVisible('#freePicker'));
  assert.equal(await page.innerText('#pickConfirm'),'Confirm (1/2)');
  await page.getByLabel('Personal 0',{exact:true}).check();
  assert(await page.getByLabel('Personal 2',{exact:true}).isDisabled());
  assert.equal(await page.innerText('#pickConfirm'),'Confirm (2/2)');
  await emit({...prices,active:'monthly'});
  assert.equal(await badges.count(),0);
  assert(!await page.isVisible('#freePicker'));
  await emit(prices);
  await list(2);
  await page.click('#songImport');
  assert(await page.isVisible('#plans'));
  assert(!await page.isVisible('#addSong'));
  await emit(prices);
  await page.click('#monthlyPlan');
  await page.click('#planBuy');
  assert.equal(await last(),'planMonthly');
  await emit({...prices,busy:true});
  assert(await page.isDisabled('#planBuy'));
  await emit({...prices,active:'monthly'});
  assert(await page.isVisible('#addSong'));
  await page.evaluate(()=>document.getElementById('addSong').close());
  await emit(prices);
  await page.click('#songImport');
  await page.click('#planRestore');
  assert.equal(await last(),'planRestore');
  await emit({...prices,active:'yearly'});
  assert(await page.isVisible('#addSong'));
  await page.evaluate(()=>{
   document.getElementById('addSong').close();

   practiceGo('/routines.html?mine=1');
  });
  await emit(prices);
  const frame=page.frameLocator('#exerciseHost iframe');
  await frame.locator('[title="New routine"]').waitFor();
  if(await page.isVisible('#tourSkip'))await page.click('#tourSkip');
  const incoming=name=>page.evaluate(name=>receiveRoutine(JSON.stringify({
   format:'GuitarLabRoutine',version:1,id:'one',name,steps:[{kind:'warmup',seconds:60}]
  })),name);
  await incoming('Shared');
  assert.match(await page.innerText('#planIntro'),/importing routines/);
  assert(!await frame.locator('.mr-preview').isVisible());
  await page.click('#planClose');
  await frame.locator('[title="New routine"]').click();
  assert.equal(await frame.locator('[data-create]').count(),4);
  await frame.locator('[data-create=manual]').click();
  await frame.locator('[placeholder="e.g. Morning practice"]').fill('First');
  await frame.locator('[aria-label="Add Exercise"]').selectOption('warmup');
  await frame.getByRole('button',{name:'Save',exact:true}).click();
  await page.evaluate(()=>localStorage.setItem('guitar.freeRoutineUsed.v1','1'));
  await frame.locator('[title="Share"]').click();
  assert.match(await page.innerText('#planIntro'),/Sharing/);
  assert(!await page.evaluate(()=>commands.includes('routineLink')));
  await page.click('#planClose');
  await frame.locator('[title="Delete"]').click();
  assert(!await page.isVisible('#plans'));
  await frame.locator('dialog[open]').getByRole('button',{name:'Delete',exact:true}).click();
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage['guitar.saved-routines.v1']).length),0);
  await frame.locator('[title="New routine"]').click();
  assert.equal(await frame.locator('[data-create]').count(),4);
  await frame.locator('[data-create=manual]').click();
  await frame.locator('[placeholder="e.g. Morning practice"]').fill('Replacement');
  await frame.locator('[aria-label="Add Exercise"]').selectOption('warmup');
  await frame.getByRole('button',{name:'Save',exact:true}).click();
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage['guitar.saved-routines.v1']).length),1);
  await frame.locator('[title="New routine"]').click();
  assert.equal(await frame.locator('[data-create]').count(),4);
  await frame.locator('[data-create=manual]').click();
  assert.match(await page.innerText('#planIntro'),/one saved routine/);
  await page.click('#planClose');
  await page.evaluate(()=>receiveRoutine(JSON.stringify({
   format:'GuitarLabRoutine',version:1,id:'incoming',name:'Shared warm-up',steps:[{kind:'warmup',seconds:60}]
  })));
  const saved=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('guitar.saved-routines.v1')).length);
  assert.equal(await saved(),1);
  await emit({...prices,active:'monthly'});
  await frame.locator('.mr-preview').getByRole('button',{name:'Import',exact:true}).click();
  assert.equal(await saved(),2);
  await emit(prices);
  assert(await page.isVisible('#freePicker'));
  assert.equal(await choices.count(),2);
  await choices.last().check();
  await choices.first().check();
  assert(!await choices.last().isChecked());
  assert.equal(await page.innerText('#pickConfirm'),'Confirm (1/1)');
  await page.click('#pickConfirm');
  assert.equal(await frame.locator('[title="Edit"]').count(),1);
  assert.equal(await frame.locator('[title="Delete"]').count(),2);
  const locked=frame.locator('.mr-card').filter({hasText:'Unlock with Pro'});
  await locked.getByText('Unlock with Pro').click();
  assert.match(await page.innerText('#planIntro'),/one active/);
  await page.click('#planClose');
  await emit({...prices,active:'yearly'});
  assert.equal(await frame.locator('[title="Edit"]').count(),2);
  await emit(prices);
  await locked.locator('[title="Delete"]').click();
  await frame.locator('dialog[open]').getByRole('button',{name:'Delete',exact:true}).click();
  assert.equal(await saved(),1);
  await frame.locator('[title="Edit"]').first().click();
  assert(!await page.isVisible('#plans'));
  const go=path=>page.evaluate(p=>practiceGo(p),path);
  const click=selector=>frame.locator(selector).click();
  await page.setViewportSize({width:430,height:839});
  await go('/scale-practice.html');
  await frame.locator('[data-guitar-surface]').waitFor();
  if(await frame.locator('#scaleToggle').isVisible())await click('#scaleToggle');
  const key=frame.locator('#scaleKey');
  for(const free of ['9','7','0']){
   await key.selectOption(free);
   assert.equal(await key.inputValue(),free);
  }
  await key.selectOption('4');
  assert.equal(await key.inputValue(),'0');
  assert.match(await page.innerText('#planIntro'),/12 keys/);
  await emit({...prices,active:'monthly'});
  assert.equal(await key.inputValue(),'4');
  await emit(prices);
  await go('/mic-practice.html?mode=timing');
  const pattern=frame.locator('.mx-choice select');
  await pattern.selectOption('DUDUDUDU');
  await pattern.selectOption('');
  assert.equal(await pattern.inputValue(),'DUDUDUDU');
  assert.match(await page.innerText('#planIntro'),/custom patterns/);
  await emit({...prices,active:'yearly'});
  assert(await frame.locator('.mx-strokes.editing').isVisible());
  await emit(prices);
  await go('/bar-changes.html');
  await frame.getByRole('button',{name:/Rhythm/}).click();
  await click('.mx-strokes button:first-child');
  assert.match(await page.innerText('#planIntro'),/custom patterns/);
  await page.click('#planClose');
  await go('/routines.html?auto=1');
  await click('[data-minutes="20"]');
  assert.equal(await frame.locator('#minutes').inputValue(),'10');
  assert.match(await page.innerText('#planIntro'),/10-minute/);
  await emit({...prices,active:'monthly'});
  assert.equal(await frame.locator('#minutes').inputValue(),'20');
  await click('#generate');
  assert.match(await frame.locator('#planTotal').innerText(),/20 min/);
  await emit(prices);
  await page.evaluate(()=>{
   const plan=JSON.parse(localStorage['guitar.saved-routines.v1'])[0];
   const key=JSON.stringify([plan.id,plan.steps.map(s=>[s.kind,s.seconds,s.scaleKey,s.scaleType,s.songs])]);
   localStorage['guitar.practice-scores.v1']=JSON.stringify([1,9].map(days=>({key,id:Date.now()-days*86400000,items:[],score:days===1?75:99})));
  });
  await go('/routines.html?mine=1');
  const score=frame.locator('.mr-score').first();
  assert.match(await score.innerText(),/Best 75/);
  await frame.getByText('View older scores · Pro').click();
  assert.match(await page.innerText('#planIntro'),/7 days/);
  await emit({...prices,active:'yearly'});
  assert.match(await score.innerText(),/Best 99/);
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage['guitar.practice-scores.v1']).length),2);
  assert.deepEqual(errors,[]);
 }finally{await page.close();}
};
