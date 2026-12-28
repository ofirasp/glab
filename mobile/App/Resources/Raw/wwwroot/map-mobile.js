// Keep the shared note/quiz controller and its native microphone adapter.
// Reparent its controls into focused mobile screens; never clone note events.
(() => {
 'use strict';
 const main=mapScreen,controls=new Map([...main.querySelectorAll('[id]')].map(e=>[e.id,e]));
 const get=id=>document.getElementById(id)||controls.get(id);
 main.classList.add('map-mobile');
 const make=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text)n.textContent=text;return n;};
 const button=(label,click,cls='')=>{const b=make('button',cls,label);b.type='button';b.onclick=click;return b;};
 const svgIcon=get('toolsTab').querySelector('svg').cloneNode(true);
 svgIcon.removeAttribute('id');svgIcon.setAttribute('aria-hidden','true');
 const header=main.querySelector('header'),title=header.querySelector('h1'),back=get('mapBack'),leave=back.onclick;
 back.textContent='‹';back.classList.add('mm-icon');
 const settings=button('',()=>show('settings'),'mm-icon');settings.id='mapSettings';settings.setAttribute('aria-label','Settings');settings.append(svgIcon);
 const closeSettings=button('×',()=>show('main'),'settings-close');
 closeSettings.setAttribute('aria-label','Close settings');
 closeSettings.hidden=true;
 header.append(settings,closeSettings);
 const stash=make('div');stash.hidden=true;stash.id='mapLegacy';
 const nav=main.querySelector('nav');nav.replaceWith(stash);
 for(const id of ['explore','quiz','labels','tunerTab','mapHelp'])stash.append(nav.querySelector('#'+id)||get(id));
 const oldSettings=main.querySelector('.settings'),oldBoard=main.querySelector('.board'),oldFooter=main.querySelector('footer');
 const view=make('section','mm-view');view.id='mapMain';
 const topline=make('div','mm-topline'),filter=make('span'),meta=make('span','','Standard tuning');topline.append(filter,meta,get('score'));
 const layout=make('div','mm-layout'),instrument=make('div','mm-instrument'),range=make('div','mm-range');
 range.append(get('lower'),get('range'),get('higher'));
 get('lower').textContent='‹';get('higher').textContent='›';
 instrument.append(get('mapBoard'),range);
 const side=make('div','mm-side'),status=make('div','mm-status');status.setAttribute('aria-live','polite');status.append(get('mapTarget'),get('mapDetail'));
 const method=make('div','mm-method');method.id='mapAnswerMethod';method.setAttribute('aria-label','Answer method');
 const tap=button('Tap notes',()=>setMic(false)),guitar=button('Play guitar',()=>setMic(true));tap.id='mapTapNotes';guitar.id='mapPlayGuitar';method.append(tap,guitar);
 const actions=make('div','mm-actions');actions.append(get('hearMap'),get('skip'));get('hearMap').classList.add('mm-primary');
 side.append(status,method,actions);layout.append(instrument,side);view.append(topline,layout,get('mapMessage'));main.append(view);
 const panes=new Map();
 function pane(key){const p=make('section','mm-pane');p.hidden=true;p.dataset.mapPage=key;panes.set(key,p);main.append(p);return p;}
 const menu=pane('settings'),display=pane('display'),notes=pane('filter'),soundPage=pane('sound');
 const rows={};
 function row(key,label){const b=button('',()=>show(key),'mm-row'),copy=make('span');copy.append(make('strong','',label),make('small'));b.append(copy,make('span','','›'));rows[key]=copy.lastChild;menu.append(b);}
 row('display','Fretboard display');row('filter','Notes & scales');row('sound','Sound');
 menu.append(button('How to use',()=>get('mapHelp').click(),'mm-row'));
 const labels=make('label','mm-field','Labels'),labelSelect=make('select');labelSelect.id='mapLabelStyle';labelSelect.add(new Option('Note names','notes'));labelSelect.add(new Option('Intervals from root','intervals'));labels.append(labelSelect);display.append(labels);
 labelSelect.onchange=()=>{if((labelSelect.value==='intervals')!==(get('labels').getAttribute('aria-pressed')==='true'))get('labels').click();sync();};
 display.append(make('p','mm-muted','Names stay hidden while answering Find the Note.'));
 for(const id of ['mapKey','mapScale','highlight','accidentals'])notes.append(get(id).closest('label'));
 soundPage.append(get('mapVolume').closest('label'),get('mapMute'));
 stash.append(get('mapMicOption'),get('mapLegend'));
 oldSettings.remove();oldBoard.remove();oldFooter.remove();
 let page='main',resumeMic=false;
 const quiz=()=>get('quiz').classList.contains('active');
 function setMic(on){if(get('mapMic').checked!==on){get('mapMic').checked=on;get('mapMic').dispatchEvent(new Event('change'));}sync();}
 function show(next){
  if(page==='main'&&next!=='main'){resumeMic=get('mapMic').checked;if(resumeMic)setMic(false);}
  page=next;view.hidden=next!=='main';for(const [key,p]of panes)p.hidden=key!==next;
  settings.hidden=next!=='main';
  back.hidden=next==='settings';
  closeSettings.hidden=next==='main';
  if(next==='main'&&resumeMic){resumeMic=false;if(quiz())setMic(true);}
  sync();fitBoard();
 }
 back.onclick=()=>{if(page==='main'){resumeMic=false;leave();}else show(page==='settings'?'main':'settings');};
 function text(node,value){if(node.textContent!==value)node.textContent=value;}
 function sync(){
  const isQuiz=quiz(),scale=get('mapScale'),description=scale.value?get('mapKey').selectedOptions[0].textContent+' '+scale.selectedOptions[0].textContent:'All notes';
  main.classList.toggle('mm-quiz',isQuiz);title.textContent=({settings:'Settings',display:'Fretboard display',filter:'Notes & scales',sound:'Sound'}[page]||(isQuiz?'Find the Note':'Fretboard Map'));
  text(filter,description);meta.hidden=isQuiz;get('score').hidden=!isQuiz;method.hidden=!isQuiz;
  tap.setAttribute('aria-pressed',String(!get('mapMic').checked));guitar.setAttribute('aria-pressed',String(get('mapMic').checked));
  const intervals=get('labels').getAttribute('aria-pressed')==='true';labelSelect.value=intervals?'intervals':'notes';labelSelect.disabled=isQuiz;
  get('highlight').closest('label').hidden=isQuiz;
  text(rows.display,isQuiz?'Names hidden while answering':intervals?'Intervals from root':'Note names');text(rows.filter,description);text(rows.sound,get('mapMute').getAttribute('aria-pressed')==='true'?'Muted':'Reference tones · '+get('mapVolume').value+' volume');
 }
 for(const id of ['explore','quiz'])get(id).addEventListener('click',()=>{resumeMic=false;show('main');});
 main.addEventListener('change',sync);main.addEventListener('input',sync);get('mapMute').addEventListener('click',sync);
 const observer=new MutationObserver(sync);
 for(const id of ['mapTarget','mapDetail','mapMessage','score','range','labels'])observer.observe(get(id),{childList:true,characterData:true,subtree:true,attributes:true,attributeFilter:['aria-pressed']});
 show('main');
})();
