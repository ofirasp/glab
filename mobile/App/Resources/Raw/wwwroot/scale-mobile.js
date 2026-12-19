// Keep the shared scale controller and its original controls, including file selection.
(() => {
 const byId=id=>document.getElementById(id);
 const main=document.querySelector('main'),header=main.querySelector('header');
 main.classList.add('scale-screen');
 const panel=document.createElement('dialog');
 panel.id='scaleSettings';
 panel.setAttribute('aria-label','Scale settings');
 panel.innerHTML='<div class="scale-panel-head"><strong>Scale settings</strong><button class="primary">Done</button></div><div class="scale-options"></div>';
 const options=panel.lastElementChild;
 const open=document.createElement('button');
 open.id='editScale';open.setAttribute('aria-label','Settings');open.append(parent.document.querySelector('#toolsTab svg').cloneNode(true));open.setAttribute('aria-haspopup','dialog');
 open.onclick=()=>panel.showModal();
 panel.querySelector('button').onclick=()=>panel.close();
 const title=header.querySelector('h1'),name=document.createElement('span'),summary=document.createElement('small');
 title.textContent='Scales';
 document.body.classList.add('scale-body');
 const meta=document.createElement('div');
 meta.className='scale-meta';
 meta.append(name,summary);
 header.after(meta);
 byId('scaleBack').textContent='‹';
 byId('scaleBack').setAttribute('aria-label','Back');

 const controls=main.querySelector('footer');
 const volume=document.createElement('div');volume.className='scale-volume';
 volume.append(main.querySelector('.volume'),byId('mute'));
 const steps=document.createElement('div');steps.id='scaleSteps';
 for(const [id,label,icon] of [['previous','Previous note','‹'],['next','Next note','›']]){
  byId(id).textContent=icon;byId(id).setAttribute('aria-label',label);
 }
 steps.append(byId('previous'),byId('hear'),byId('next'));
 options.append(main.querySelector('nav'),main.querySelector('.settings'),byId('followOptions'),byId('alongOptions'),main.querySelector('.tempo'),volume,byId('help'));
 header.append(open);
 controls.replaceChildren(steps,byId('play'),byId('reset'));
 main.append(panel);
 function refresh(){
  const follow=!byId('followOptions').hidden;
  const text=id=>byId(id).selectedOptions[0]?.textContent||'';
  name.textContent=text('scaleKey')+' '+text('scaleType');
  const speed=byId('bpm').value+' BPM';
  summary.textContent=follow?(byId('scaleMic').checked?'Microphone':speed)+' · '+text('direction'):'Play Along · '+(byId('backing').value==='groove'?speed:text('backing'));
  steps.hidden=!follow;
 }
 for(const event of ['input','change','click'])panel.addEventListener(event,refresh);
 panel.addEventListener('close',refresh);
 refresh();
})();
