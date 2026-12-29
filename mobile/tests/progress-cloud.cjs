// Run against the iOS and Android packaged pages with an in-memory folder.
const assert=require('node:assert/strict');
module.exports=async function progressCloud(browser,iosURL,androidURL){
 const files=new Map(),pages=[],errors=[];
 async function device(url){
  const p=await browser.newPage({offline:true,viewport:{width:390,height:844}});
  pages.push(p);
  p.on('pageerror',e=>errors.push(e.message));
  await p.addInitScript(()=>localStorage.setItem('guitar.firstMinute','done'));
  await p.goto(url);
  await p.evaluate(()=>{
   window.packets=[];
   window.webkit??={};
   window.webkit.messageHandlers??={};
   window.webkit.messageHandlers.songs={postMessage:s=>{
    const {action,value}=JSON.parse(s);
    if(action==='cloudPractice')packets.push(value);
   }};
  });
  return p;
 }
 const connect=(p,linked=true)=>p.evaluate(linked=>songEvent({type:'cloudState',data:{
  linked,library:linked?'linked':'local',folder:linked?'GuitarLab':'',drive:linked
 }}),linked);
 const log=(p,event)=>p.evaluate(event=>GuitarProgress.log(event),event);
 async function exchange(p,during){
  const packet=await p.evaluate(()=>{cloudPractice.sync(true);return packets.shift();});
  assert(packet?.writer);
  const previous=[...files.values()];
  files.set(packet.writer,packet.rows);
  if(during)await during();
  await p.evaluate(files=>songEvent({type:'cloudPractice',data:{library:'linked',files}}),previous);
 }
 try{
  const a=await device(iosURL),b=await device(androidURL);
  await log(a,{kind:'clean',score:100,seconds:180});
  await log(b,{kind:'changes',score:60,seconds:120});
  await connect(a);await exchange(a);
  await connect(b);await exchange(b,()=>log(b,{kind:'song'}));
  await exchange(b);await exchange(a);
  await exchange(a);await exchange(b);
  for(const page of [a,b]){
   const text=await page.innerText('#progressEntry');
   assert.match(text,/50 \/ 250 XP/);
   assert.match(text,/5 min/);
   assert.match(text,/82 \/ 100/);
   assert.match(text,/1-day streak/);
   await connect(page,false);
   await page.evaluate(()=>cloudPractice.sync(true));
   assert.equal(await page.evaluate(()=>packets.length),0);
  }
  await log(a,{kind:'routine'});
  await log(b,{kind:'scales',setting:'5'});
  await connect(a);await exchange(a);
  await connect(b);await exchange(b);await exchange(a);
  for(const page of [a,b]){
   assert.match(await page.innerText('#progressEntry'),/90 \/ 250 XP/);
   await page.reload();
   assert.match(await page.innerText('#progressEntry'),/90 \/ 250 XP/);
  }
  assert.deepEqual(errors,[]);
 }finally{await Promise.all(pages.map(p=>p.close()));}
};
