// This device owns its first-run state. Never sync the welcome prompt or microphone state.
(() => {
 const key='guitar.firstMinute';
 let replay=false;
 let state,dialog,card,session,tick,limit,last,elapsed=0,demoActive=false;
 const $=id=>document.getElementById(id);
 const paths={song:'Import an MP3',changes:'1 Minute Changes',clean:'Chord Clean Check'};
 const text=s=>GuitarI18n.text(s);
 function save(value){
  state=value;
  try{localStorage.setItem(key,value);}catch{}
 }
 function node(parent,tag,label,cls=''){
  const n=document.createElement(tag);
  n.className=cls;
  if(label)n.textContent=text(label);
  parent.append(n);
  return n;
 }
 function button(parent,label,action,cls){
  const n=node(parent,'button',label,cls);
  n.onclick=action;
  return n;
 }
 function stop(){
  clearInterval(tick);clearTimeout(limit);
  if(session){session.abort();session=null;if(!replay)GuitarProgress.activity(false);}
 }
 function close(){
  stop();
  if(dialog?.open)dialog.close();
 }
 function dismiss(){close();if(state==='welcome')save('done');}
 function screen(title){
  stop();
  dialog.replaceChildren();
  const brand=node(dialog,'div',null,'fm-brand');
  node(brand,'img').src=window.scoreLogo;
  brand.firstChild.alt='';
  node(brand,'strong','Guitar Lab');
  node(dialog,'h2',title).id='fm-title';
  dialog.scrollTop=0;
 }
 function show(){
  if(!dialog.open)dialog.showModal();
  else dialog.querySelector('button')?.focus({preventScroll:true});
 }
 function welcome(){
  screen('What would you like to play?');
  const choices=node(dialog,'div',null,'fm-choices');
  for(const [id,title,detail,action] of [
   ['song','Play a song','Follow the demo chords · 30 sec',()=>{if(!replay)save('done');close();demoActive=true;last=null;elapsed=0;window.introSongs('demo',replay);}],
   ['changes','Improve my playing','Switch between Em and G · 30 sec',()=>drill(false)],
   ['clean','I’m just starting','Play Em one string at a time',()=>drill(true)]
  ]){
   const b=button(choices,null,action,'fm-choice');
   b.dataset.path=id;
   const icon=node(b,'span',null,'fm-icon');
   icon.setAttribute('aria-hidden','true');
   icon.innerHTML='<svg viewBox="0 0 32 32">'+({
    song:'<path d="M10 23V8l15-4v16M10 13l15-4"/><ellipse cx="6" cy="24" rx="4" ry="3"/><ellipse cx="21" cy="21" rx="4" ry="3"/>',
    changes:'<path d="M4 11h23l-6-6m6 16H4l6 6"/>',
    clean:'<path d="M6 5v22M16 5v22M26 5v22M4 10h24M4 21h24"/><circle cx="16" cy="15" r="3" fill="currentColor"/>'
   })[id]+'</svg>';
   const copy=node(b,'span');
   node(copy,'strong',title);node(copy,'small',detail);
  }
  button(dialog,'Import an MP3',()=>{if(!replay)save('done');close();window.introSongs('import');},'fm-secondary');
  button(dialog,'Explore on my own',dismiss,'fm-skip');
  show();
 }
 function drill(clean){
  screen(clean?'Play Em one string at a time':'Switch between Em and G · 30 sec');
  const board=node(dialog,'div',null,'fm-board');
  const shapes=clean?['Em']:['Em','G'];
  const diagrams=shapes.map(name=>{
   const box=node(board,'div');
   node(box,'b',name);
   const svg=GuitarChordDiagram(GuitarChords.shapes(name)[0],name);
   svg.setAttribute('viewBox','0 30 250 190');
   svg.querySelectorAll('text[y="20"],text[y="235"]').forEach(t=>t.remove());
   box.append(svg);
   return box;
  });
  diagrams[0].className='target';
  const hint=node(dialog,'p',clean?'Press strings 5 and 4 at fret 2. Start with the thickest string.':'Play the highlighted chord. Switch when the light moves.');
  hint.setAttribute('role','status');
  const go=button(dialog,'Start',start,'fm-primary');
  button(dialog,'Back',welcome,'fm-skip');
  show();
  function retry(message){
   stop();
   hint.textContent=text(message);
   go.hidden=false;go.textContent=text('Try again');
  }
  function start(){
   go.hidden=true;
   // Do not start the timer while the OS is asking for microphone access.
   const controller=session=new AbortController();
   let started=false,target=0,hits=0,count=0;
   const notes=GuitarChords.shapes('Em')[0].frets.map((f,i)=>({midi:[40,45,50,55,59,64][i]+f}));
   const round=clean&&cleanRounds(notes,score=>{
    if(!score)return retry('Play Em one string at a time');
    finish('clean');
   },({results})=>{
    hint.textContent=(results.length===6?text('Strum the full chord now'):
     text('Pluck string '+(6-results.length)))+'   '+results.map(r=>r.match?'✓':'×').join(' ');
   },controller.signal);
   function listen(sample){
    if(controller.signal.aborted)return;
    if(!started){
     started=true;
     if(!replay)GuitarProgress.activity(true);
     if(clean)limit=setTimeout(()=>retry('Try again'),60000);
     else{
      const end=performance.now()+30000;
      function update(){
       const left=Math.max(0,Math.ceil((end-performance.now())/1000));
       hint.textContent='0:'+String(left).padStart(2,'0')+'   ·   ✓ '+count;
       if(!left)count?finish('changes'):retry('Play the highlighted chord. Switch when the light moves.');
      }
      tick=setInterval(update,200);update();
     }
    }
    if(clean)return round.receive(sample);
    if(sample.startsWith('pcm:'))return;
    hits=sample===shapes[target]?hits+1:0;
    if(hits===2){
     if(target||count)count++;
     target=1-target;hits=0;
     diagrams.forEach((d,i)=>d.classList.toggle('target',i===target));
    }
   }
   diagrams[0].className='target';
   if(!clean)diagrams[1].className='';
   window.introStream(clean?notes.map(n=>String(n.midi)):shapes,controller.signal,listen,clean)
    .catch(()=>{if(session===controller)retry('Check microphone access in Settings.');});
  }
 }
 function completedStep(path){
  if(state===path){save('done');card?.remove();}
 }
 function next(path){
  card=document.createElement('aside');card.id='fm-next';
  $('mainTiles').before(card);
  const action=button(card,null,()=>{
   if(path==='song')window.introSongs('import');
   else practiceGo(path==='clean'?'/mic-practice.html?mode=chord':'/changes.html');
  });
  node(action,'small','Your next step');
  node(action,'strong',paths[path]);
  button(card,'×',()=>completedStep(path)).setAttribute('aria-label',text('Close'));
 }
 function finish(path){
  if(!dialog||(!replay&&card)||!Object.hasOwn(paths,path))return;
  if(path==='song'?!demoActive:!session)return;
  demoActive=false;
  stop();
  if(!replay){
   save(path);
   GuitarProgress.log({kind:'intro'});
   next(path);
  }
  screen('First practice complete!');
  node(dialog,'div','★','fm-star');
  node(dialog,'strong',replay?'Preview · +0 XP':'+20 XP','fm-xp');
  const rank=GuitarProgress.rank();
  node(dialog,'p',rank.title);
  const bar=node(dialog,'progress');
  bar.max=rank.next?rank.next-rank.base:1;
  bar.value=rank.next?rank.xp-rank.base:1;
  bar.setAttribute('aria-label',rank.xp+' XP');
  button(dialog,'Continue practicing',close,'fm-primary');
  show();
 }
 function played(t,playing){
  if(!demoActive)return false;
  if(last!==null&&playing&&!document.hidden&&t>last&&t-last<1.5)elapsed+=t-last;
  last=playing&&!document.hidden?t:null;
  return elapsed>=30;
 }
 function init(){
  if(dialog||card)return;
  try{state=localStorage.getItem(key);}catch{return;}
  if(state==='done')return;
  if(Object.hasOwn(paths,state))return next(state);
  if($('homeMenu').hidden||document.querySelector('dialog[open]'))return;
  save('welcome');
  openWelcome();
 }
 function openWelcome(){
  demoActive=false;
  if(dialog)return welcome();
  dialog=node(document.body,'dialog');dialog.id='firstMinute';
  dialog.setAttribute('aria-labelledby','fm-title');
  dialog.onclose=()=>{if(!dialog.open)dismiss();};
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&session)welcome();});
  window.addEventListener('pagehide',stop);
  welcome();
 }
 // Only the simulator and PhonePreview inject the Free/Pro switch.
 function enableReplay(){
  if(!$('previewSwitch')||$('replayWelcome'))return;
  const entry=document.createElement('button');
  entry.id='replayWelcome';
  entry.type='button';
  entry.textContent='Replay Welcome Screen';
  entry.onclick=()=>{
   if(!$('previewSwitch'))return;
   $('globalSettings').close();
   menu('main');
   replay=true;
   openWelcome();
  };
  $('openCloud').before(entry);
 }
 window.firstMinute={init,enableReplay,played,finish,completedStep,interrupt:dismiss,noDemo:()=>$('songImport').focus()};
})();
