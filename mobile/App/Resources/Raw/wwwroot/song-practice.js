(()=>{
 'use strict';
 function analyse(changes){
  const names=new Map(),chords=new Set(),counts=new Map(),missing=new Set();
  let previous;
  for(const {name} of changes){
   if(!names.has(name)){
    const parsed=GuitarChords.parse(name);
    let drill=null;
    if(parsed&&GuitarChords.shapes(name).length){
     chords.add(name);
     if(parsed.root===parsed.bass&&songDrillTypes.includes(parsed.quality))
      drill=songDrillRoots[parsed.root]+parsed.quality;
    }else missing.add(name);
    names.set(name,drill);
   }
   const next=names.get(name);
   if(previous&&next&&next!==previous){
    // The drills alternate both ways. Combine reverse occurrences.
    const key=[previous,next].sort().join('|');
    if(!counts.has(key))counts.set(key,{pair:[previous,next],count:0});
    counts.get(key).count++;
   }
   previous=next;
  }
  return {chords:[...chords],missing:[...missing],moves:[...counts.values()].sort((a,b)=>b.count-a.count)};
 }
 function generate(song,chords,pairs,minutes,capo,rhythm){
  const steps=[],add=(kind,seconds,extra={})=>steps.push({...GuitarRoutinePlan.activities[kind],kind,seconds,...extra});
  const bpm=Math.max(20,Math.min(180,Math.round((rhythm?.bpm||80)*.75)));
  const meter=['2/4','3/4','4/4','6/8','9/8','12/8'].includes(rhythm?.meter)?rhythm.meter:'4/4';
  const [warm,clean,bar,match]=({5:[30,60,30,60],10:[60,90,60,90],15:[60,120,120,120],30:[120,300,240,300]})[minutes];
  add('warmup',warm);
  add('clean',clean,{title:'Chord Clean Check',url:'/mic-practice.html?mode=chord',chords,capo,
   note:'Pluck each string, then strum. The next chord appears automatically.'});
  const focus=pairs.slice(0,2);
  if(minutes>5)for(const pair of focus)add('changes',60,{pair,title:'1 min · '+pair.join(' ↔ '),note:'Alternate these chords for one minute.'});
  for(const pair of focus)add('bar',bar,{pair,bpm,meter,pattern:StrumPatterns.validate(null,meter),
   title:'Bar changes · '+pair.join(' ↔ '),note:'Change every bar at '+bpm+' BPM · '+meter+'.'});
  const target={songs:[song.id],songTitles:{[song.id]:song.title},directSong:true};
  add('match',match,{...target,note:'Play along and check your chord timing.'});
  add('song',minutes*60-steps.reduce((n,s)=>n+s.seconds,0),{...target,note:'Play through the song at your own pace.'});
  return {version:1,songPractice:true,name:song.title,minutes,goal:'songs',steps,
   why:chords.length+' chord'+(chords.length===1?'':'s')+' · '+(focus.map(p=>p.join(' ↔ ')).join('   /   ')||'Play along')};
 }
 function show(song,changes,capo,rhythm,start){
  const {chords,moves,missing}=analyse(changes);
  const dialog=document.getElementById('songPractice'),find=id=>dialog.querySelector('#'+id);
  find('practiceSongName').textContent=song.title;
  find('practiceChords').textContent=chords.join('   ·   ')||'No playable chords on this sheet.';
  find('practiceDetails').textContent='Check each chord once per round. Finish each one with a full strum.'+
    (missing.length?' No shape available for '+missing.join(', ')+'.':'');
  const slots=find('practicePairs');
  slots.replaceChildren();
  const selectors=moves.slice(0,2).map((move,i)=>{
   const select=document.createElement('select');
   select.setAttribute('aria-label','Movement '+(i+1));
   moves.forEach(({pair,count},j)=>select.add(new Option(pair.join('   ↔   ')+'   ·   '+count+'×',j)));
   if(i)select.add(new Option('Only one movement',''));
   select.value=String(i);
   let last=select.value;
   select.onchange=()=>{
    const other=selectors[1-i];
    if(other&&other.value===select.value){
     other.value=last||String(moves.findIndex((_,k)=>String(k)!==select.value));
     other.dispatchEvent(new Event('sync'));
    }
    last=select.value;
   };
   select.addEventListener('sync',()=>last=select.value);
   slots.append(select);return select;
  });
  find('practicePairHeading').hidden=!moves.length;
  const duration=find('practiceMinutes');
  duration.value=hasPro()?'15':'10';
  for(const option of duration.options)option.disabled=!hasPro()&&option.value!=='10';
  find('practiceNotice').textContent=GuitarRoutineSession.read()?.active&&!GuitarRoutineSession.read()?.complete?'Starting replaces the current practice session.':'';
  find('practiceStart').disabled=!chords.length;
  find('practiceStart').onclick=()=>{
   const pairs=selectors.filter(s=>s.value!=='').map(s=>moves[+s.value].pair);
   const plan=generate(song,chords,pairs,hasPro()?+duration.value:10,capo,rhythm);
   if(!GuitarRoutineSession.save({version:1,plan,index:0,left:plan.steps[0].seconds,active:false,complete:false,deadline:null})){
    find('practiceNotice').textContent='Could not save the session. Check device storage.';return;
   }
   dialog.close();start();
  };
  dialog.showModal();
 }
 // Match the source song by ID, even when the saved routine was renamed.
 function savedFor(id){
  try{
   const plans=JSON.parse(localStorage.getItem('guitar.saved-routines.v1')||'[]');
   return plans.find(plan=>plan.id&&plan.steps?.some(s=>s.directSong&&s.songs?.includes(id)))||null;
  }catch{return null;}
 }
 function openSaved(plan){
  if(!practiceAccess.canRun(plan.id))return leaveRoutineSongs('/routines.html?mine=1');
  const current=GuitarRoutineSession.read();
  const resume=current?.plan.id===plan.id&&current.plan.updated===plan.updated&&!current.complete;
  const session=resume?current:{version:1,plan,index:0,left:plan.steps[0].seconds,deadline:null,active:false,complete:false};
  session.plan.steps.forEach(resolveSuggestions);
  session.fromSong=true;
  if(!GuitarRoutineSession.save(session))return false;
  leaveRoutineSongs('/routines.html');
  return true;
 }
 window.SongPractice={show,analyse,generate,savedFor,openSaved};
})();
