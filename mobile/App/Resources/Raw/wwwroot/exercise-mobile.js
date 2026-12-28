// Mobile presentation only. The shared controllers still own capture, clocks and scores.
(() => {
 'use strict';
 const get=id=>document.getElementById(id), chord=!!get('chordChanges');
 const audio=parent.practiceAudio,access=parent.practiceAccess;
 const device=get('device')?.closest('label');
 if(device)device.hidden=true;
 if(get('changesSensitivity'))get('changesSensitivity').value=String(audio.threshold);
 if(get('barMetronome'))get('barMetronome').value=audio.clicks?'on':'off';
 if(get('beatMode'))get('beatMode').value=audio.clicks?'audio':'visual';
 if(!chord&&!document.body.classList.contains('strumming-page'))return;
 const bar=!!get('barTempo'), kind=bar?'bar':chord?'minute':'strum';
 const session=window.GuitarRoutineSession?.read();
 const block=window.GuitarRoutineSession?.inExercise(session)?session.plan.steps[session.index]:null;
 if(chord&&block?.pair){
  ['changesFirst','changesSecond'].forEach((id,i)=>{
   const [,root,suffix]=block.pair[i].match(/^([A-G][#b]?)(.*)$/);
   get(id).value=root;get(id+'Type').value=suffix;
   get(id).dispatchEvent(new Event('change'));
  });
 }
 if(bar&&block?.meter){
  get('barTempo').value=block.bpm;get('barMeter').value=block.meter;
  get('barMeter').dispatchEvent(new Event('change'));
 }
 const title={bar:'Change after a Bar',minute:'One Minute Changes',strum:'Strumming Timing'}[kind];
 const main=document.querySelector('main'), original=[...main.children];
 const stash=document.createElement('div');stash.hidden=true;stash.id='mobileSource';
 original.filter(e=>e.tagName!=='DIALOG').forEach(e=>stash.append(e));main.append(stash);
 document.body.classList.add('mobile-exercise');
 const node=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text)e.textContent=text;return e;};
 const button=(label,action,cls='')=>{const e=node('button',cls,label);e.type='button';e.onclick=action;return e;};
 const shell=node('section','mx-shell'),head=node('header','mx-header'),heading=node('h1','',title);
 const back=button('',goBack,'mx-icon gl-back');back.setAttribute('aria-label','Back');
 const help=button('ⓘ',()=>show('help'),'mx-icon');help.setAttribute('aria-label','Exercise guidance');
 head.append(back,heading,help);shell.append(head);
 const pages=new Map();
 function page(name){const e=node('div','mx-page');e.dataset.page=name;e.hidden=true;pages.set(name,e);shell.append(e);return e;}
 const setup=page('setup'),setupGrid=node('div','mx-setup-grid'),settings=node('div','mx-settings');
 setup.append(node('small','mx-overline','Set up'),setupGrid);
 const cards=[];
 if(chord){const pair=node('div','mx-pair');for(let i=0;i<2;i++){
  const card=button('',()=>show('pick'+i),'mx-chord');
  card.append(node('small','',i?'Second chord':'First chord'),node('strong','mx-name'),node('div','mx-diagram'),node('small','','Change chord ›'));
  cards.push(card);pair.append(card);
 }setupGrid.append(pair);}else{
  const rhythm=node('div','mx-rhythm');rhythm.append(node('strong','mx-bpm'),node('span','','BPM · 4/4'),node('div','mx-strokes','↓     ↓     ↓     ↓'));setupGrid.append(rhythm);
 }
 setupGrid.append(settings);
 const summaries={};
 function row(parent,name,label,detail){const b=button('',()=>show(name),'mx-row'),copy=node('span');copy.append(node('strong','',label),node('small','',detail));b.append(copy,node('span','','›'));parent.append(b);summaries[name]=copy.lastChild;return b;}
 if(kind==='minute'){const duration=node('div','mx-duration');duration.append(node('span','','Round duration'),node('strong','','1:00'));settings.append(duration);}

 const addResults=()=>{row(settings,'results','Results','View past rounds').onclick=()=>get('changesHistory').click();};

 const field=node('label','mx-choice',chord?'Recent pairs':'Strumming pattern');
 settings.append(field);
 const preview=node('span','mx-pattern-preview');
 if(bar){
  row(settings,'timing','Rhythm','');
  summaries.timing.after(preview);
 }
 if(chord)addResults();
 const timing=page('timing');
 if(chord)field.append(get('changesRecent'));
 let savePattern=()=>{},emptyPattern=false,needsPro=()=>false;
 if(bar||!chord){
  const picker=bar?node('label','mx-choice','Strumming pattern'):field;
  const select=node('select'),grid=bar?node('div','mx-strokes'):setup.querySelector('.mx-strokes');
  const hint=node('small','mx-tip');
  picker.append(select);
  if(!bar){
   const tempo=get('tempo'),slider=node('input','mx-speed');
   slider.type='range';slider.min=40;slider.max=120;slider.value=tempo.value;
   slider.setAttribute('aria-label','Tempo in BPM');
   slider.oninput=()=>{
    tempo.replaceChildren(new Option(slider.value,slider.value,true,true));
    setup.querySelector('.mx-bpm').textContent=slider.value;
   };
   if(block?.bpm){slider.value=block.bpm;slider.oninput();}
   grid.before(slider);grid.after(hint);
  }
  const {state,save}=window.mobilePatterns;
  let meter,slots,custom=false;
  const allowed=value=>access.preset(StrumPatterns,meter,value);
  const resetSelect=access.guardSelect(select,'pattern',allowed);
  needsPro=()=>!allowed(slots.join(''));
  function options(){
   const seen=new Set();
   select.replaceChildren();
   function add(p,name){
    const value=p.join('');
    if(!seen.has(value))select.add(new Option(name,value));
    seen.add(value);
   }
   for(const p of StrumPatterns.presets(meter))add(p.slots,p.name);
   for(const row of state.recent)if(row.meter===meter)add(row.slots,StrumPatterns.label(row.slots,meter));
   for(const row of JSON.parse(localStorage.getItem('guitar.routine.patterns.v1')||'[]'))
    if(row.meter===meter)add(row.slots,StrumPatterns.label(row.slots,meter));
   if(!bar||block?.meter===meter)add(slots,StrumPatterns.label(slots,meter));
   select.add(new Option('Custom',''));
  }
  function paint(){
   emptyPattern=slots.every(s=>s==='-');
   hint.textContent=emptyPattern?'Choose at least one stroke':'Tap to cycle through ↓ down, ↑ up and — rest';
   select.value=custom?'':slots.join('');
   if(select.selectedIndex<0)select.value='';
   if(select.value===''&&!emptyPattern)hint.textContent='Tap the yellow strokes to edit. Start practice saves your pattern.';
   resetSelect();
   grid.classList.toggle('editing',select.value==='');
   if(bar)preview.textContent=emptyPattern?'Choose at least one stroke':StrumPatterns.label(slots,meter);
   window.strumSlots=slots.slice();
   hint.hidden=!bar&&!custom;
   if(hint.hidden){
    grid.style.removeProperty('grid-template-columns');
    grid.textContent=StrumPatterns.label(slots,meter);
    return;
   }
   const subdivisions=StrumPatterns.grid(meter).subdivisions;
   grid.style.gridTemplateColumns='repeat('+(slots.length>8?slots.length/2:slots.length)+',minmax(0,1fr))';
   grid.replaceChildren(...slots.map((s,i)=>{
    const label=i%subdivisions?'&':String(1+Math.floor(i/subdivisions));
    const b=button('',()=>{
     if(access.restrict('pattern',()=>grid.children[i].click()))return;
     slots[i]={D:'U',U:'-','-':'D'}[s];paint();
     grid.children[i].focus({preventScroll:true});
    });
    b.append(node('small','',label),node('span','',StrumPatterns.arrow(s)));
    b.setAttribute('aria-label','Beat '+(1+i/subdivisions)+' '+({D:'down',U:'up','-':'rest'}[s]));
    return b;
   }));
  }
  function loadPattern(){
   custom=false;
   meter=bar?get('barMeter').value:'4/4';
   const previous=!bar&&StrumPatterns.presets(meter)[Number(localStorage.strumPreset)];
   slots=StrumPatterns.validate(block?.meter===meter?block.pattern:state.selected[meter]||previous?.slots,meter);
   if(!parent.hasPro()&&needsPro())slots=StrumPatterns.defaults(meter);
   options();paint();
  }
  select.onchange=()=>{
   custom=select.value==='';
   if(!custom)slots=select.value.split('');
   paint();
   if(custom)grid.scrollIntoView({block:'nearest'});
  };
  if(bar)get('barMeter').addEventListener('change',loadPattern);
  loadPattern();
  if(bar){
   for(const id of ['barTempo','barCount','barMeter'])moveControl(id,timing);
   timing.append(picker,grid,hint);
  }
  savePattern=()=>{custom=false;save(meter,slots);options();paint();};
 }
 const start=button('Start practice',()=>{
  if(emptyPattern||needsPro()&&access.restrict('pattern',()=>start.click()))return;
  savePattern();get(chord?'changesStart':'start').click();
 },'mx-primary');setup.append(start);
 const guidance=page('help');
 if(kind==='strum'){
  guidance.append(
   node('p','','Set the tempo (BPM) and choose a strumming pattern.'),
   node('p','','Rest your fretting fingers lightly across the strings to mute them. Tap Start practice and strum in time with the beat.'),
   node('p','','Follow the pattern. Strum down on ↓, up on ↑ and skip the strings on —.')
  );
 }else guidance.append(node('p','','Choose your settings before starting. During practice, follow the current chord or beat. Use headphones with the metronome.'),node('p','','Chord dots show fingers 1–4. An open circle means an open string; × means muted.'));
 function moveControl(id,to){const control=get(id);if(!control)return;to.append(control.closest('label')||control.closest('.bar-tempo-control')||control);}
 if(chord){for(let i=0;i<2;i++){
  const p=page('pick'+i),diagram=node('div','mx-picker-diagram'),fields=node('div','mx-fields');
  diagram.append(node('strong','mx-name'),node('div','mx-diagram'));p.append(diagram,fields);
  for(const suffix of ['', 'Type'])moveControl('changes'+(i?'Second':'First')+suffix,fields);
  const nav=node('div','mx-shapes'),prefix='changes'+(i?'Second':'First');
  nav.append(button('‹',()=>get(prefix+'Prev').click()),node('span'),button('›',()=>get(prefix+'Next').click()));
  nav.firstChild.setAttribute('aria-label','Previous shape');nav.lastChild.setAttribute('aria-label','Next shape');fields.append(nav);
 }

 }
 const play=page('play'),meta=node('div','mx-live-meta'),clock=node('strong'),count=node('span');meta.append(clock,count);play.append(meta);
 const focus=node('div','mx-focus'),now=node('div','mx-now'),next=node('div','mx-next');
 if(chord){now.append(node('small','','Play now'),node('strong','mx-name'),node('div','mx-diagram'));focus.append(now,next);play.append(focus);}
 else {get('timingPanel').hidden=false;play.append(get('timingPanel'));}
 const feedback=node('p','mx-feedback');feedback.setAttribute('role','status');play.append(feedback);
 const transport=node('footer','mx-transport'),stop=button('Stop',cancel,bar?'mx-primary':''),pause=bar?null:button('Pause',async()=>{
  pause.disabled=true;try{paused=await window.mobilePracticePause?.(!paused)||false;sync();}finally{pause.disabled=false;}
 },'mx-primary');transport.append(stop);if(pause)transport.append(pause);play.append(transport);
 main.append(shell);
 let screen='setup',active=false,paused=false;
 function show(name){screen=name;for(const [key,p]of pages)p.hidden=key!==name;heading.textContent=name.startsWith('pick')?(name==='pick0'?'First chord':'Second chord'):({timing:'Rhythm',help:'Exercise guidance'}[name]||title);head.lastChild.hidden=name!=='setup';sync();window.scrollTo(0,0);}
 function cancel(){
  if(get('changesCountIn')?.open)get('changesCountInCancel').click();
  else get(chord?(bar?'barActiveCancel':'minuteActiveCancel'):'start').click();
 }
 function goBack(){if(screen==='play'){cancel();return;}if(screen!=='setup'){show('setup');return;}get('changesBack')?.click();if(!chord)parent.practiceGo('/practice.html');}
 function copyDiagram(target,source){const value=source?.innerHTML||'';if(target.innerHTML!==value)target.innerHTML=value;}
 function sync(){
  const running=chord?document.querySelector('.changesbody').classList.contains(bar?'bar-exercise-active':'minute-exercise-active'):document.body.classList.contains('strum-active');
  if(running!==active){active=running;if(!active)paused=false;show(active?'play':'setup');return;}
  start.disabled=emptyPattern||get(chord?'changesStart':'start').disabled;
  if(pause){pause.textContent=paused?'Resume':'Pause';pause.disabled=!window.mobilePracticePause;}
  if(chord){const names=['First','Second'].map(which=>get('changes'+which).value+get('changes'+which+'Type').value);
   for(let i=0;i<2;i++){const source=get(i?'changesSecondDiagram':'changesDiagram'),picker=pages.get('pick'+i);cards[i].querySelector('.mx-name').textContent=names[i];copyDiagram(cards[i].querySelector('.mx-diagram'),source);picker.querySelector('.mx-name').textContent=names[i];copyDiagram(picker.querySelector('.mx-diagram'),source);const nav=picker.querySelector('.mx-shapes');nav.children[1].textContent=get('changes'+(i?'Second':'First')+'Shape').textContent;nav.firstChild.disabled=get('changes'+(i?'Second':'First')+'Prev').disabled;nav.lastChild.disabled=get('changes'+(i?'Second':'First')+'Next').disabled;}
   const second=get('changesSecondPreview').classList.contains('chord-to-play'),current=second?1:0;
   now.querySelector('.mx-name').textContent=names[current];copyDiagram(now.querySelector('.mx-diagram'),get(current?'changesSecondDiagram':'changesDiagram'));next.textContent='Next → '+names[1-current];
   if(bar){let beat=next.querySelector('#mobileBeats');if(!beat){beat=node('div');beat.id='mobileBeats';next.append(beat);}copyDiagram(beat,get('barBeats'));}
   clock.textContent=get('changesTime').textContent;count.textContent=get('changesCount').textContent;
   feedback.textContent=get('changesMessage').textContent;
  }else {get('mobileSource').querySelector('#tempoLabel')?.removeAttribute('hidden');setup.querySelector('.mx-bpm').textContent=get('tempo').value;clock.textContent=get('strumBarPosition').textContent;feedback.textContent=get('message').textContent;}
  if(summaries.timing)summaries.timing.textContent=bar?`${get('barTempo').value} BPM · ${get('barMeter').value} · ${get('barCount').value} changes`:`${get('tempo').value} BPM · 4/4 · 8 bars`;
 }
 let pending=false;const schedule=()=>{if(pending)return;pending=true;requestAnimationFrame(()=>{pending=false;sync();});};
 if(!chord){
  new MutationObserver(schedule).observe(get('strumBarPosition'),{childList:true});
  const issue=node('p','mx-feedback');issue.setAttribute('role','alert');setup.insertBefore(issue,start);
  new MutationObserver(()=>{
   const text=get('message').textContent;
   issue.hidden=active&&document.body.classList.contains('strum-active')||!/microphone (input|access|audio)|could not|failed|denied/i.test(text);
   issue.textContent=issue.hidden?'':text;
  }).observe(get('message'),{childList:true});
  issue.hidden=true;
 }
 new MutationObserver(schedule).observe(stash,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['class','disabled','hidden']});
 new MutationObserver(schedule).observe(document.body,{attributes:true,attributeFilter:['class']});
 document.addEventListener('change',schedule);document.addEventListener('click',schedule);
 show('setup');
})();
