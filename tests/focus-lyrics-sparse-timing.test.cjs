const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync(path.join(__dirname,'../src/GuitarPracticeLab.Web/wwwroot/chord-focus-lyrics.js'),'utf8');
async function run(cues,positions,frames){
 const elements=Object.fromEntries(['stageFocusLyrics','stageNextLyrics'].map(id=>[id,{textContent:'',dataset:{}}]));
 const context={window:{},document:{getElementById:id=>elements[id]},request:url=>Promise.resolve(url.includes('/focus-lyrics')?cues:positions)};vm.runInNewContext(source,context);
 const song={id:'sparse',chordAnalysis:{changes:[]}};const show=frame=>context.window.ChordFocusLyrics.show(frame.time,song,frame.options);
 show(frames[0]);await Promise.resolve();return frames.map(frame=>{show(frame);return Object.values(elements).map(e=>e.textContent);});
}
(async()=>{
 const positions=[{key:'1:1',page:1,x:.1,y:.2,text:'First printed row',nextText:'Second printed row'},
 {key:'1:2',page:1,x:.1,y:.3,text:'Second printed row',nextText:'Third printed row'}];
 const cues=[{start:96.17,end:98.18,text:'First printed row',wordAligned:true},{start:112.96,end:117.43,text:'Much later row',wordAligned:true}];
 const frames=[95.5,96.2,97.5,98.3].map(time=>({time,options:{autoActive:true,position:{key:'1:1'}}}));
 const pairs=await run(cues,positions,frames);for(const pair of pairs)assert.deepEqual(pair,['First printed row','Second printed row'],'Sparse word cue must not switch either PDF row');
 const transition=await run(cues,positions,[{time:97,options:{autoActive:true,position:{key:'1:2'}}}]);assert.deepEqual(transition[0],['Second printed row','Third printed row']);
 const manual=await run(cues,positions,[{time:97,options:{autoActive:false,point:{page:1,y:.29}}}]);assert.deepEqual(manual[0],['Second printed row','Third printed row']);
 const unmatched=await run(cues,positions,[{time:97,options:{autoActive:true,position:{key:'missing'}}}]);assert.deepEqual(unmatched[0],['',''],'No fabricated replacement when auto PDF has no current match');
 const fallback=await run(cues,[],[{time:97,options:{autoActive:false}}]);assert.deepEqual(fallback[0],['First printed row','Much later row'],'Timing remains available without PDF positions');
 if(process.argv[2]){
  const folder=process.argv[2],read=name=>JSON.parse(fs.readFileSync(path.join(folder,name),'utf8'));
  const pdf=read('pdf-lyrics.json'),timed=read('focus-lyrics.json');
  const first=pdf.find(p=>p.key==='1:51'),second=pdf.find(p=>p.key==='1:54');assert.ok(first&&second);
  const videoFrames=[95.5,96.2,97,97.8,98.3,99].map(time=>({time,options:{autoActive:true,position:{key:first.key}}}));
  videoFrames.push({time:101.3,options:{autoActive:true,position:{key:second.key}}});
  const actual=await run(timed,pdf,videoFrames);
  for(let i=0;i<actual.length;i++){const expected=i===actual.length-1?second:first;assert.deepEqual(actual[i],[expected.text||'',expected.nextText||''],'Actual video row pair at '+videoFrames[i].time);}
  console.log('PASS actual Wild World video interval 1:35–1:41: sparse word anchors cannot inject a later line or change PDF row order. Captured data only.');
 }
 console.log('PASS sparse/overlapping word timing, fixed PDF pairs, manual position, missing-match exclusion and timing-only fallback.');
})().catch(error=>{console.error(error);process.exitCode=1;});
