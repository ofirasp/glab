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
   songEvent({type:'list',data:{songs:[song]}});
   songEvent({type:'song',data:song});
   featureTour.close();
   document.getElementById('practiceThisSong').click();
   return {info,durations,open:document.querySelector('#songPractice').open};
  });
  assert(result.durations.every(Boolean));assert(result.open);
  assert.deepEqual(result.info.chords,['G','C','Am','D']);
  assert.deepEqual(result.info.moves[0],{pair:['G','C'],count:3});
  await page.evaluate(()=>document.getElementById('practiceStart').click());
  const routine=page.frameLocator('iframe[title=routines]');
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
  assert.deepEqual(errors,[]);
  console.log('Passed song routine durations, movement cap, full clean cycle and aggregate grade.');
 }finally{await page.close()}
};
