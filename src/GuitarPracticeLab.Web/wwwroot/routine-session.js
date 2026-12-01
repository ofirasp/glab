(()=>{'use strict';const key='guitar-practice-routine-v1';
function valid(s){return s?.version===1&&Array.isArray(s.plan?.steps)&&s.plan.steps.length>0&&s.plan.steps.every(step=>typeof step.title==='string'&&Number.isFinite(step.seconds)&&step.seconds>0)&&Number.isInteger(s.index)&&s.index>=0&&s.index<s.plan.steps.length&&Number.isFinite(s.left)&&s.left>=0&&(s.deadline===null||Number.isFinite(s.deadline));}
function read(){try{const value=JSON.parse(localStorage.getItem(key)||'null');return valid(value)?value:null;}catch{return null;}}
function save(s){try{localStorage.setItem(key,JSON.stringify(s));window.dispatchEvent(new Event('guitar-routine-change'));return true;}catch{return false;}}
function left(s){return Math.max(0,s.deadline===null?s.left:(s.deadline-Date.now())/1000);}
function format(seconds){seconds=Math.ceil(Math.max(0,seconds));return Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');}
// Changing a block never starts its microphone or track.
function move(s,delta){
 s.deadline=null;
 if(delta>0&&s.index===s.plan.steps.length-1){s.complete=true;s.active=false;s.left=0;}
 else{s.index=Math.max(0,Math.min(s.plan.steps.length-1,s.index+delta));s.left=s.plan.steps[s.index].seconds;s.complete=false;s.active=true;}
 save(s);return s;
}
function toggle(s){
 const remaining=left(s);
 if(s.deadline!==null){s.left=remaining;s.deadline=null;}
 else if(remaining>0){s.deadline=Date.now()+remaining*1000;s.active=true;}
 save(s);return s;
}
function exerciseUrl(s){
 if(s.complete||!s.plan.steps[s.index].url)return '/routines.html';
 try{const url=new URL(s.plan.steps[s.index].url||'/routines.html',location.origin);if(url.origin!==location.origin)return '/routines.html';url.searchParams.set('from','routine');return url.pathname+url.search+url.hash;}catch{return '/routines.html';}
}
function inExercise(s=read()){return !!(s?.active&&!s.complete&&new URLSearchParams(location.search).get('from')==='routine');}
window.GuitarRoutineSession={read,save,left,format,move,toggle,exerciseUrl,inExercise,key};
})();
