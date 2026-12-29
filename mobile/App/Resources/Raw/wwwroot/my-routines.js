(()=>{
 'use strict';
 const access=parent.practiceAccess;
 const ui=key=>parent.GuitarI18n?.text(key)||key;
 // Song names stay verbatim in bdi. Translate only the library status.
 const missingTitle=title=>(title||ui('Unavailable song'))+' · '+ui('Not in library');
 const store=GuitarRoutineSession,key='guitar.saved-routines.v1',main=document.querySelector('main');
 const el=(tag,text='',cls='')=>{const e=document.createElement(tag);e.textContent=text;e.className=cls;return e};
 function button(text,action,cls='',label){
  const b=el('button',text,cls);b.type='button';b.onclick=action;
  if(label)b.setAttribute('aria-label',label);return b;
 }
 const params=new URLSearchParams(window.practiceSearch);
 const go=path=>parent.practiceGo(path);
 const catalog={...GuitarRoutinePlan.activities,
  clean:{title:'Chord Clean Check',url:'/mic-practice.html?mode=chord',note:'Check each string in the chord.'},
  guess:{title:'Guess the Chord',url:'/guess-chord.html',note:'Listen and identify each chord.'},
  body:{title:'Without weights',url:'/warmup-fitness.html?group=body',note:'Choose a bodyweight exercise.'},
  weights:{title:'With weights',url:'/warmup-fitness.html?group=weights',note:'Choose a strength exercise.'}};
 const recent=()=>JSON.parse(localStorage.getItem('guitar-bar-strumming-patterns-v1')||'{}');
 const check=ok=>{if(!ok)throw Error('Invalid routine')};
 const validId=id=>typeof id==='string'&&id.length<=256&&id.trim()&&!/[\/\\\x00-\x1f]/.test(id)&&!Object.hasOwn(Object.prototype,id);
 function project(s,exporting){
  const {kind,seconds}=s;
  check(typeof kind==='string'&&Object.hasOwn(catalog,kind)&&Number.isInteger(seconds)&&seconds>0&&seconds<=3659);
  const step={kind,seconds};
  if(kind==='clean'&&s.chords){
   check(Array.isArray(s.chords)&&s.chords.length>0&&s.chords.length<=500&&s.chords.every(name=>
    typeof name==='string'&&name.length<=48&&parent.GuitarChords.parse(name)));
   check(Number.isInteger(s.capo)&&s.capo>=0&&s.capo<=12);
   step.chords=[...new Set(s.chords)];step.capo=s.capo;
  }
  if(kind==='bar'||kind==='changes'){
   step.pair=s.pair??['C','G'];
   check(Array.isArray(step.pair)&&step.pair.length===2&&step.pair.every(c=>routineChords.includes(c)));
  }
  if(kind==='strum'||kind==='bar'){
   const bar=kind==='bar';
   step.meter=s.meter??'4/4';step.bpm=s.bpm??60;
   check(typeof step.meter==='string'&&(bar||step.meter==='4/4')&&Number.isInteger(step.bpm)&&step.bpm>=(bar?20:40)&&step.bpm<=(bar?180:120));
   step.pattern=StrumPatterns.validate(s.pattern??(exporting?recent().selected?.[step.meter]:undefined),step.meter);
  }
  if(kind==='scales'){
   step.scaleKey=String(s.scaleKey??9);step.scaleType=s.scaleType??'minorPentatonic';
   check(/^([0-9]|1[01])$/.test(step.scaleKey)&&typeof step.scaleType==='string'&&Object.hasOwn(GuitarScales.patterns,step.scaleType));
  }
  if(kind==='match'||kind==='song'){
   const ids=s.songs??[];
   check(Array.isArray(ids)&&ids.length<=500&&ids.every(validId));
   step.songs=[...new Set(ids)];
   if(s.directSong===true&&step.songs.length===1)step.directSong=true;
   step.songTitles=Object.fromEntries(step.songs.map(id=>{
    const title=s.songTitles?.[id]||'Unavailable song';
    check(typeof title==='string'&&title.length<=512);return [id,title];
   }));
   parent.resolveSuggestions(step);
  }
  if(exporting)return step;
  Object.assign(step,catalog[kind]);
  if(kind==='scales'){
   step.url+='?'+new URLSearchParams({scaleKey:step.scaleKey,scaleType:step.scaleType});
   step.title='Scales · '+GuitarScales.names[step.scaleKey]+' '+GuitarScales.patterns[step.scaleType].name;
  }
  return step;
 }

 window.routinePayload=plan=>{
  check(validId(plan.id)&&plan.steps.length<=200);
  const json=JSON.stringify({format:'GuitarLabRoutine',version:1,id:plan.id,name:plan.name,steps:plan.steps.map(s=>project(s,true))});
  check(new TextEncoder().encode(json).length<=524288);
  return json;
 };
 if(!params.has('mine')){
  const back=main.querySelector('header a');
  if(params.has('auto')){
   back.href='/routines.html?mine=1';
   main.querySelector('header h1').textContent='Time and goal';
  }else if(store.read()?.fromSong){
   back.href='/song-library.html';
   back.setAttribute('aria-label','Songs');
   main.querySelector('header h1').textContent='Song practice';
  }else if(store.read()?.plan.id){
   back.href='/routines.html?mine=1';
   back.setAttribute('aria-label','My Routines');
   main.querySelector('header h1').textContent='My Routines';
  }
  return;
 }
 let plans=[],draft,selectedStep;
 try{plans=JSON.parse(localStorage.getItem(key)||'[]');if(!Array.isArray(plans))throw Error();}
 catch{main.textContent='Could not read your saved routines.';return;}
 main.id='myRoutines';
 const header=el('header'),content=el('div','','mr-body'),footer=el('div','','mr-foot'),error=el('div','','mr-error');
 error.setAttribute('role','alert');main.replaceChildren(header,content,error,footer);
 function screen(title,back){
  selectedStep=null;error.textContent='';content.replaceChildren();footer.replaceChildren();
  header.replaceChildren(button('',back,'icon gl-back','Back'),el('h1',title));content.scrollTop=0;
 }
 function write(next){
  try{
   for(const p of next)for(const step of p.steps)parent.resolveSuggestions(step);
   localStorage.setItem(key,JSON.stringify(next));plans=next;
  }catch{
   error.textContent='Could not save. Check device storage.';return false;
  }
  return true;
 }
 function confirmAction(title,action,label,style='danger',cancelLabel='Cancel'){
  const d=el('dialog'),row=el('div','','mr-actions');
  row.append(button(cancelLabel,()=>d.close()),button(label,()=>{d.close();action()},style));
  d.append(el('h2',title),row);main.append(d);d.onclose=()=>{d.remove();checkInbox()};d.showModal();
 }
 const total=steps=>steps.reduce((n,s)=>n+s.seconds,0);
 const describe=steps=>steps.length+' '+(steps.length===1?'exercise':'exercises')+' · '+store.format(total(steps));
 function start(plan){
  if(!access.canRun(plan.id))return list();
  plan.steps.forEach(parent.resolveSuggestions);
  const session={version:1,plan,index:0,left:plan.steps[0].seconds,deadline:null,active:false,complete:false};
  if(!store.save(session)){error.textContent='Unable to open this routine.';return;}
  go('/routines.html');
 }
 const play='M6 4L19 12L6 20Z';
 const symbols={
  Resume:play,Open:play,
  'Routines tour':'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0 M12 11v6 M12 7v1',
  Restart:'M3 4v6h6 M3.4 10a9 9 0 1 1 2 8',
  Edit:'M15 5l4 4 M4 16L17 3a1.4 1.4 0 0 1 2 0l2 2a1.4 1.4 0 0 1 0 2L8 20l-5 1Z',
  'New routine':'M12 4v16 M4 12h16',
  'Import routine link':'M12 2v13 M7 10l5 5 5-5 M4 15v6h16v-6',
  Share:'M12 15V2 M7 7l5-5 5 5 M7 10H4v11h16V10h-3',
  Delete:'M3 6h18 M9 6V3h6v3 M5 6l1 15h12l1-15 M10 10v7 M14 10v7'
 };
 function tool(label,action,cls){
  const b=button('',action,cls,label);
  if(label==='Open' && ui('Open routine')!=='Open routine')b.setAttribute('aria-label',ui('Open routine'));
  b.title=label;
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
  const path=document.createElementNS(svg.namespaceURI,'path');
  path.setAttribute('d',symbols[label]);
  if(symbols[label]===play)path.setAttribute('fill','currentColor');
  svg.append(path);b.append(svg);return b;
 }
 window.addEventListener('practice-restored',()=>{
  plans=JSON.parse(localStorage.getItem(key)||'[]');
  if(header.querySelector('.mr-header-tools')&&!main.querySelector('dialog[open]'))list();
 });
 window.addEventListener('plan-changed',()=>{
  if(header.querySelector('.mr-header-tools')&&!main.querySelector('dialog[open]'))list();
 });
 const freeNotice='Free includes one saved routine. Delete it anytime to make room for another.';
 function remove(plan){
  confirmAction('Delete “'+plan.name+'”?',()=>{
   const slots=access.slots('routines',plans);
   if(!write(plans.filter(p=>p.id!==plan.id)))return;
   slots.forget(plan.id);
   if(store.read()?.plan.id===plan.id)localStorage.removeItem(store.key);
   list();
  },'Delete');
 }
 const routinePicker=access.selector('routines',()=>plans,list);
 function list(){
  screen('My Routines',()=>go('/practice.html'));
  const current=store.read();
  if(!plans.length){
   const intro=el('div','','mr-card');
   intro.append(el('h2','Create your first routine'),el('p','Tap + to build manually, choose a time and goal, use a song or train based on your scores.'));
   content.append(intro);
  }
  const slots=access.slots('routines',plans);
  if(plans.some(p=>slots.status(p.id)==='choose'))content.append(el('small','Choose one routine to use on Free. The others stay saved.'));
  for(const plan of plans){
   const card=el('div','','mr-card'),row=el('div','','mr-actions');
   const resume=current?.plan.id===plan.id&&!current.complete&&current.plan.updated===plan.updated;
   const summary=el('p','','mr-summary');
   for(const step of plan.steps){
    const item=el('span');
    const pair=/^(1 min|Bar changes) · (.+ ↔ .+)$/.exec(step.title);
    if(pair){
     const chords=el('bdi',pair[2]);
     chords.dir='ltr';
     item.append(el('span',pair[1]),' · ',chords);
    }else item.textContent=step.title||'';
    summary.append(item);
   }
   card.append(Object.assign(el('h2',plan.name),{translate:false}),el('small',describe(plan.steps)),summary);
   const mode=slots.status(plan.id);
   if(mode!=='open'){
    row.append(mode==='choose'?button('Choose routine',()=>routinePicker.present(plan.id),'primary'):
     button('🔒 Unlock with Pro',()=>access.restrict('lockedRoutine',list)),
     tool('Delete',()=>remove(plan),'danger'));
    card.append(row);content.append(card);continue;
   }
   row.classList.add('mr-tools');
   if(resume)row.append(tool('Resume',()=>go('/routines.html'),'primary'));
   row.append(tool(resume?'Restart':'Open',()=>start(plan),resume?'':'primary'),tool('Edit',()=>edit(plan)),tool('Share',()=>share(plan)),tool('Delete',()=>remove(plan),'danger'));
   parent.PracticeScore.card(card,plan);
   card.append(row);content.append(card);
  }

  if(current&&!current.plan.id)content.append(button('Copy current plan',()=>edit({name:'',steps:current.plan.steps})));
  const tools=el('div','','mr-tools mr-header-tools');
  if(parent.androidBack)tools.append(tool('Import routine link',()=>parent.receiveRoutine('')));
  tools.append(tool('Routines tour',()=>parent.routinesTour(document,true),'mr-info'),tool('New routine',creationMenu,'primary'));
  header.append(tools);
  if(params.has('personal')){
   params.delete('personal');
   const generated=parent.GuitarProgress.takePlan();
   if(generated)return edit({name:generated.name,starter:generated.starter,steps:generated.steps.map(step=>project(step,false))});
  }
  if(params.has('newSong')){
   params.delete('newSong');
   const generated=parent.SongPractice.takeDraft();
   if(generated)return edit(generated);
  }
  routinePicker.sync();
 }
 function creationMenu(){
  screen('Create a routine',list);
  const choices=[
   ['manual','Build manually','Choose exercises and set their duration.','M4 16L16 4l4 4L8 20H4z M13 7l4 4',()=>edit({name:'',steps:[]})],
   ['time','Time and goal','Choose your time and focus.','M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18 M12 7v5l4 2',()=>go('/routines.html?auto=1')],
   ['song','From a song','Practice the chords and changes in a library song.','M9 17V5l11-2v12 M9 17a3 3 0 1 1-6 0 3 3 0 1 1 6 0 M20 15a3 3 0 1 1-6 0 3 3 0 1 1 6 0 M9 9l11-2',songPicker],
   ['skills','Based on my scores','Focus on the skills that need the most work.','M4 20v-6m6 6V9m6 11V5 M3 9l6-5 4 1 7-3',()=>parent.GuitarProgress.openPlan()]
  ];
  for(const [id,title,detail,path,action] of choices){
   const b=button('',action,'mr-choice');
   b.dataset.create=id;
   const icon=el('span','','mr-choice-icon');
   icon.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+path+'"/></svg>';
   const text=el('span');
   text.append(el('strong',title),el('span',detail));
   b.append(icon,text);
   if(id==='skills')b.append(el('b','Pro'));
   content.append(b);
  }
 }
 function songPicker(){
  screen('Choose a song',creationMenu);
  const search=el('input'),rows=el('div','','mr-pick-list'),empty=new Set();
  search.type='search';search.placeholder='Search songs';search.setAttribute('aria-label','Search songs');
  content.append(search,rows);
  let pending=null;
  const visible=()=>rows.isConnected&&window.frameElement?.isConnected;
  function draw(){
   rows.replaceChildren();
   const q=search.value.trim().toLocaleLowerCase();
   const songs=parent.practiceSongs().filter(s=>s.title.toLocaleLowerCase().includes(q));
   if(!songs.length)rows.append(el('p',q?'No matching songs.':'No songs available. Add songs in Songs first.'));
   for(const {id,title,locked,saved} of songs){
    const b=button('',()=>{
     if(pending!==null)return;
     pending=id;error.textContent='';draw();
     parent.choosePracticeSong(id,{visible,finish(message='',noChords=false){
      if(!visible())return;
      pending=null;
      if(noChords)empty.add(id);
      else error.textContent=message;
      draw();
     }});
    },'mr-pick');
    b.disabled=pending!==null||locked||empty.has(id);
    const label=locked?'Unavailable song':empty.has(id)?'No playable chords on this sheet.':
     pending===id?'Reading song chords…':saved?'Open Practice':'Generate Practice';
    b.append(el('bdi',title),el('span',label));
    rows.append(b);
   }
  }
  window.libraryUpdated=()=>{if(visible()){empty.clear();draw();}};
  search.oninput=draw;draw();parent.refreshRoutineSongs();
 }
 function edit(plan){
  if(!parent.allowRoutine(plans,plan.id,()=>edit(plan)))return;
  draft=JSON.parse(JSON.stringify(plan));draft.steps.forEach(parent.resolveSuggestions);editor();
 }
 function editor(){
  screen(draft.id?'Edit routine':'New routine',()=>confirmAction('Discard changes?',list,'Discard','danger','Keep editing'));
  const name=el('input'),label=el('label','Routine name'),blocks=el('div','','mr-blocks'),summary=el('strong');
  name.value=draft.name;name.placeholder='e.g. Morning practice';name.maxLength=70;name.oninput=()=>draft.name=name.value;
  label.append(name);content.append(label,summary,blocks);
  if(draft.starter)summary.after(el('small','No scores yet. This starter plan will help you get your first scores.'));
  if(!draft.id&&!parent.hasPro())summary.after(el('small',freeNotice));
  const steps=draft.steps;
  function update(){summary.textContent=describe(steps)}
  function draw(focus){
   update();blocks.replaceChildren();
   steps.forEach((step,i)=>{
    const card=el('div','','mr-card'),row=el('div','','mr-actions');
    const move=delta=>{steps.splice(i,1);steps.splice(i+delta,0,step);draw(i+delta)};
    const up=button('↑',()=>move(-1),'','Move '+step.title+' up'),down=button('↓',()=>move(1),'','Move '+step.title+' down');
    up.disabled=i===0;down.disabled=i===steps.length-1;
    row.append(el('strong',(i+1)+'. '+(step.kind==='scales'?'Scales':step.title)),up,down,button('×',()=>{steps.splice(i,1);draw()},'danger','Remove '+step.title));
    const duration=el('div','','mr-actions');duration.append(el('span','Duration'));
    for(const minutes of [true,false]){
     const s=el('select');s.setAttribute('aria-label',minutes?'Minutes':'Seconds');
     for(let n=0;n<(minutes?61:60);n++)s.add(new Option(n+(minutes?' min':' sec'),n));
     s.value=minutes?Math.floor(step.seconds/60):step.seconds%60;
     s.onchange=()=>{step.seconds=minutes?Number(s.value)*60+step.seconds%60:Math.floor(step.seconds/60)*60+Number(s.value);update()};
     duration.append(s);
    }
    card.append(row,duration);settings(step,card);
    if(step.kind==='scales'){
     const controls=el('div','','mr-scale');
     const key=el('select'),type=el('select');
     GuitarScales.names.forEach((name,index)=>key.add(new Option(name,index)));
     for(const [id,pattern] of Object.entries(GuitarScales.patterns))type.add(new Option(pattern.name,id));
     key.value=step.scaleKey??'9';
     type.value=step.scaleType??'minorPentatonic';
     const keyLabel=el('label','Key'),typeLabel=el('label','Scale');
     keyLabel.append(key);typeLabel.append(type);controls.append(keyLabel,typeLabel);card.append(controls);
     function setScale(){
      step.scaleKey=key.value;step.scaleType=type.value;
      const url=new URL(step.url,'https://practice.local');
      url.searchParams.set('scaleKey',key.value);url.searchParams.set('scaleType',type.value);
      step.url=url.pathname+url.search;
      step.title='Scales · '+GuitarScales.names[key.value]+' '+GuitarScales.patterns[type.value].name;
     }
     access.guardSelect(key,'keys',access.freeKey);
     key.onchange=type.onchange=setScale;
     setScale();
    }
    if(step.kind==='changes')card.append(el('small','One minute per round. Repeat rounds to fill the block.'));
    if(step.kind==='match'||step.kind==='song')card.append(button(step.songs?.length?'Suggested songs · '+step.songs.length+'  ›':'Choose suggested songs  ›',()=>songs(step,i),'mr-songs'));
    blocks.append(card);
   });
   if(focus!=null)blocks.children[focus]?.scrollIntoView({block:'nearest'});
  }
  const add=el('select');add.setAttribute('aria-label','Add Exercise');add.add(new Option('＋ Add Exercise',''));
  for(const [kind,item] of Object.entries(catalog))add.add(new Option(item.title,kind));
  add.onchange=()=>{
   const kind=add.value;if(!kind)return;
   steps.push({...catalog[kind],kind,seconds:kind==='changes'?60:kind==='rest'?30:120});
   add.value='';draw(steps.length-1);
  };
  label.after(add);footer.append(button('Save',function saveDraft(){
   if(!draft.name.trim()){error.textContent='Enter a routine name.';name.focus();return;}
   if(!steps.length||steps.some(s=>!s.seconds)){error.textContent='Add an exercise and set a positive duration for each step.';return;}
   if(!parent.allowRoutine(plans,draft.id,saveDraft))return;
   const reason=access.restrictedStep(steps,StrumPatterns);
   if(reason&&access.restrict(reason,saveDraft))return;
   const plan={id:draft.id||crypto.randomUUID?.()||String(Date.now()),name:draft.name.trim(),updated:Date.now(),steps,
    minutes:Number((total(steps)/60).toFixed(2)),why:describe(steps)};
   if(write([plan,...plans.filter(p=>p.id!==plan.id)])){
    if(store.read()?.plan.id===plan.id)localStorage.removeItem(store.key);
    list();
   }
  },'primary'));
  draw();
 }
 function songs(step,index){
  const selected=new Set(step.songs||[]),titles=new Map(Object.entries(step.songTitles||{}));
  const back=()=>{editor();content.querySelectorAll('.mr-card')[index]?.scrollIntoView({block:'nearest'})};
  screen('Suggested songs',back);selectedStep=step;
  const search=el('input'),rows=el('div','','mr-songs-list');
  search.type='search';search.placeholder='Search songs';search.setAttribute('aria-label','Search songs');
  content.append(search,rows);
  const done=button('',()=>{step.songs=[...selected];step.songTitles=Object.fromEntries(step.songs.map(id=>[id,titles.get(id)]));back()},'primary');
  const count=()=>done.textContent='Done · '+selected.size+' selected';
  footer.append(button('Clear',()=>{selected.clear();render()}),done);
  function render(){
   count();rows.replaceChildren();
   const refs={songs:[...selected],songTitles:Object.fromEntries(titles)};
   parent.resolveSuggestions(refs);selected.clear();
   for(const id of refs.songs)selected.add(id);
   const library=parent.routineSongs(),ids=new Set(library.map(s=>s.id));
   for(const s of library)titles.set(s.id,s.title);
   for(const id of selected)if(!ids.has(id))library.push({id,title:titles.get(id)||ui('Unavailable song'),missing:true});
   const items=library.filter(s=>s.title.toLowerCase().includes(search.value.trim().toLowerCase())).sort((a,b)=>a.title.localeCompare(b.title));
   if(!items.length)rows.append(el('p',search.value?'No matching songs.':'No songs available. Add songs in Songs first.'));
   for(const song of items){
    const line=el('label'),box=el('input');box.type='checkbox';box.checked=selected.has(song.id);
    if(song.missing){
     box.disabled=true;
     line.append(box,el('bdi',missingTitle(song.title)),button('Remove',e=>{e.preventDefault();selected.delete(song.id);render()},'danger'));
     rows.append(line);continue;
    }
    box.onchange=()=>{if(box.checked)selected.add(song.id);else selected.delete(song.id);count()};
    line.append(box,el('bdi',song.title));rows.append(line);
   }
  }
  search.oninput=render;render();parent.refreshRoutineSongs();
  window.libraryUpdated=()=>{if(selectedStep===step)render()};
 }
 const patternKey='guitar.routine.patterns.v1';
 const readPatterns=()=>JSON.parse(localStorage.getItem(patternKey)||'[]');

 function rhythmChoices(meter){
  const result=new Set(StrumPatterns.presets(meter).map(p=>p.slots.join('')));
  for(const p of [...(recent().recent||[]),...readPatterns()])if(p.meter===meter)result.add(p.slots.join(''));
  return result;
 }
 function settings(step,card){
  function pick(title,values,value,change){
   const label=el('label',title,'mr-setting'),select=el('select');
   for(const v of values)select.add(new Option(v,v));
   select.value=value;select.onchange=()=>change(select.value);
   label.append(select);card.append(label);return select;
  }
  if(['changes','bar'].includes(step.kind)){
   step.pair??=['C','G'];
   const pair=el('div','','mr-actions');
   for(let i=0;i<2;i++){
    const select=pick(i?'Second chord':'First chord',routineChords,step.pair[i],v=>step.pair[i]=v);
    pair.append(select.parentElement);
   }
   card.append(pair);
  }
  if(!['bar','strum'].includes(step.kind))return;
  const bar=step.kind==='bar';
  step.bpm??=60;step.meter??='4/4';
  const tempo=pick('Tempo (BPM)',Array.from({length:bar?161:81},(_,i)=>i+(bar?20:40)),step.bpm,v=>step.bpm=Number(v));
  if(bar){
   const meter=pick('Meter',['4/4','3/4','2/4','6/8','9/8','12/8'],step.meter,v=>{step.meter=v;step.pattern=null;fill()});
   const row=el('div','','mr-actions');row.append(tempo.parentElement,meter.parentElement);card.append(row);
  }
  const pattern=pick('Strumming pattern',[],'',v=>step.pattern=v.split(''));
  const resetSelect=access.guardSelect(pattern,'pattern',v=>access.preset(StrumPatterns,step.meter,v));
  function fill(){
   step.pattern=StrumPatterns.validate(step.pattern||(parent.hasPro()?recent().selected?.[step.meter]:undefined),step.meter);
   const values=rhythmChoices(step.meter);values.add(step.pattern.join(''));
   pattern.replaceChildren();
   for(const v of values)pattern.add(new Option(StrumPatterns.label(v.split(''),step.meter),v));
   pattern.value=step.pattern.join('');resetSelect();
  }
  fill();
 }
 window.shareStatus=message=>{error.style.color='#a6daca';error.textContent=message};
 window.shareDone=()=>{
  if(error.textContent===(parent.GuitarI18n?.text('Creating link…')||'Creating link…'))error.textContent='';
  error.style.color='';
  for(const b of main.querySelectorAll('.mr-tools [aria-label="Share"]'))b.disabled=false;
 };
 window.shareFailed=()=>error.textContent='Could not share this routine. Check its size and settings.';
 function share(plan){
  if(access.restrict('sharing',()=>share(plan)))return;
  try{
   const json=window.routinePayload(plan);
   for(const b of main.querySelectorAll('.mr-tools [aria-label="Share"]'))b.disabled=true;
   shareStatus('Creating link…');
   parent.routineNative('routineLink',json);
  }catch{shareFailed()}
 }
 window.checkInbox=()=>{
  if(!parent.routineInbox.length||main.querySelector('dialog'))return;
  const raw=parent.routineInbox.shift(),d=el('dialog','','mr-preview'),body=el('div','','mr-body'),actions=el('div','','mr-actions');
  const cancel=button('Cancel',()=>d.close()),status=el('small','','mr-error');
  d.append(el('h2','Import routine'),body,status,actions);main.append(d);
  d.onclose=()=>{d.remove();checkInbox()};
  actions.append(cancel);
  try{
   const data=JSON.parse(raw);
   check(data.format==='GuitarLabRoutine'&&data.version===1&&validId(data.id)&&typeof data.name==='string'&&data.name.trim()&&data.name.length<=70);
   check(Array.isArray(data.steps)&&data.steps.length>0&&data.steps.length<=200);
   const steps=data.steps.map(s=>project(s,false)),patterns=new Map();
   for(const s of steps)if(s.pattern&&!rhythmChoices(s.meter).has(s.pattern.join('')))
    patterns.set(s.meter+s.pattern.join(''),{meter:s.meter,slots:s.pattern});
   const existing=plans.find(p=>p.id===data.id);
   function render(){
    body.replaceChildren(Object.assign(el('h2',data.name),{translate:false}),el('small',describe(steps)));
    if(existing)body.append(el('p','Update “'+existing.name+'” or keep both copies.'));
    if(patterns.size)body.append(el('p','＋ '+patterns.size+' new strumming pattern'+(patterns.size===1?'':'s'),'mr-new'));
    const ids=new Set(parent.routineSongs().map(s=>s.id));
    for(const step of steps){
     const card=el('div','','mr-card');
     card.append(el('strong',step.title+' · '+store.format(step.seconds)));
     if(step.pair)card.append(el('span',step.pair.join(' → ')));
     if(step.pattern)card.append(el('small',step.bpm+' BPM · '+step.meter),el('strong',StrumPatterns.label(step.pattern,step.meter),'mr-gold'));
     parent.resolveSuggestions(step);
     for(const id of step.songs||[])card.append(el('bdi',ids.has(id)?step.songTitles[id]:missingTitle(step.songTitles[id]),ids.has(id)?'':'mr-missing'));
     body.append(card);
    }
    body.append(el('small','Songs are references only. Missing songs stay disabled until available in your library.'));
   }
   const previous=window.libraryUpdated;
   window.libraryUpdated=render;
   d.addEventListener('close',()=>window.libraryUpdated=previous);
   render();parent.refreshRoutineSongs();
   function save(copy){
    if(access.restrict('sharing',()=>save(copy)))return;
    const id=copy?(crypto.randomUUID?.()||String(Date.now())):data.id;
    const name=copy?data.name.slice(0,63)+' (copy)':data.name.trim();
    const plan={id,name,steps,updated:Date.now(),minutes:Number((total(steps)/60).toFixed(2)),why:describe(steps)};
    const old=localStorage.getItem(patternKey);
    try{
     const current=JSON.parse(localStorage.getItem(key)||'[]');
     if(!parent.allowRoutine(current,id,()=>save(copy),'import'))return;
     const reason=access.restrictedStep(steps,StrumPatterns);
     if(reason&&access.restrict(reason,()=>save(copy)))return;
     const added=[...patterns.values()].filter(p=>!rhythmChoices(p.meter).has(p.slots.join('')));
     if(added.length)localStorage.setItem(patternKey,JSON.stringify([...readPatterns(),...added]));
     if(!write([plan,...current.filter(p=>p.id!==id)]))throw Error();
    }catch{
     status.textContent='Import failed. Check device storage.';
     if(old===null)localStorage.removeItem(patternKey);else localStorage.setItem(patternKey,old);
     return;
    }
    if(store.read()?.plan.id===id)localStorage.removeItem(store.key);
    d.close();list();
   }
   if(existing)actions.append(button('Save as copy',()=>save(true)));
   actions.append(button(existing?'Update existing':'Import',()=>save(false),'primary'));
  }catch{
   cancel.textContent='Close';
   if(raw)body.textContent='Cannot read this routine. Choose a valid .glroutine file or update Guitar Lab.';
   else{
    body.append(el('p',parent.androidBack?'Paste the full routine link to preview it.':'Could not open the routine. Paste the complete link from the original message or ask for the .glroutine file.'));
    const field=el('input');field.type='url';field.placeholder='https://bna.co.il/r/…';field.setAttribute('aria-label','Routine link');
    body.append(field);
    actions.append(button('Preview',()=>{
     const link=field.value.trim();
     try{
      const url=new URL(link);
      if(url.origin!=='https://bna.co.il'||!url.pathname.startsWith('/r/')||url.username||url.password||
         (url.pathname==='/r/v1'&&!url.hash)||(url.pathname==='/r/v2'&&!url.searchParams.get('routine')))throw Error();
     }catch{status.textContent='Paste the full bna.co.il routine link.';return}
     d.close();parent.routineNative('routinePaste',link);
    },'primary'));
   }
  }
  d.showModal();
 };
 list();checkInbox();
 requestAnimationFrame(()=>{if(header.querySelector('.mr-header-tools')&&!parent.document.querySelector('dialog[open]'))parent.routinesTour(document)});
})();
