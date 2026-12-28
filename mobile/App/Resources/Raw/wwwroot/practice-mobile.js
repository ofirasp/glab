(() => {
 const groups = {
  'Warm-up & fitness':[
   ['Before playing','Prepare your hands and body','warmup-fitness?group=warmup'],
   ['Without weights','Bodyweight exercises','warmup-fitness?group=body'],
   ['With weights','Strength exercises','warmup-fitness?group=weights']],
  'Chords':[['1 Minute Changes','Alternate between two chords','changes'],
   ['Chord Clean Check','Listen to each string','mic-practice?mode=chord'],
   ['Guess the Chord','Recognize chords by ear','guess-chord']],
  'Notes & scales':[['Scales','Follow notes or play along','scale-practice'],
   ['Find the Note','Play your guitar or tap a string','fretboard-map?mode=quiz']],
  'Rhythm':[['Change After a Bar','Change chords on the beat','bar-changes'],
   ['Strumming Timing','Practice with the click','mic-practice?mode=timing']],
  'Routines':[['My Routines','Create, edit and play saved routines','routines?mine=1'],['Auto Generate Routine','Choose your time and focus','routines?auto=1']],
 };
 const icons={
  'Warm-up & fitness':['warmupBeforePlaying','fitnessWithoutWeights','fitnessWithWeights'],
  'Routines':['routineBuilder','routineBuilder'],'Chords':['oneMinuteChanges','cleanChordPractice','guessChord'],
  'Notes & scales':['followNotes','findNotes'],'Rhythm':['barChanges','strummingPractice']
 };
 const nav=$('practiceTiles').querySelector('nav'), host=$('exerciseHost');
 for(const [label,items] of Object.entries(groups)){
  const tab=document.createElement('button');
  tab.id='practiceCategory'+nav.children.length;
  tab.setAttribute('role','tab');
  tab.setAttribute('aria-controls','drillList');
  const [first,second]=label.split(' & ');
  tab.textContent=first;
  if(second){
   const line=document.createElement('span');
   line.textContent=' & '+second;
   tab.append(line);
  }
  tab.onclick=()=>{
   for(const b of nav.children){
    b.setAttribute('aria-selected',String(b===tab));
    b.tabIndex=b===tab?0:-1;
   }
   $('drillList').setAttribute('aria-labelledby',tab.id);
   $('practiceExercises').replaceChildren(...items.map(([name,detail,url],index)=>{
    const b=document.createElement('button'), small=document.createElement('small');
    const title=document.createElement('span');
    title.textContent=name;small.textContent=detail;title.append(small);
    const svg=practiceIcons[icons[label]?.[index]];
    if(svg)b.insertAdjacentHTML('afterbegin',svg);
    b.append(title);
    b.onclick=()=>practiceGo('/'+url.replace(/^([^?]+)/,'$1.html'));
    return b;
   }));
  };
  nav.append(tab);
 }
 nav.onkeydown=e=>{
  const tabs=[...nav.children],i=tabs.indexOf(e.target);
  const next={ArrowLeft:i-1,ArrowRight:i+1,Home:0,End:tabs.length-1}[e.key];
  if(next===undefined)return;
  e.preventDefault();
  const tab=tabs[(next+tabs.length)%tabs.length];
  tab.focus();tab.click();
 };
 nav.children[0].click();
 function guide(key,title,steps,rect,observe,replay){
  if(!replay&&localStorage.getItem(key))return;
  featureTour.start({title,steps,rect,observe,visit(_,done){
   if(done)localStorage.setItem(key,'1');
  }});
 }
 function practiceTour(replay){
  const first=$('practiceExercises').firstElementChild;
  const steps=[
   [nav,'Choose a category','Switch tabs to explore warm-ups, chords, notes and scales, rhythm, and routines.'],
   [first,'Open an exercise','Tap a card to open it. The short description tells you what you’ll practice.'],
   [nav.lastElementChild,'Build a routine','Choose My Routines to pick exercises yourself, or Auto Generate Routine to build a plan based on your time and focus.']
  ];
  guide('practice.tour','PRACTICE',steps,node=>node.getBoundingClientRect(),[nav,first],replay);
 }
 $('practiceTab').addEventListener('click',()=>practiceTour(false));
 $('practiceGuide').onclick=()=>practiceTour(true);
 window.routinesTour=(doc,replay=false)=>{
  if(frame?.contentDocument!==doc||routineInbox.length||doc.querySelector('dialog[open]'))return;
  const body=doc.querySelector('.mr-body');
  body.scrollTop=0;
  const steps=[
   ['[title="New routine"]','Create a routine','Tap + to name your routine, add exercises, set their duration and change the order.'],
   ['.mr-card','Track your progress','After you practice, each routine shows your latest score, personal best and session count. Repeat it to see your progress.'],
   doc.querySelector('[title="Share"]')
    ? ['[title="Share"]','Share a routine','With Pro, tap Share to send a link. Your friend also needs Pro to import the routine.']
    : ['.mr-card h2','Share a routine','Pro lets you share and import routines using a link. Your friend taps the link to preview and import it.']
  ];
  function rect(selector){
   const node=doc.querySelector(selector);
   if(!node)return;
   if(selector==='[title="Share"]'){
    // Long routines can push the action row below the visible list.
    const bottom=node.getBoundingClientRect().bottom;
    body.scrollTop+=Math.max(0,Math.ceil(bottom-body.getBoundingClientRect().bottom+8));
   }
   const r=node.getBoundingClientRect(),offset=frame.getBoundingClientRect();
   if(selector==='.mr-card'){
    const score=node.querySelector('.mr-score');
    const focus=score&&score.getBoundingClientRect().bottom<body.getBoundingClientRect().bottom?score:node.querySelector('h2');
    const line=focus.getBoundingClientRect();
    return new DOMRect(offset.left+line.left,offset.top+line.top,line.width,line.height);
   }
   return new DOMRect(offset.left+r.left,offset.top+r.top,r.width,r.height);
  }
  guide('routines.tour','MY ROUTINES',steps,rect,[frame,body],replay);
 };
 const send=(action,value)=>window.webkit?.messageHandlers?.songs?.postMessage(JSON.stringify({action,value}));
 let awake=false;
 function wake(){
  const active=!!frame;
  if(awake!==active){awake=active;send('practiceAwake',active);}
 }
 let capture,sequence=0,frame,params,life,resume=false;
 let answers=0,hits=0;
 new MutationObserver(()=>{
  const value=$('score').textContent.match(/(\d+) correct \/ (\d+)/);
  if(!value)return;
  const [,right,n]=value.map(Number);
  if(resume&&params?.get("mode")==="quiz"&&n===answers+1)
   PracticeScore.record('find',right>hits?100:0,[$('mapScale').value,$('mapKey').value]);
  answers=n;hits=right;
 }).observe($('score'),{childList:true,subtree:true});
 const songs=window.songEvent;
 window.songEvent=e=>{
  if(e.type!=='practice')return songs(e);
  if(e.data.id===capture?.id)capture.receive(e.data.sample);
 };
 function stream(names,signal,receive,threshold,owner=life.signal,clean=false){
  return new Promise((resolve,reject)=>{
   if(!window.webkit?.messageHandlers?.songs)return reject(Error('Open Guitar Lab on your device to listen.'));
   if(signal.aborted||owner.aborted)return resolve();
   capture?.stop();
   const id=++sequence;
   function stop(error){
    if(capture?.id!==id)return;
    capture=null;send('practice',null);audioMode('playback');
    owner.removeEventListener('abort',abort);signal.removeEventListener('abort',abort);
    error?reject(Error(error)):resolve();
   }
   const abort=()=>stop();
   capture={id,stop,receive(sample){
    if(['failed','denied'].includes(sample))stop('Check microphone access in Settings.');
    else receive(sample);
   }};
   signal.addEventListener('abort',abort);owner.addEventListener('abort',abort);
   audioMode('auto');send('practice',{names,id,clean,threshold:threshold??(names.length?window.practiceAudio.threshold:undefined)});
  });
 }
 window.calibrationStream=(signal,receive)=>stream([],signal,receive,undefined,signal);
 function fit(){
  if(!frame)return;
  const w=host.clientWidth,h=host.clientHeight;
  const responsive=['changes','bar-changes','scale-practice','mic-practice'].includes(frame.title);
  const scale=responsive||params?.has('mine')?1:w>h?Math.min(1,w/940,h/550):Math.min(1,w/480);
  Object.assign(frame.style,{width:w/scale+'px',height:h/scale+'px',transform:'scale('+scale+')'});
 }
 new ResizeObserver(fit).observe(host);
 window.routineNative=send;
 window.routineInbox=[];
 window.routineShareStatus=message=>frame?.contentWindow?.shareStatus?.(message);
 window.routineShareDone=()=>frame?.contentWindow?.shareDone?.();
 window.routineShareError=()=>frame?.contentWindow?.shareFailed?.();
 window.receiveRoutine=text=>{
  featureTour.close();
  // Android can preview an approved incoming routine. Saving still checks Pro.
  if(!(window.androidBack && text) && practiceAccess.restrict('sharing',()=>window.receiveRoutine(text)))return true;
  routineInbox.push(text);
  const path='/routines.html?mine=1';
  if(frame?.contentWindow?.checkInbox)frame.contentWindow.checkInbox();
  else if(currentPage==='songs')leaveRoutineSongs(path);
  else {showHome();practiceGo(path);}
  return true;
 };
 window.addEventListener('load',()=>send('routineReady',null));
 window.resumePractice=()=>{if(resume){resume=false;practiceGo('/routines.html');}};
 function lockedSession(){
  const id=window.GuitarRoutineSession?.read()?.plan.id;
  return id&&!practiceAccess.canRun(id);
 }
 function checkSession(){
  if(frame&&(params?.get('from')==='routine'||(frame.title==='routines'&&!params.has('auto')&&!params.has('mine')))&&lockedSession())
   practiceGo('/routines.html?mine=1');
 }
 window.addEventListener('plan-changed',checkSession);
 window.addEventListener('practice-restored',checkSession);
 window.practiceGo=path=>{
  const url=new URL(path,'https://practice.local');
  if(url.origin!=='https://practice.local')return;
  let key=url.pathname.slice(1).replace(/\.html$/,'');
  if(key==='practice'&&url.searchParams.get('routineExercise')==='changes')key='changes';
  if(key==='practice'&&params?.get('from')==='routine')key='routines';
  if(((key==='routines'&&!url.searchParams.has('auto')&&!url.searchParams.has('mine'))||url.searchParams.get('from')==='routine')&&lockedSession())
   return practiceGo('/routines.html?mine=1');
  if(!practicePages[key]&&!['practice','fretboard-map','song-library'].includes(key))return;
  featureTour.close();
  resume=false;life?.abort();host.replaceChildren();frame=null;host.hidden=true;
  params=url.searchParams;
  if(!practicePages[key])wake();
  if(key==='practice')return showHome();
  if(key==='fretboard-map'||key==='song-library'){
   resume=params.get('from')==='routine';
   if(key==='fretboard-map')return openMap('quiz');
   document.body.classList.toggle('routine-songs',resume);
   window.dispatchEvent(new Event('guitar-routine-change'));
   return $('songsTab').click();
  }
  currentPage='exercise';$('homeMenu').hidden=true;host.hidden=false;
  life=new AbortController();
  frame=document.createElement('iframe');frame.title=key;frame.addEventListener('load',e=>window.GuitarI18n?.attach(e.target.contentDocument));
  frame.srcdoc=practicePages[key];
  host.append(frame);fit();wake();
 };
 document.addEventListener('visibilitychange',()=>{if(document.hidden)capture?.stop('Practice paused. Start again when ready.');});
 window.pauseScalePlayback=()=>frame?.contentWindow?.pauseScalePlayback?.();
 window.setupPractice=w=>{
  const doc=w.document,owner=life.signal;
  w.practiceSearch=params.toString();
  window.addEventListener('plan-changed',()=>w.dispatchEvent(new w.Event('plan-changed')),{signal:owner});
  let scaleSum=0,scaleNotes=0;
  w.completeScale=key=>{
   if(owner.aborted)return;
   GuitarProgress.log({kind:'scales',setting:key,score:scaleNotes?scaleSum/scaleNotes:null});
   scaleSum=scaleNotes=0;
  };
  w.scorePractice=(...args)=>{
   if(owner.aborted)return;
   const [kind,score]=args;
   if(kind==='scales'){scaleSum+=score;scaleNotes++;}
   else if(['clean','changes','bar','strum'].includes(kind))GuitarProgress.log({kind,score});
   if(params.get('from')==='routine')PracticeScore.record(...args);
  };
  window.addEventListener('routine-library',()=>w.libraryUpdated?.(),{signal:owner});
  doc.addEventListener('click',e=>{
   const a=e.target.closest('a[href]');
   if(!a||e.defaultPrevented)return;
   e.preventDefault();practiceGo(a.getAttribute('href'));
  });
  w.PiMicrophone={...PiMicrophone,
   async load(select){select.replaceChildren(new w.Option('Device microphone','local'));return {available:true};},
   listen(device,signal,report){
    const ctl=new AbortController();
    for(const s of [signal,owner])s.addEventListener('abort',()=>ctl.abort(),{once:true});
    return PiMicrophone.listen(device,ctl.signal,report);
   },
   listenClean(notes,signal,report){
    return stream(notes.map(String),signal,report,undefined,owner,true);
   },
   listenChords(device,names,shift,signal,report){
    let chord=null,seconds=0;
    return stream(names,signal,s=>{
     if(s.startsWith('pcm:')){
      seconds+=.064;report(chord,{audioPcm16:s.slice(4),capturedSeconds:seconds,captureAgeSeconds:0,ageSeconds:.128});
     }else if(s!=='ready')chord=s||null;
    });
   }
  };
  const changes=doc.getElementById('oneMinuteChanges');
  if(changes){
   Object.assign(w,{audio,sound,stopTone,stopMetro});
   Object.defineProperty(w,'ctx',{get:()=>ctx});
   doc.getElementById('practiceTab').onclick=()=>practiceGo('/practice.html');
  }
  // Follow exercise transitions only. Repeated draws must respect a manual timer pause.
  let following=false,stepIndex;
  w.trackActivity=(running,key=null)=>{if(!owner.aborted)GuitarProgress.activity(running,key);};
  owner.addEventListener('abort',()=>GuitarProgress.activity(false),{once:true});
  w.followRoutineTimer=(running,key=null)=>{
   w.trackActivity(running,key);
   if(owner.aborted||following===running)return;
   const store=w.GuitarRoutineSession,state=store?.read();
   if(!store?.inExercise(state))return;
   if(stepIndex===undefined)stepIndex=state.index;
   if(state.index!==stepIndex)return;
   following=running;
   if((state.deadline!==null)!==running)store.toggle(state);
  };
  owner.addEventListener('abort',()=>{
   if(!following)return;
   const store=w.GuitarRoutineSession,state=store?.read();
   if(store?.inExercise(state)&&state.index===stepIndex&&state.deadline!==null)store.toggle(state);
  },{once:true});
  const round=minuteRound(w.followRoutineTimer,w.scorePractice);
  w.fetch=async (path,opts={})=>{
   if(path==='/api/scale-backing')return Response.json([]);
   if(path==='/api/chord-practice/record'){
    return new Response(new ReadableStream({start(c){
     stream([],opts.signal,s=>{
      if(s.startsWith('pcm:'))c.enqueue(Uint8Array.from(atob(s.slice(4)),ch=>ch.charCodeAt(0)));
     }).then(()=>c.close(),e=>c.error(e));
    }}));
   }
   if(path.startsWith('/api/chord-practice/'))return Response.json(round(path,opts));
   throw Error('Unavailable offline');
  };
 };
 function minuteRound(timer,score){
  const key='practice.minuteHistory';
  const history=JSON.parse(localStorage.getItem(key)||'[]');
  let r,ctl,end;
  const visibleHistory=()=>history.filter(row=>practiceAccess.visible(Date.parse(row.finished)));
  function scores(first,second){
   const results=visibleHistory().filter(x=>x.first===first&&x.second===second||x.first===second&&x.second===first);
   return {last:results[0]?.correctChords??null,best:results.length?Math.max(...results.map(x=>x.correctChords)):null};
  }
  function save(){
   if(!r.scored){score('changes',100*r.changes/60,[r.first,r.second].sort());r.scored=true;}
   const row={first:r.first,second:r.second,correctChords:r.correctChords,changes:r.changes,finished:new Date().toISOString()};
   try{localStorage.setItem(key,JSON.stringify([row,...history]));history.unshift(row);r.saved=true;}
   catch{r.error='Could not save this score. Check device storage.';}
  }
  function update(){
   if(r?.status!=='running'||r.paused)return;
   r.remaining=Math.max(0,(end-performance.now())/1000);
   if(!r.remaining){r.status='completed';timer(false);ctl.abort();save();}
  }
  return (path,opts)=>{
   const url=new URL(path,'https://practice.local'),action=url.pathname.split('/').pop();
   update();
   if(action==='pause'&&r?.status==='running'&&!r.paused){r.paused=true;timer(false);r.pausedAt=performance.now();}
   if(action==='resume'&&r?.status==='running'&&r.paused){end+=performance.now()-r.pausedAt;r.paused=false;timer(true);}
   if(action==='scores')return scores(url.searchParams.get('first'),url.searchParams.get('second'));
   if(action==='history')return visibleHistory();
   if(action==='cancel'&&r&&r.status!=='completed'){r.status='cancelled';timer(false);ctl.abort();}
   if(action==='save'&&r?.status==='completed'&&!r.saved)save();
   if(action==='start'){
    const {first,second,sensitivity}=JSON.parse(opts.body);
    ctl=new AbortController();
    const state=r={id:Date.now(),first,second,previous:scores(first,second),status:'preparing',
      remaining:60,correctChords:0,changes:0,target:first,saved:false};
    let hits=0;
    stream([first,second],ctl.signal,s=>{
     if(r.status==='preparing'){end=performance.now()+60000;r.status='running';timer(true);}
     update();if(r.status!=='running'||r.paused)return;
     if(s.startsWith('pcm:')){
      const pcm=new Int16Array(Uint8Array.from(atob(s.slice(4)),x=>x.charCodeAt(0)).buffer);
      r.rms=Math.sqrt(pcm.reduce((sum,x)=>sum+x*x,0)/pcm.length)/32768;return;
     }
     r.detected=s;
     hits=s===r.target?hits+1:0;
     if(hits===2){r.correctChords++;r.changes=r.correctChords-1;r.target=r.target===first?second:first;hits=0;}
    },sensitivity).catch(e=>{if(state===r)timer(false);state.status='error';state.error=e.message;});
   }
   return r||null;
  };
 }
})();
