// Keep the shared scale controller and its original controls, including file selection.
(() => {
 const byId=id=>document.getElementById(id);
 const access=parent.practiceAccess;
 access.guardSelect(byId('scaleKey'),'keys',access.freeKey);
 byId('play').addEventListener('click',event=>{
  if(!access.freeKey(byId('scaleKey').value)&&!byId('scaleKey').disabled&&access.restrict('keys',()=>byId('play').click()))event.stopImmediatePropagation();
 },true);
 const main=document.querySelector('main'),header=main.querySelector('header');
 main.classList.add('scale-screen');
 const panel=document.createElement('dialog');
 panel.id='scaleSettings';
 panel.setAttribute('aria-label','Scale settings');
 panel.innerHTML='<div class="scale-panel-head"><strong>Scale settings</strong><button class="settings-close" aria-label="Close settings">×</button></div><div class="scale-options"></div>';
 const options=panel.lastElementChild;
 const open=document.createElement('button');
 open.id='editScale';
 open.setAttribute('aria-label','Scale options');
 const settingsIcon=parent.document.querySelector('#toolsTab svg')?.cloneNode(true);
 if(settingsIcon){
  settingsIcon.removeAttribute('id');
  settingsIcon.setAttribute('aria-hidden','true');
  open.append(settingsIcon);
 }else open.textContent='Options';
 open.setAttribute('aria-haspopup','dialog');
 open.onclick=()=>panel.showModal();
 panel.querySelector('button').onclick=()=>panel.close();
 document.body.classList.add('scale-body');
 const modes=main.querySelector('nav'),settings=main.querySelector('.settings');
 modes.setAttribute('aria-label','Scale practice');
 byId('followMode').textContent='Follow Notes';
 header.querySelector('h1').replaceWith(modes);
 header.append(open);
 const toggle=document.createElement('button');
 toggle.id='scaleToggle';
 settings.id='scaleControls';
 toggle.setAttribute('aria-controls',settings.id);
 toggle.innerHTML='<svg width="22" height="22" viewBox="0 0 24 24"><path d="M5 15l7-7 7 7" stroke="currentColor" fill="none" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
 function fold(hidden){
  main.classList.toggle('folded',hidden);
  toggle.setAttribute('aria-expanded',String(!hidden));
  toggle.setAttribute('aria-label',hidden?'Show scale controls':'Hide scale controls');
 }
 toggle.onclick=e=>{e.stopPropagation();fold(!main.classList.contains('folded'));};
 fold(true);
 header.append(toggle);
 const quick=document.createElement('div');
 quick.className='scale-quick';
 const tempo=main.querySelector('.tempo'),mic=byId('scaleMic').parentElement;
 const loop=byId('loopTrack').parentElement,backing=byId('trackLabel');
 const extra=document.createElement('div');
 extra.className='settings';
 extra.append(byId('directionLabel'));
 // Use a real file input as the menu item. A native select change on
 // iOS can lose user activation before a scripted file click runs.
 const input=byId('audioFile'),source=byId('backing');
 const trigger=document.createElement('button'),menu=document.createElement('div');
 trigger.id='backingMenu';
 trigger.setAttribute('aria-controls','backingChoices');
 trigger.setAttribute('aria-expanded','false');
 source.hidden=true;
 source.querySelector('[value=band]').textContent='Band';
 source.querySelector('[value=groove]').textContent='Chord loop';
 source.querySelector('[value=file]').textContent='Pick file…';
 backing.append(trigger);
 menu.id='backingChoices';
 menu.hidden=true;
 menu.setAttribute('role','group');
 menu.setAttribute('aria-label','Backing track');
 menu.innerHTML='<button data-source="band">Band</button><button data-source="groove">Chord loop</button><label class="pick-file">Pick file…</label>';
 const pick=menu.querySelector('.pick-file');
 input.hidden=false;
 input.accept='.mp3,.m4a,.wav,.aiff,.aac,.flac,.ogg,.caf';
 input.setAttribute('aria-label','Pick file…');
 pick.append(input);
 main.append(menu);
 quick.append(backing,loop);
 const followLoop=document.createElement('label');
 followLoop.innerHTML='<input type="checkbox" id="followLoop"> Loop';
 byId('followOptions').prepend(mic,followLoop);
 settings.append(quick);
 function closeList(){
  menu.hidden=true;
  trigger.setAttribute('aria-expanded','false');
 }
 trigger.onclick=()=>{
  if(!menu.hidden||source.disabled){closeList();return;}
  const rect=trigger.getBoundingClientRect();
  menu.style.width=Math.min(innerWidth-16,Math.max(175,rect.width))+'px';
  menu.hidden=false;
  menu.style.left=Math.min(rect.left,innerWidth-menu.offsetWidth-8)+'px';
  menu.style.top=Math.min(rect.bottom+4,innerHeight-menu.offsetHeight-4)+'px';
  trigger.setAttribute('aria-expanded','true');
 };
 document.addEventListener('pointerdown',e=>{
  if(!menu.contains(e.target)&&!trigger.contains(e.target))closeList();
 },true);
 document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!menu.hidden){closeList();trigger.focus();}
 });
 window.addEventListener('resize',closeList);
 input.addEventListener('click',()=>setTimeout(closeList,0));
 for(const item of menu.querySelectorAll('[data-source]'))item.onclick=()=>{
  closeList();
  source.value=item.dataset.source;
  source.dispatchEvent(new Event('change',{bubbles:true}));
 };
 input.addEventListener('cancel',()=>closeList());
 input.addEventListener('change',()=>{
  closeList();
  refresh();
 });
 const syncDisabled=()=>{trigger.disabled=source.disabled;};
 new MutationObserver(syncDisabled).observe(source,{attributes:true,attributeFilter:['disabled']});
 syncDisabled();
 byId('bpm').step='1';
 byId('hearNotes').parentElement.lastChild.textContent=' Play each note automatically';
 byId('help').textContent='How to practice';
 byId('scaleHelp').querySelectorAll('p')[1].textContent='Play Along: Band follows your key and starts at 96 BPM. Open Options to change tempo. Choose Chord loop for a simpler backing or Pick file… to open Files. For your own recording, select the matching key. Tap a note on the fretboard to hear it.';
 byId('scaleBack').textContent='‹';
 byId('scaleBack').setAttribute('aria-label','Back');

 byId('scaleHelp').querySelector('p').textContent='For major scales, choose Open to play near the nut or Movable to use the same shape in different keys. In C♯ major, choose First to play near the nut without open strings. Follow Notes: After four beats, play the yellow note. Tap any note to hear it. Enable Use mic in Options to play at your own pace. Turn on Loop to repeat the scale automatically.';
 const controls=main.querySelector('footer');
 const volume=document.createElement('div');volume.className='scale-volume';
 volume.append(main.querySelector('.volume'),byId('mute'));
 for(const id of ['previous','next','hear'])byId(id).hidden=true;
 options.append(tempo,extra,byId('followOptions'),byId('alongOptions'),volume,byId('help'));
 controls.replaceChildren(byId('play'),byId('reset'));
 main.append(panel);
 function refresh(){
  const follow=!byId('followOptions').hidden;
  const file=byId('backing').value==='file';
  quick.hidden=follow;
  loop.hidden=follow;
  tempo.hidden=follow?byId('scaleMic').checked:file;
  const title=file?input.files[0]?.name||'Pick file…':source.selectedOptions[0].textContent;
  trigger.textContent=title;
  trigger.setAttribute('aria-label','Backing: '+title);
  for(const item of menu.querySelectorAll('[data-source]'))
   item.setAttribute('aria-pressed',String(item.dataset.source===source.value));
  pick.classList.toggle('selected',file);
  quick.classList.toggle('jam',!follow);

  for(const id of ['followMode','alongMode']){
   byId(id).setAttribute('aria-pressed',String(byId(id).classList.contains('active')));
  }
  extra.hidden=byId('directionLabel').hidden;
 }
 for(const event of ['change','click'])main.addEventListener(event,refresh);
 refresh();
})();
