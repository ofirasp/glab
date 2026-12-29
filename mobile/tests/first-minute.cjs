const assert=require('node:assert/strict');
module.exports=async(browser,url)=>{
 const errors=[];
 for(const lang of ['en','ar','he','ja','de','ru','pt','fr','ko','pl','tr','it','es']){
  const p=await browser.newPage({viewport:{width:375,height:667},locale:lang,offline:true});
  p.setDefaultTimeout(4000);
  p.on('pageerror',e=>{errors.push(e.message);console.error(e.stack)});
  await p.addInitScript(()=>{
   window.commands=[];
   window.webkit={messageHandlers:{songs:{postMessage(raw){
    const {action,value}=JSON.parse(raw);
    commands.push({action,value});
    const demo={id:'demo',demo:true,title:'Example',backing:true,duration:100};
    if(action==='list')songEvent({type:'list',data:{songs:[demo],linked:false}});
    if(action==='open')songEvent({type:'song',data:{...demo,cues:[],audioFile:'a.mp3',backingFile:'b.mp3',pages:0}});
   }}}};
  });
  await p.goto(url);
  const popup=p.locator('#firstMinute[open]');
  await popup.waitFor();
  assert.equal(await popup.locator('.fm-choice').count(),3);
  assert(await popup.evaluate(d=>d.scrollWidth<=d.clientWidth));
  if(lang!=='en')assert(!/Play a song|Improve my playing|Explore on my own/.test(await popup.innerText()),lang);
  const exercise=async()=>{
   if(lang==='en'){
    await p.click('[data-path=song]');
    await p.evaluate(()=>{
     if(!commands.some(c=>c.action==='play'))throw Error('No demo playback');
     for(let i=0;i<=31;i++)songEvent({type:'clock',data:{t:i,playing:true}});
    });
   }else if(lang==='he'){
    await p.click('[data-path=clean]');
    await p.click('.fm-primary');
    await p.evaluate(()=>{
     const {id,names}=commands.filter(c=>c.action==='practice').at(-1).value;
     let f=0;
     const send=sample=>songEvent({type:'practice',data:{id,sample}});
     for(const midi of names)for(const v of [800,700,500,0,0,0,0,0,0])
      send('note:'+ ++f+':'+Math.round(44000*2**((midi-69)/12))+':'+v);
     send('note:'+ ++f+':0:700');
     send('strum:'+(f+4)+':1');send('strum:'+(f+5)+':1');
    });
   }else if(lang==='ar'){
    await p.click('[data-path=changes]');
    await p.click('.fm-primary');
    await p.evaluate(()=>{
     const {id}=commands.filter(c=>c.action==='practice').at(-1).value;
     for(const sample of ['Em','Em','G','G'])songEvent({type:'practice',data:{id,sample}});
     const now=performance.now();performance.now=()=>now+31000;
    });
   }else if(lang==='es'){
    await p.click('[data-path=changes]');
    await p.click('.fm-primary');
    await p.evaluate(()=>{
     const {id}=commands.filter(c=>c.action==='practice').at(-1).value;
     songEvent({type:'practice',data:{id,sample:'denied'}});
    });
    await p.waitForSelector('.fm-primary:visible');
    assert.equal(await p.evaluate(()=>GuitarProgress.rank().xp),0);
    await p.click('.fm-skip');
    await p.click('.fm-skip');
   }else if(lang==='de'){
    await p.evaluate(()=>firstMinute.interrupt());
    assert.equal(await popup.count(),0);
   }else if(lang==='fr'){
    await p.click('.fm-secondary');
    await p.waitForSelector('#addAudio');
   }else{
    await p.click('.fm-skip');
   }
  };
  await exercise();
  if(['ar','en','he'].includes(lang)){
   await p.waitForSelector('.fm-star');
   assert.equal(await p.evaluate(()=>GuitarProgress.rank().xp),20);
   await p.click('.fm-primary');
   await p.reload();
   await p.waitForSelector('#fm-next');
   assert.equal(await p.locator('#replayWelcome').count(),0);
   // Stand in for the native preview plan renderer on this shared page.
   await p.evaluate(()=>{
    const toggle=document.createElement('button');
    toggle.id='previewSwitch';
    document.getElementById('planCurrent').after(toggle);
    firstMinute.enableReplay();
    firstMinute.enableReplay();
   });
   const snapshot=()=>p.evaluate(()=>[GuitarProgress.rank().xp,localStorage.getItem('guitar.firstMinute'),localStorage.getItem(GuitarProgress.storage)]);
   const before=await snapshot();
   for(let run=0;run<2;run++){
    await p.click('#timingSettings');
    await p.click('#replayWelcome');
    await popup.waitFor();
    assert.equal(await p.locator('#globalSettings[open]').count(),0);
    await exercise();
    await p.waitForSelector('.fm-star');
    assert.match(await p.innerText('.fm-xp'),/0 XP/);
    await p.click('.fm-primary');
    assert.deepEqual(await snapshot(),before);
    assert.equal(await p.locator('#fm-next').count(),1);
   }
   await p.click('#fm-next button:last-child');
  }
  await p.reload();
  assert.equal(await popup.count(),0);
  assert.equal(await p.locator('#fm-next').count(),0);
  await p.close();
 }
 assert.deepEqual(errors,[]);
 console.log('First minute passed for 13 languages, all three rewards, import, skip and persistence.');
};
