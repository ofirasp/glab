(()=>{'use strict';
const store=window.GuitarRoutineSession;if(!store)return;
let bar=null;const backLabels=new Map();
const backSelector='#menuBack,#changesBack,body>main>header>a[href^="/practice.html"],body>header>a[href^="/practice.html"]';
function rootBack(target){return target instanceof Element?target.closest(backSelector):null;}
function icon(path){return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+path+'"/></svg>';}
function mount(){
 if(bar)return;
 const style=document.createElement('style');style.textContent=`
 body.guitar-routine-open{height:calc(100dvh - 52px)!important}
 body.guitar-routine-open>main:first-child,body.guitar-routine-open>#landscapeHint+main{height:calc(100dvh - 52px)!important;min-height:0!important}
 #guitarRoutineBar{box-sizing:border-box;position:fixed;inset:auto 0 0;height:52px;z-index:1000;display:flex;align-items:center;gap:10px;padding:4px 10px;background:#193e36;color:#def6e9;border-top:1px solid #6cbaa1;font:13px system-ui}
 #guitarRoutineBar[hidden]{display:none!important}
 #guitarRoutineBar .routine-step{display:flex;flex:1;flex-direction:column;min-width:0;line-height:1.3}
 #guitarRoutineBar .routine-step small{color:#a8d6c4;font-size:10px}
 #guitarRoutineBar .routine-title{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}
 #guitarRoutineBar strong{font-size:19px;min-width:48px;text-align:center;font-variant-numeric:tabular-nums}
 #guitarRoutineBar button,#guitarRoutineBar a{box-sizing:border-box;display:flex;align-items:center;justify-content:center;gap:5px;flex-shrink:0;min-height:44px;height:44px;min-width:44px;width:44px;padding:8px;border:1px solid #659a88;border-radius:9px;background:#245347;color:#f0fff6;text-decoration:none;font:600 13px system-ui;touch-action:manipulation;cursor:pointer}
 #guitarRoutineBar button:disabled{opacity:.35;cursor:default}
 #guitarRoutineBar button:focus-visible,#guitarRoutineBar a:focus-visible{outline:2px solid #b8f5dc;outline-offset:-3px}
 #guitarRoutineBar #routineBarNext{width:auto;min-width:80px;background:#326b59}
 #guitarRoutineBar svg{height:20px;width:20px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
 @media(orientation:portrait) and (max-width:700px){body.guitar-routine-open:has(>main:first-child){height:auto!important}body.guitar-routine-open>main:first-child{height:auto!important;min-height:calc(100dvh - 52px)!important;padding-bottom:60px}#guitarRoutineBar{gap:5px;padding:4px 5px}#guitarRoutineBar #routineBarNext{min-width:44px;width:44px}#guitarRoutineBar #routineBarNext span{display:none}}
 `;document.head.append(style);
 bar=document.createElement('div');bar.id='guitarRoutineBar';bar.setAttribute('role','region');bar.setAttribute('aria-label','Practice routine');
 bar.innerHTML='<span class="routine-step"><small></small><span class="routine-title"></span></span><strong role="timer"></strong>'+
 '<button id="routineBarPrevious" aria-label="Previous routine exercise" title="Previous routine exercise">'+icon('m15 5-7 7 7 7')+'</button>'+
 '<button id="routineBarPlay" aria-label="Start routine timer" title="Start routine timer">'+icon('m9 5 10 7-10 7Z')+'</button>'+
 '<button id="routineBarNext" aria-label="Next routine exercise" title="Next routine exercise"><span>Next</span>'+icon('m9 5 7 7-7 7')+'</button>'+
 '<a id="routineBarPlan" href="/routines.html" aria-label="Return to routine plan" title="Return to routine plan">'+icon('M9 6h12M9 12h12M9 18h12M3 6h.01M3 12h.01M3 18h.01')+'</a>';
 bar.querySelector('#routineBarPlay').onclick=()=>{const s=store.read();if(s){store.toggle(s);update();}};
 for(const [id,delta]of [['routineBarPrevious',-1],['routineBarNext',1]])bar.querySelector('#'+id).onclick=()=>{const s=store.read();if(s){store.move(s,delta);location.assign(store.exerciseUrl(s));}};
 document.body.append(bar);
}
function updateBack(show){
 for(const button of document.querySelectorAll(backSelector)){
  if(button.closest('dialog'))continue;
  if(show){if(!backLabels.has(button))backLabels.set(button,[button.getAttribute('aria-label'),button.getAttribute('title')]);button.setAttribute('aria-label','Back to routine');button.setAttribute('title','Back to routine');}
  else if(backLabels.has(button)){const original=backLabels.get(button);for(const [i,attr]of ['aria-label','title'].entries())original[i]===null?button.removeAttribute(attr):button.setAttribute(attr,original[i]);backLabels.delete(button);}
 }
}
function update(){
 const s=store.read(),show=store.inExercise(s);
 document.body.classList.toggle('guitar-routine-open',show);updateBack(show);
 if(!show){if(bar)bar.hidden=true;return;}
 mount();bar.hidden=false;const remaining=store.left(s),running=s.deadline!==null&&remaining>0,last=s.index===s.plan.steps.length-1;
 bar.querySelector('.routine-step small').textContent=`Routine · ${s.index+1} / ${s.plan.steps.length}`+(remaining<=0?' · Finished':'');
 bar.querySelector('.routine-title').textContent=s.plan.steps[s.index].title+(s.plan.steps[s.index].round?' · round '+s.plan.steps[s.index].round:'');
 bar.querySelector('strong').textContent=store.format(remaining);
 bar.querySelector('#routineBarPrevious').disabled=s.index===0;
 const play=bar.querySelector('#routineBarPlay'),label=running?'Pause routine timer':'Start routine timer';
 play.disabled=remaining<=0;play.setAttribute('aria-label',label);play.title=label;play.setAttribute('aria-pressed',String(running));play.querySelector('path').setAttribute('d',running?'M8 5v14M16 5v14':'m9 5 10 7-10 7Z');
 const next=bar.querySelector('#routineBarNext');next.querySelector('span').textContent=last?'Finish':'Next';next.setAttribute('aria-label',last?'Finish routine':'Next routine exercise');next.title=next.getAttribute('aria-label');next.querySelector('path').setAttribute('d',last?'m5 12 4 4L19 6':'m9 5 7 7-7 7');
}
// Dialog and editor Back retain their local save/close behaviour.
document.addEventListener('click',event=>{const s=store.read(),back=rootBack(event.target);if(!store.inExercise(s)||!back||back.closest('dialog')||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;event.preventDefault();event.stopImmediatePropagation();location.assign('/routines.html');},true);
update();setInterval(update,250);window.addEventListener('storage',update);window.addEventListener('guitar-routine-change',update);
})();
