const assert=require('node:assert/strict');
module.exports=async function checkCloud(browser,url){
 const pages=[],errors=[],files=new Map();
 const state={linked:true,folder:'Cloud/GuitarLab',library:'device-local-key'};
 async function device(width,height){
  const page=await browser.newPage({viewport:{width,height},offline:true});
  pages.push(page);
  page.on('pageerror',error=>errors.push(error.message));
  page.setDefaultTimeout(3200);
  await page.addInitScript(()=>{
   window.commands=[];
   window.webkit={messageHandlers:{songs:{postMessage:s=>commands.push(JSON.parse(s))}}};
  });
  await page.addInitScript(()=>localStorage.setItem('guitar.firstMinute','done'));
  await page.goto(url);
  assert(await page.evaluate(()=>commands.some(c=>c.action==='cloudState')));
  return page;
 }
 const send=(page,type,data)=>page.evaluate(e=>songEvent(e),{type,data});
 async function exchange(page){
  const packet=await page.evaluate(()=>{
   cloudPractice.sync(true);
   const i=commands.findIndex(c=>c.action==='cloudPractice');
   return commands.splice(i,1)[0]?.value;
  });
  assert(packet?.writer);
  const previous=[...files.values()];
  files.set(packet.writer,packet.rows);
  await send(page,'cloudPractice',{library:packet.library,files:previous});
 }
 try{
  const phone=await device(390,844),tablet=await device(1024,768);
  await send(phone,'cloudState',{linked:false,library:'unlinked',phone:'unlinked'});
  // First launch goes straight to the home screen.
  assert(!await phone.isVisible('#cloudSetup'));
  await phone.click('#timingSettings');
  await phone.click('#openCloud');
  assert(await phone.isVisible('#cloudKeep'));
  await phone.click('#cloudChoose');
  await send(phone,'cancel');
  assert(await phone.isVisible('#cloudSetup'));
  await phone.evaluate(()=>{
   localStorage.setItem('guitar.saved-routines.v1',JSON.stringify([{id:'one',name:'First',steps:[{kind:'rest',seconds:30}]}]));
   localStorage.setItem('guitar.practice-scores.v1',JSON.stringify([{id:123,items:[],score:95}]));
   localStorage.setItem('guitar.free.songs','["a","b"]');
   localStorage.setItem('guitar.free.routines','["one"]');
   localStorage.setItem('practice.roomNoise','0.007');
   localStorage.setItem('songs.prefs',JSON.stringify({abc:{capo:5}}));
   localStorage.setItem('guitar-microphone-timing-v1','private');
  });
  await phone.click('#cloudChoose');
  await send(phone,'cloudState',state);
  await send(phone,'done','Ready');
  assert(!await phone.isVisible('#cloudSetup'));
  await exchange(phone);
  assert(!JSON.stringify([...files.values()]).includes('private'));
  await send(tablet,'cloudState',{linked:false,library:'unlinked'});
  assert(!await tablet.isVisible('#cloudSetup'));
  await tablet.click('#timingSettings');
  await tablet.click('#openCloud');
  await tablet.click('#cloudChoose');
  await send(tablet,'cloudState',{...state,library:'tablet-key'});
  await send(tablet,'done','Ready');
  await exchange(tablet);
  assert.equal(await tablet.evaluate(()=>localStorage['guitar.free.songs']),'["a","b"]');
  assert.equal(await tablet.evaluate(()=>localStorage['guitar.free.routines']),'["one"]');
  assert.equal(await tablet.inputValue('#roomNoise'),'0.007');
  assert.equal(await tablet.evaluate(()=>JSON.parse(localStorage['songs.prefs']).abc.capo),5);
  assert.equal(await tablet.evaluate(()=>JSON.parse(localStorage['guitar.saved-routines.v1'])[0].name),'First');
  await tablet.evaluate(()=>{
   localStorage['guitar.saved-routines.v1']='[]';
   localStorage['guitar.practice-scores.v1']=JSON.stringify([{id:456,items:[],score:90},...JSON.parse(localStorage['guitar.practice-scores.v1'])]);
  });
  await exchange(tablet);
  await exchange(phone);
  assert.equal(await phone.evaluate(()=>localStorage['guitar.saved-routines.v1']),'[]');
  assert.deepEqual(await phone.evaluate(()=>JSON.parse(localStorage['guitar.practice-scores.v1']).map(x=>x.score)),[90,95]);
  // Simulate upgrading with a native folder bookmark and no web setup flags.
  await phone.evaluate(()=>localStorage.removeItem('cloud.seen'));
  await phone.reload();
  await send(phone,'cloudState',state);
  assert(!await phone.isVisible('#cloudSetup'));
  assert.deepEqual(await phone.evaluate(()=>commands.filter(c=>c.action==='cloudPractice').map(c=>c.value.library)),[state.library]);
  assert(!await phone.evaluate(()=>commands.some(c=>c.action==='choose')));
  await exchange(phone);
  await phone.click('#timingSettings');
  await phone.click('#openCloud');
  assert(!await phone.isVisible('#cloudKeep'));
  assert.match(await phone.textContent('#cloudCurrent'),/Cloud\/GuitarLab/);
  await exchange(phone);
  await phone.click('#cloudChoose');
  await send(phone,'error','Permission denied');
  assert(await phone.isVisible('#cloudSetup'));
  assert.match(await phone.textContent('#cloudStatus'),/Permission denied/);
  await phone.click('#cloudChoose');
  await send(phone,'cloudState',{...state,library:'other',folder:'Other/GuitarLab'});
  await send(phone,'done','Ready');
  assert.equal(await phone.evaluate(()=>commands.filter(c=>c.action==='cloudPractice').at(-1).value.library),'other');
  await phone.click('#settingsExit');
  await phone.click('#songsTab');
  await phone.click('#songImport');
  await phone.click('#addComputer');
  assert(await phone.evaluate(()=>commands.some(c=>c.action==='imports')));
  await send(phone,'imports',{folder:'GuitarLab',songs:['./First song']});
  assert.equal(await phone.textContent('#folderName'),'GuitarLab');
  assert.deepEqual(errors,[]);
 }finally{await Promise.all(pages.map(p=>p.close()))}
};
