// Mobile presentation only. The shared controllers still own capture, clocks and scores.
(() => {
 'use strict';
 const get=id=>document.getElementById(id), chord=!!get('chordChanges');
 if(!chord&&!document.body.classList.contains('strumming-page'))return;
 const bar=!!get('barTempo'), kind=bar?'bar':chord?'minute':'strum';
 const title={bar:'Change after a Bar',minute:'One Minute Changes',strum:'Strumming Timing'}[kind];
 const main=document.querySelector('main'), original=[...main.children];
 const stash=document.createElement('div');stash.hidden=true;stash.id='mobileSource';
 original.filter(e=>e.tagName!=='DIALOG').forEach(e=>stash.append(e));main.append(stash);
 document.body.classList.add('mobile-exercise');
 const node=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text)e.textContent=text;return e;};
 const button=(label,action,cls='')=>{const e=node('button',cls,label);e.type='button';e.onclick=action;return e;};
 const shell=node('section','mx-shell'),head=node('header','mx-header'),heading=node('h1','',title);
 const back=button('‹',goBack,'mx-icon');back.setAttribute('aria-label','Back');
 const help=button('ⓘ',()=>show('help'),'mx-icon');help.setAttribute('aria-label','Exercise guidance');
 head.append(back,heading,chord?button('Results',()=>get('changesHistory').click(),'mx-results'):help);shell.append(head);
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
  const rhythm=node('div','mx-rhythm');rhythm.append(node('strong','mx-bpm'),node('span','','BPM · one strum per beat'),node('div','mx-strokes','↓     ↓     ↓     ↓'));setupGrid.append(rhythm);
 }
 setupGrid.append(settings);
 const summaries={};
 function row(parent,name,label,detail){const b=button('',()=>show(name),'mx-row'),copy=node('span');copy.append(node('strong','',label),node('small','',detail));b.append(copy,node('span','','›'));parent.append(b);summaries[name]=copy.lastChild;return b;}
 if(kind==='minute'){const duration=node('div','mx-duration');duration.append(node('span','','Round duration'),node('strong','','1:00'));settings.append(duration);}
 else row(settings,'timing','Timing','');
 if(chord)row(settings,'recent','Recent pairs','Choose a saved pair');
 row(settings,'audio','Audio','Device microphone');
 const start=button('Start practice',()=>get(chord?'changesStart':'start').click(),'mx-primary');setup.append(start);
 const timing=page('timing'),audioPage=page('audio'),recent=page('recent'),guidance=page('help');
 guidance.append(node('p','','Choose your settings before starting. During practice, follow the current chord or beat. Use headphones with the metronome.'),node('p','','Chord dots show fingers 1–4. An open circle means an open string; × means muted.'));
 function moveControl(id,to){const control=get(id);if(!control)return;to.append(control.closest('label')||control.closest('.bar-tempo-control')||control);}
 if(chord){for(let i=0;i<2;i++){
  const p=page('pick'+i),diagram=node('div','mx-picker-diagram'),fields=node('div','mx-fields');
  diagram.append(node('strong','mx-name'),node('div','mx-diagram'));p.append(diagram,fields);
  for(const suffix of ['', 'Type'])moveControl('changes'+(i?'Second':'First')+suffix,fields);
  const nav=node('div','mx-shapes'),prefix='changes'+(i?'Second':'First');
  nav.append(button('‹',()=>get(prefix+'Prev').click()),node('span'),button('›',()=>get(prefix+'Next').click()));
  nav.firstChild.setAttribute('aria-label','Previous shape');nav.lastChild.setAttribute('aria-label','Next shape');fields.append(nav);
 }
 moveControl('changesRecent',recent);moveControl('changesDevice',audioPage);
 if(bar){for(const id of ['barTempo','barCount','barMeter'])moveControl(id,timing);moveControl('barMetronome',audioPage);
  row(timing,'pattern','Strumming pattern','Choose strokes for each beat').onclick=()=>get('barPatternButton').click();
  const close=get('barPatternCancel');close.textContent='‹ Back';close.onclick=()=>{const apply=get('barPatternApply');if(!apply.disabled)apply.click();else get('barPatternDialog').close();};get('barPatternApply').hidden=true;
 }else moveControl('changesSensitivity',audioPage);
 }else{moveControl('tempo',timing);timing.append(node('p','mx-muted','4/4 · 8 bars · one down strum per beat'));moveControl('device',audioPage);moveControl('beatMode',audioPage);}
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
 function show(name){screen=name;for(const [key,p]of pages)p.hidden=key!==name;heading.textContent=name.startsWith('pick')?(name==='pick0'?'First chord':'Second chord'):({timing:'Timing',audio:'Audio',recent:'Recent pairs',help:'Exercise guidance'}[name]||title);head.lastChild.hidden=name!=='setup';sync();window.scrollTo(0,0);}
 function cancel(){
  if(get('changesCountIn')?.open)get('changesCountInCancel').click();
  else get(chord?(bar?'barActiveCancel':'minuteActiveCancel'):'start').click();
 }
 function goBack(){if(screen==='play'){cancel();return;}if(screen!=='setup'){show('setup');return;}get('changesBack')?.click();if(!chord)parent.practiceGo('/practice.html');}
 function copyDiagram(target,source){const value=source?.innerHTML||'';if(target.innerHTML!==value)target.innerHTML=value;}
 function sync(){
  const running=chord?document.querySelector('.changesbody').classList.contains(bar?'bar-exercise-active':'minute-exercise-active'):document.body.classList.contains('strum-active');
  if(running!==active){active=running;if(!active)paused=false;show(active?'play':'setup');return;}
  start.disabled=get(chord?'changesStart':'start').disabled;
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
  summaries.audio.textContent=kind==='minute'?'Device microphone · '+get('changesSensitivity').selectedOptions[0].textContent:'Device microphone · '+((bar?get('barMetronome').value==='on':get('beatMode').value==='audio')?'Clicks on':'Visual beats');
 }
 let pending=false;const schedule=()=>{if(pending)return;pending=true;requestAnimationFrame(()=>{pending=false;sync();});};
 new MutationObserver(schedule).observe(stash,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['class','disabled','hidden']});
 new MutationObserver(schedule).observe(document.body,{attributes:true,attributeFilter:['class']});
 document.addEventListener('change',schedule);document.addEventListener('click',schedule);
 show('setup');
})();
