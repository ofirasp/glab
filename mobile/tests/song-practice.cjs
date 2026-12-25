const assert=require('node:assert/strict');
module.exports=async(browser,url)=>{
 const page=await browser.newPage({offline:true,viewport:{width:390,height:810}});
 page.setDefaultTimeout(5000);
 const errors=[];
 page.on('pageerror',e=>{errors.push(e.message);console.error(e)});
 try{
  await page.addInitScript(()=>{
   window.messages=[];
   const bridge={messageHandlers:{songs:{postMessage:m=>messages.push(JSON.parse(m))}}};
   Object.defineProperty(window,'webkit',{get:()=>bridge,set:()=>{}});
  });
  await page.goto(url);
  const result=await page.evaluate(()=>{
   featureTour.close();
   const song={id:'sample',title:'Practice test',audioFile:'test.mp3',chordAnalysis:{shift:0,
    changes:['G','G','C','G','Am','D','Am','G','C'].map((name,time)=>({name,time}))}};
   const info=SongPractice.analyse(song.chordAnalysis.changes);
   const durations=[];
   for(const m of [5,10,15,30])for(const n of [0,1,2,3]){
    const plan=SongPractice.generate(song,info.chords,info.moves.slice(0,n).map(x=>x.pair),m,0);
    durations.push(plan.steps.reduce((s,v)=>s+v.seconds,0)===m*60&&plan.steps.every(v=>v.seconds>0)&&plan.steps.filter(v=>v.kind==='bar').length===Math.min(n,2));
   }
   document.getElementById('songsTab').click();
   window.libraryData={songs:[{...song,demo:true},{id:'other',title:'Other demo',demo:true}]};
   songEvent({type:'list',data:libraryData});
   songEvent({type:'song',data:song});
   featureTour.close();
   document.getElementById('songBack').click();
   return {info,durations};
  });
  assert(result.durations.every(Boolean));
  assert.equal(await page.locator('#songPlayer #practiceThisSong').count(),0);
  const menu=id=>page.locator('[data-song-id="'+id+'"] .manage-song').click();
  const generate=async()=>{
   await menu('sample');
   assert(!await page.isVisible('#removeSong'));
   assert(!await page.isVisible('#reprocessSong'));
   assert.equal(await page.innerText('#songPracticeAction'),'Generate Practice');
   assert.equal(await page.locator('#manageSong button:visible').count(),2); // Action and Cancel
   await page.click('#songPracticeAction');
   await page.waitForFunction(()=>messages.some(m=>m.action==='practiceSource'));
   await page.evaluate(()=>{
    const {id}=messages.splice(messages.findIndex(m=>m.action==='practiceSource'),1)[0].value;
    songEvent({type:'practiceSource',data:{id,owner:id,changes:libraryData.songs[0].chordAnalysis.changes}});
   });
   assert(await page.isVisible('#songPractice'));
   assert(await page.isVisible('#library'));
  };
  await generate();
  await page.click('#songPractice [aria-label=Close]');
  await generate();
  assert.deepEqual(result.info.chords,['G','C','Am','D']);
  assert.deepEqual(result.info.moves[0],{pair:['G','C'],count:3});
  await page.evaluate(()=>document.getElementById('practiceStart').click());
  const routine=page.frameLocator('iframe[title=routines]');
  // Dismissing the Free limit must preserve the generated routine and selected block.
  await routine.locator('#nextStep').click();
  const before=await page.evaluate(()=>{
   const plan=GuitarRoutineSession.read().plan;
   localStorage.setItem('guitar.saved-routines.v1',JSON.stringify([{...plan,id:'existing',name:'Existing',songPractice:false}]));
   return GuitarRoutineSession.read();
  });
  const save=routine.getByRole('button',{name:'Save',exact:true});
  await save.click();
  await page.locator('#plans').waitFor();
  await page.click('#planClose');
  await routine.locator('#planTitle').waitFor({timeout:2000});
  assert.equal(await routine.locator('#planTitle').innerText(),'Practice test');
  assert.deepEqual(await page.evaluate(()=>GuitarRoutineSession.read()),before);
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('guitar.saved-routines.v1'))[0].id),'existing');
  await page.evaluate(()=>localStorage.removeItem('guitar.saved-routines.v1'));
  await routine.locator('header a').click();
  await page.evaluate(()=>{songEvent({type:'list',data:libraryData});featureTour.close()});
  await menu('other');
  assert(await page.isEnabled('#songPracticeAction'));
  await page.click('#manageSong [value=cancel]');
  // The preview is still current. Regeneration is allowed until a copy is saved.
  await generate();
  await page.click('#songPractice [aria-label=Close]');
  await page.evaluate(()=>{
   const {plan}=GuitarRoutineSession.read();
   localStorage.setItem('guitar.saved-routines.v1',JSON.stringify([{...plan,songPractice:false,id:'one',name:'Renamed'}]));
  });
  await menu('other');
  assert.equal(await page.innerText('#songPracticeAction'),'Generate Practice');
  await page.click('#manageSong [value=cancel]');
  await menu('sample');
  assert.equal(await page.innerText('#songPracticeAction'),'Open Practice');
  assert.equal(await page.locator('#manageSong button:visible').count(),2);
  await page.click('#songPracticeAction');
  await routine.locator('#planTitle').waitFor();
  assert.equal(await routine.locator('#planTitle').innerText(),'Renamed');
  await routine.locator('header a').click();
  await page.evaluate(()=>{
   localStorage.removeItem('guitar.saved-routines.v1');
   songEvent({type:'list',data:libraryData});featureTour.close();
  });
  await generate();
  await page.click('#practiceStart');
  await routine.locator('#nextStep').click();
  await routine.locator('#openExercise').click();
  const clean=page.frameLocator('iframe[title=mic-practice]');
  await clean.locator('#start').click();
  const play=()=>page.evaluate(()=>{
   const {id,names}=messages.filter(x=>x.action==='practice'&&x.value).at(-1).value;
   let frame=0;
   const emit=sample=>songEvent({type:'practice',data:{id,sample}});
   const note=(n,l)=>emit('note:'+ ++frame+':'+Math.round(44000*Math.pow(2,(n-69)/12))+':'+l);
   for(const n of names){note(0,0);note(+n,800);note(+n,700);note(+n,600)}
   note(0,0);note(0,1500);
   for(let i=0;i<9;i++){note(0,1100);emit('strum:'+frame+':1')}
  });
  for(const name of ['C','Am','D','G']){
   await play();
   await clean.locator('#cleanName').filter({hasText:new RegExp('^'+name+' ·')}).waitFor();
  }
  await clean.locator('#cleanTuning button').click();
  await clean.locator('#cleanName').filter({hasText:/^C ·/}).waitFor();
  await clean.locator('#start').click();
  assert.match(await clean.locator('#cleanGrade').innerText(),/100% · 4 of 4/);
  await clean.locator('#routineBarNext').click();
  const changes=page.frameLocator('iframe[title=changes]');
  await changes.locator('.mx-pair').waitFor();
  assert.equal(await changes.locator('#changesFirst').inputValue(),'G');
  assert.equal(await changes.locator('#changesSecond').inputValue(),'C');
  await page.evaluate(()=>practiceGo('/routines.html'));
  for(let i=0;i<4;i++)await routine.locator('#nextStep').click();
  await routine.locator('#openExercise').click();
  assert.equal(await page.evaluate(()=>messages.filter(m=>m.action==='open').at(-1)?.value),'sample');
  assert.deepEqual(await page.evaluate(()=>{
   const {plan}=GuitarRoutineSession.read();
   const key='guitar.saved-routines.v1';
   localStorage.setItem(key,JSON.stringify([{...plan,id:'one',name:'Renamed'}]));
   localStorage.removeItem(GuitarRoutineSession.key);
   const saved=SongPractice.savedFor('sample')?.id;
   localStorage.removeItem(key);
   return [saved,SongPractice.savedFor('sample')];
  }),['one',null]);
  assert.deepEqual(errors,[]);
  console.log('Passed single practice action, direct open, song routine durations, movement cap, full clean cycle and aggregate grade.');
 }finally{await page.close()}
};
