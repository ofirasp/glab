// Run with node tests/clean-feedback.cjs after packing mobile practice pages.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const pack=fs.readFileSync(process.argv[2]||'App/obj/practice-pack.js','utf8');
const ctx={window:{}};
vm.runInNewContext(pack.split('\n')[0],ctx);
const html=ctx.window.practicePages['mic-practice'];
const part=(start,end)=>html.slice(html.indexOf(start),html.indexOf(end,html.indexOf(start)));
assert(!html.includes('id="cleanStrings"'));
assert(html.includes('id="cleanInfo"') && html.includes('id="cleanHelp"'));
assert(html.includes("timing?'Cancel':'Done'"));
for(const script of html.matchAll(/<script>([\s\S]*?)<\/script>/g))new Function(script[1]);
for(const frets of [[3,2,0,0,0,3],[-1,0,2,2,2,0]]){
 const controller=new AbortController(), timers=new Map(), scores=[];
 const targets=frets.flatMap((f,index)=>f<0?[]:[{index,midi:[40,45,50,55,59,64][index]+f}]);
 let state,frame=0;
 const scope={PiMicrophone:{midi:n=>n},setTimeout:(cb,ms)=>{timers.set(ms,cb);return ms},clearTimeout:id=>timers.delete(id)};
 vm.runInNewContext(part('function cleanRounds(', 'function cleanNeck('),scope);
 const round=scope.cleanRounds(targets,s=>scores.push(s),s=>state=s,controller.signal);
 const sample=(note,level)=>round.receive('note:'+ ++frame+':'+(100*note)+':'+level);
 const tick=ms=>{const f=timers.get(ms);timers.delete(ms);f()};
 function pluck(note){sample(0,0);sample(note,800);sample(note,700);sample(note,600)}
 function notes(miss=false){
  targets.forEach(({midi},i)=>pluck(midi+(miss&&!i?1:0)));
  assert.equal(state.results.length,targets.length);
  assert.equal(state.results[0].match,!miss);
  assert.equal(state.resting,false);
 }
 function strum(result){
  sample(0,0);sample(0,1500);
  for(let i=0;i<9;i++){sample(0,1100);round.receive('strum:'+frame+':'+result)}
 }
 tick(5000);assert(state.quiet);
 notes();
 for(let i=0;i<10;i++){sample(64,500);round.receive('strum:'+frame+':1')}
 assert.equal(round.grade().total,0);
 strum(-1);assert.equal(round.grade().total,0);
 strum(1);assert(state.resting);assert.equal(round.grade().percent,100);
 pluck(40);assert.equal(state.results.length,targets.length);
 tick(500);assert.equal(state.results.length,0);
 notes();strum(0);assert.equal(state.strum,false);assert.equal(round.grade().percent,50);
 tick(500);notes(true);strum(1);assert.equal(round.grade().percent,33);
 tick(500);notes();controller.abort();strum(1);
 assert.equal(timers.size,0);assert.deepEqual(scores,[100,0,0]);
}
// Replay detector readings, including a false second attack as a string rings.
for(const partial of [0,12,19,24,28,31]){
 const scope={PiMicrophone:{midi:hz=>69+12*Math.log2(hz/440)},setTimeout(){},clearTimeout(){}};
 vm.runInNewContext(part('function cleanRounds(', 'function cleanNeck('),scope);
 let state, frame=0;
 const round=scope.cleanRounds([43,47,50,55].map(midi=>({midi})),()=>{},s=>state=s,new AbortController().signal);
 function send(midi,...levels){
  for(const level of levels){
   const frequency=midi?Math.round(44000*2**((midi-69)/12)):0;
   round.receive('note:'+ ++frame+':'+frequency+':'+level);
  }
 }
 send(43,800,710,540);
 send(43+partial,90,410,370,310,180,500,480,460,420);
 assert.equal(state.results.length,1,'harmonic advanced the next string');
 send(47,900,820);
 assert.equal(state.results.length,2,'fresh next note over sustain');
 send(47,600,300);
 send(59,850,750);
 send(50,690,610);
 assert.equal(state.results.length,3,'recover from unstable attack');
 assert(state.results.every(r=>r.match));
 send(0,0,0,0,0,0,0);
 send(62,900,800,700);
 assert.equal(state.results.length,4,'deliberate octave after release');
 assert.equal(state.results[3].match,false);
}
console.log('Passed clean, missed strum, wrong note, muted strings, held note, 500ms repeat and incomplete round checks.');
// Run the packed SVG renderer and the Done handler without starting a microphone.
const elements={};
const node=()=>({dataset:{},remove(){},children:[],setAttribute(k,v){this[k]=v},replaceChildren(){this.children=[]},append(n){this.children.push(n)},querySelector(){return node()},querySelectorAll(){return []}});
const el=id=>elements[id]??=node();
const shape={frets:[-1,0,2,2,2,0],labels:[null,null,1,2,3,null]};
const targets=shape.frets.flatMap((f,index)=>f<0?[]:[{index,midi:40+index}]);
const ui={URLSearchParams,window:{practiceSearch:''},timing:false,el,targets,shape,tuning:()=>[40,45,50,55,59,64],document:{createElementNS:node},
 GuitarNeckSurface:{draw:()=>({step:64,postX:30})},PiMicrophone:{noteName:String},
 say:s=>el('message').textContent=s,stop:()=>{}};
vm.runInNewContext(part('function cleanNeck(', 'function clickAt(')+';this.render=drawCleanNeck(shape,444,43)',ui);
const results=[];
ui.render({results,total:0,correct:0});
assert.match(el('cleanPrompt').textContent,/string 5/);
for(const t of targets)results.push({match:true,note:t.midi});
ui.render({results,total:0,correct:0});
assert.match(el('cleanPrompt').textContent,/Strum the full chord/);
ui.render({results,total:1,correct:0,resting:true,strum:false});
assert.match(el('message').textContent,/Chord missed/);
vm.runInNewContext('session={grade:()=>({total:2,correct:1,percent:50})};finishClean()',ui);
assert.match(el('cleanGrade').textContent,/50% · 1 of 2/);
