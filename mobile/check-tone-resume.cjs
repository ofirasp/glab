const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const read=name=>fs.readFileSync(__dirname+'/App/Resources/Raw/wwwroot/'+name+'.js','utf8');
class FakeAudio {
  state='running';
  async resume(){this.state='running';}
  async close(){this.state='closed';}
}
const events={},document={hidden:false,addEventListener(name,fn){events[name]=fn;}};
const host={document,AudioContext:FakeAudio,navigator:{},addEventListener:document.addEventListener};
host.window=host;
vm.runInNewContext(read('mobile').split('// Preserve the shared renderer')[0]+read('tuner').split('function sound(')[0]+';window.play=async()=>{await audio();return ctx}',host);
(async()=>{
 let player=await host.play();
 assert.equal(await host.play(),player);
 for(let i=0;i<12;i++){
   if(i%3===0){document.hidden=true;events.visibilitychange();document.hidden=false;events.visibilitychange();}
   if(i%3===1)host.invalidateToneAudio();
   if(i%3===2)events.pagehide();
   const old=player;
   player=await host.play();
   assert.notEqual(player,old);
   assert.equal(old.state,'closed');
   assert.equal(await host.play(),player);
 }
 for(const state of ['closed','interrupted']){
   player.state=state;
   const next=await host.play();
   assert.notEqual(next,player);player=next;
 }
 const pack={window:{}};
 vm.runInNewContext(fs.readFileSync(__dirname+'/App/obj/practice-pack.js','utf8').split('\n')[0],pack);
 for(const html of Object.values(pack.window.practicePages)){
   assert(!html.includes('new AudioContext()'));
   for(const [,src] of html.matchAll(/<script>([\s\S]*?)<\/script>/g))new vm.Script(src);
 }
 console.log('Passed 12 lifecycle cycles, closed/interrupted audio and practice script checks');
})().catch(e=>{console.error(e);process.exitCode=1;});
