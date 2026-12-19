(() => {
 const groups = {
  'Warm-up & fitness':[
   ['Before playing','Prepare your hands and body','warmup-fitness?group=warmup'],
   ['Without weights','Bodyweight exercises','warmup-fitness?group=body'],
   ['With weights','Strength exercises','warmup-fitness?group=weights']],
  'Routines':[['Build a routine','Choose your time and focus','routines']],
  'Chords':[['1 Minute Changes','Alternate between two chords','changes'],
   ['Chord Clean Check','Listen to each string','mic-practice?mode=chord'],
   ['Guess the Chord','Recognize chords by ear','guess-chord']],
  'Notes & scales':[['Scales','Follow notes or play along','scale-practice'],
   ['Find the Note','Play your guitar or tap a string','fretboard-map?mode=quiz']],
  'Rhythm':[['Change After a Bar','Change chords on the beat','bar-changes'],
   ['Strumming Timing','Practice with the click','mic-practice?mode=timing']],
  'Free practice':[['Play along','Open the song library','song-library']]
 };
 const icons={
  'Warm-up & fitness':['warmupBeforePlaying','fitnessWithoutWeights','fitnessWithWeights'],
  'Routines':['routineBuilder'],'Chords':['oneMinuteChanges','cleanChordPractice','guessChord'],
  'Notes & scales':['followNotes','findNotes'],'Rhythm':['barChanges','strummingPractice']
 };
 const nav=$('practiceTiles').querySelector('nav'), host=$('exerciseHost');
 for(const [label,items] of Object.entries(groups)){
  const tab=document.createElement('button');
  tab.textContent=label;
  tab.onclick=()=>{
   for(const b of nav.children)b.setAttribute('aria-pressed',String(b===tab));
   $('freeSession').hidden=label!=='Free practice';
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
 nav.children[2].click();
 let minutes=10, elapsed=0, since=0;
 const sessionTime=()=>elapsed+(since?Date.now()-since:0);
 function drawTimer(){
  wake();
  const left=Math.ceil((minutes*60000-sessionTime())/1000);
  if(left<=0){finish();return;}
  const clock=Math.floor(left/60)+':'+String(left%60).padStart(2,'0');
  $('freeClock').textContent=clock;
  nav.lastChild.textContent=since?'Free · '+clock:'Free practice';
  $('lessFree').disabled=!!(since||elapsed)||minutes<=1;
  $('moreFree').disabled=!!(since||elapsed)||minutes>=120;
  $('startFree').textContent=since?'Pause':elapsed?'Resume':'Start';
  $('finishFree').disabled=!(since||elapsed);
  $('freeTotal').textContent='Today · '+Math.floor(Number(localStorage.getItem(dayKey()))/60000)+' min';
 }
 function dayKey(){return 'practice.free.'+new Date().toDateString();}
 function finish(){
  const key=dayKey();
  localStorage.setItem(key,Number(localStorage.getItem(key))+Math.min(minutes*60000,sessionTime()));
  elapsed=since=0;drawTimer();
 }
 $('startFree').onclick=()=>{if(since){elapsed=sessionTime();since=0;}else since=Date.now();drawTimer();};
 $('finishFree').onclick=finish;
 $('lessFree').onclick=()=>{minutes--;drawTimer();};
 $('moreFree').onclick=()=>{minutes++;drawTimer();};
 setInterval(()=>{if(since)drawTimer();},500);

 const send=(action,value)=>window.webkit?.messageHandlers?.songs?.postMessage(JSON.stringify({action,value}));
 let awake=false;
 function wake(){
  const active=!!(since||frame);
  if(awake!==active){awake=active;send('practiceAwake',active);}
 }
 let capture,sequence=0,frame,params,life,resume=false;
 drawTimer();
 const songs=window.songEvent;
 window.songEvent=e=>{
  if(e.type!=='practice')return songs(e);
  if(e.data.id===capture?.id)capture.receive(e.data.sample);
 };
 function stream(names,signal,receive,threshold,owner=life.signal){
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
   audioMode('auto');send('practice',{names,id,threshold});
  });
 }
 window.calibrationStream=(signal,receive)=>stream([],signal,receive,undefined,signal);
 function fit(){
  if(!frame)return;
  const w=host.clientWidth,h=host.clientHeight;
  const responsive=['changes','bar-changes','scale-practice','mic-practice'].includes(frame.title)&&
   (frame.title!=='mic-practice'||params?.get('mode')==='timing');
  const scale=responsive?1:w>h?Math.min(1,w/940,h/550):Math.min(1,w/480);
  Object.assign(frame.style,{width:w/scale+'px',height:h/scale+'px',transform:'scale('+scale+')'});
 }
 new ResizeObserver(fit).observe(host);
 window.resumePractice=()=>{if(resume){resume=false;practiceGo('/routines.html');}};
 window.practiceGo=path=>{
  const url=new URL(path,'https://practice.local');
  if(url.origin!=='https://practice.local')return;
  let key=url.pathname.slice(1).replace(/\.html$/,'');
  if(key==='practice'&&url.searchParams.get('routineExercise')==='changes')key='changes';
  if(key==='practice'&&params?.get('from')==='routine')key='routines';
  if(!practicePages[key]&&!['practice','fretboard-map','song-library'].includes(key))return;
  life?.abort();host.replaceChildren();frame=null;host.hidden=true;
  params=url.searchParams;
  if(!practicePages[key])wake();
  if(key==='practice')return showHome();
  if(key==='fretboard-map'||key==='song-library'){
   resume=params.get('from')==='routine';
   return key==='fretboard-map'?openMap('quiz'):$('songsTab').click();
  }
  currentPage='exercise';$('homeMenu').hidden=true;host.hidden=false;
  life=new AbortController();
  frame=document.createElement('iframe');frame.title=key;frame.srcdoc=practicePages[key];
  host.append(frame);fit();wake();
 };
 document.addEventListener('visibilitychange',()=>{if(document.hidden)capture?.stop('Practice paused. Start again when ready.');});
 window.setupPractice=w=>{
  const doc=w.document,owner=life.signal;
  w.practiceSearch=params.toString();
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
  const round=minuteRound();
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
 function minuteRound(){
  const key='practice.minuteHistory';
  const history=JSON.parse(localStorage.getItem(key)||'[]');
  let r,ctl,end;
  function scores(first,second){
   const results=history.filter(x=>x.first===first&&x.second===second||x.first===second&&x.second===first);
   return {last:results[0]?.correctChords??null,best:results.length?Math.max(...results.map(x=>x.correctChords)):null};
  }
  function save(){
   const row={first:r.first,second:r.second,correctChords:r.correctChords,changes:r.changes,finished:new Date().toISOString()};
   try{localStorage.setItem(key,JSON.stringify([row,...history]));history.unshift(row);r.saved=true;}
   catch{r.error='Could not save this score. Check device storage.';}
  }
  function update(){
   if(r?.status!=='running'||r.paused)return;
   r.remaining=Math.max(0,(end-performance.now())/1000);
   if(!r.remaining){r.status='completed';ctl.abort();save();}
  }
  return (path,opts)=>{
   const url=new URL(path,'https://practice.local'),action=url.pathname.split('/').pop();
   update();
   if(action==='pause'&&r?.status==='running'&&!r.paused){r.paused=true;r.pausedAt=performance.now();}
   if(action==='resume'&&r?.status==='running'&&r.paused){end+=performance.now()-r.pausedAt;r.paused=false;}
   if(action==='scores')return scores(url.searchParams.get('first'),url.searchParams.get('second'));
   if(action==='history')return history;
   if(action==='cancel'&&r&&r.status!=='completed'){r.status='cancelled';ctl.abort();}
   if(action==='save'&&r?.status==='completed'&&!r.saved)save();
   if(action==='start'){
    const {first,second,sensitivity}=JSON.parse(opts.body);
    ctl=new AbortController();
    const state=r={id:Date.now(),first,second,previous:scores(first,second),status:'preparing',
      remaining:60,correctChords:0,changes:0,target:first,saved:false};
    let hits=0;
    stream([first,second],ctl.signal,s=>{
     if(r.status==='preparing'){end=performance.now()+60000;r.status='running';}
     update();if(r.status!=='running'||r.paused)return;
     if(s.startsWith('pcm:')){
      const pcm=new Int16Array(Uint8Array.from(atob(s.slice(4)),x=>x.charCodeAt(0)).buffer);
      r.rms=Math.sqrt(pcm.reduce((sum,x)=>sum+x*x,0)/pcm.length)/32768;return;
     }
     r.detected=s;
     hits=s===r.target?hits+1:0;
     if(hits===2){r.correctChords++;r.changes=r.correctChords-1;r.target=r.target===first?second:first;hits=0;}
    },sensitivity).catch(e=>{state.status='error';state.error=e.message;});
   }
   return r||null;
  };
 }
})();
