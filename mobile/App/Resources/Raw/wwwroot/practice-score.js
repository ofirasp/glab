// Mobile only. Keep results outside the plan so export never includes practice data.
window.PracticeScore=(()=>{
 const storage='guitar.practice-scores.v1';
 const key=p=>JSON.stringify([p.id||p.goal,p.steps.map(s=>[s.kind,s.seconds,s.scaleKey,s.scaleType,s.songs])]);
 function history(){
  try{const a=JSON.parse(localStorage.getItem(storage));return Array.isArray(a)?a:[];}catch{return [];}
 }
 const sessions=p=>history().filter(h=>h.key===key(p)&&window.practiceAccess.visible(h.id));
 const clamp=n=>Math.max(0,Math.min(100,n));
 function record(kind,value,setting='',sample=null){
  const store=window.GuitarRoutineSession,s=store.read();
  if(!s?.active||s.complete||s.plan.steps[s.index].kind!==kind||!Number.isFinite(value))return;
  const r=(s.results??={})[s.index]??={};
  const group=JSON.stringify(setting);
  const g=(r.groups??={})[group]??={sum:0,n:0};
  if(sample!==null){
   const seen=g.seen??={};
   if(seen[sample]>=value)return;
   if(sample in seen){g.sum-=seen[sample];g.n--;}
   seen[sample]=value;
  }
  g.sum+=clamp(value);g.n++;
  store.save(s);
 }
 function leave(s,left){
  if(s.complete)return;
  const row=(s.results??={})[s.index]??={};
  row.time=Math.min(s.plan.steps[s.index].seconds,(row.time||0)+Math.max(0,s.plan.steps[s.index].seconds-left));
 }
 function rows(s){
  return s.plan.steps.flatMap((step,i)=>{
   if(step.kind==='rest')return [];
   const r=s.results?.[i]||{},groups=Object.entries(r.groups||{});
   const n=groups.reduce((a,[,g])=>a+g.n,0);
   return [{title:step.title,seconds:step.seconds,time:Math.round(r.time||0),
    setting:JSON.stringify(groups.map(([k])=>k).sort()),kind:step.kind,
    value:n?Math.round(groups.reduce((a,[,g])=>a+g.sum,0)/n):null}];
  });
 }
 function calculate(items,previous=[]){
  let total=0,time=0,weight=0,sum=0,gain=0,compared=0;
  items.forEach((r,i)=>{
   total+=r.seconds;time+=r.time;
   if(r.value==null)return;
   weight+=r.seconds;sum+=r.value*r.seconds;
   const old=previous[i];
   if(old?.value!=null&&old.setting===r.setting){
    gain+=clamp(100+2*(r.value-old.value))*r.seconds;compared+=r.seconds;
   }
  });
  const completion=total?100*time/total:0;
  const performance=weight?sum/weight:null,progress=compared?gain/compared:null;
  const score=Math.round((25*completion+60*performance+15*progress)/(25+(weight?60:0)+(compared?15:0)));
  return {score,time,total,completion,performance,progress};
 }
 const grade=n=>n>=95?'Outstanding':n>=85?'Excellent':n>=75?'Very good':n>=60?'Improving':'Keep practicing';
 function add(root,tag,text){
  const e=root.ownerDocument.createElement(tag);e.textContent=text;root.append(e);return e;
 }
 async function scoreImage(name,mark,caption,stats,badge){
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=1080;
  const c=canvas.getContext('2d'),gold='#ffe19a',mint='#92e6cd';
  c.fillStyle='#13243a';c.fillRect(0,0,1080,1080);
  const logo=new Image();logo.src=window.scoreLogo;await logo.decode();
  c.drawImage(logo,242,44,142,142);
  function text(str,y,size,color='#f5f8ff',weight=700,x=540){
   c.textAlign='center';c.fillStyle=color;
   c.font=weight+' '+size+'px system-ui';
   while(c.measureText(str).width>940&&size>34)c.font=weight+' '+(--size)+'px system-ui';
   const chars=Array.from(str);
   while(chars.length&&c.measureText(str).width>940){chars.pop();str=chars.join('')+'…';}
   c.fillText(str,x,y);
  }
  text('Guitar Lab by Bina',132,46,gold,700,595);
  text(name,268,57);
  c.lineWidth=22;c.lineCap='round';
  for(const [value,color] of [[100,'#304861'],[parseInt(mark),mint]]){
   c.strokeStyle=color;c.beginPath();c.arc(540,566,219,-Math.PI/2,Math.PI*(value/50-.5));c.stroke();
  }
  text(mark,578,mark.includes('%')?120:96);
  text(caption,653,39,mint);
  text(stats,903,44);
  text(badge||'PRACTICE SESSION',994,34,gold);
  return canvas.toDataURL('image/png').split(',')[1];
 }
 function summary(doc,s){
  if(!s.complete||s.reviewed)return;
  s.reviewed=true;
  const store=window.GuitarRoutineSession;
  store.save(s);
  const items=rows(s),past=sessions(s.plan);
  if(!items.length)return;
  // Award only once, before any optional self-rating redraws.
  if(items.every(item=>item.time===item.seconds))window.GuitarProgress?.log({kind:'routine'});
  const d=add(doc.body,'dialog','');
  d.style.cssText='box-sizing:border-box;width:min(94%,450px);height:fit-content;max-height:90dvh;overflow:auto;background:#15263a;color:#edf4ff;border:1px solid #52708e;border-radius:20px;padding:20px;font:16px/1.5 system-ui;text-align:center';
  const name=s.plan.name||doc.defaultView.GuitarRoutinePlan.goals[s.plan.goal]?.label||'Practice routine';
  const title=add(d,'strong','Practice score · '+name);
  title.tabIndex=-1;title.autofocus=true;title.style.outline='none';
  const hero=add(d,'div',''),detail=add(d,'div',''),hint=add(d,'p','');
  hero.style.cssText='color:#90e1c9;font-size:28px;font-weight:800;margin:10px 0';
  const list=add(d,'div','');

  let snapshot;
  function refresh(){
   const previous=items.map((item,i)=>past.find(h=>h.items[i]?.setting===item.setting)?.items[i]);
   const result=calculate(items,previous);
   const {score,time,total,performance,progress}=result;
   const comparable=past.filter(h=>h.items.every((r,i)=>r.setting===items[i]?.setting));
   const delta=score-comparable[0]?.score;
   hero.textContent=score+(performance===null?'% completed':' / 100 · '+grade(score));
   detail.textContent=store.format(time)+' / '+store.format(total)+' · '+items.filter(x=>x.time===x.seconds).length+'/'+items.length+' exercises'+
    (comparable.length?' · '+(delta>0?'+':'')+delta+' vs last'+(score>Math.max(...comparable.map(h=>h.score))?' · Personal best':''):'');
   const weakest=items.filter(x=>x.value!=null).sort((a,b)=>a.value-b.value)[0];
   hint.textContent=weakest?'Next focus · '+weakest.title:'Completion only · No playing score recorded';
   breakdown.textContent='Completion '+Math.round(result.completion)+'%'+(performance===null?'':' · Performance '+Math.round(performance)+'%')+(progress===null?'':' · Progress '+Math.round(progress)+'%');
   const count=items.filter(x=>x.time===x.seconds).length;
   snapshot={mark:score+(performance===null?'%':'/100'),caption:performance===null?'Completion':grade(score),
    stats:store.format(time)+' practiced · '+count+'/'+items.length+' exercises',
    badge:comparable.length&&score>Math.max(...comparable.map(h=>h.score))?'Personal best':delta>0?'+'+delta+' since last session':''};
   share.style.display=time||performance!==null?'grid':'none';
   if(!time&&performance===null){hint.textContent='No practice recorded. This session won’t count toward your history.';return;}
   try{
    const all=history().filter(h=>h.id!==id);
    localStorage.setItem(storage,JSON.stringify([{key:key(s.plan),id,items,...result},...all].slice(0,300)));

   }catch{hint.textContent='Could not save score. Check device storage.';}
  }
  for(const r of items){
   const line=add(list,'div','');
   line.style.cssText='display:flex;align-items:center;justify-content:space-between;text-align:left;gap:8px;padding:10px 0;border-top:1px solid #38516b';
   const label=add(line,'span',r.title);
   if(r.value!==null||r.time){
    const info=add(label,'small',store.format(r.time)+' / '+store.format(r.seconds));
    info.style.cssText='display:block;color:#b8cce0';
   }
   if(r.time&&r.value===null&&['song','scales'].includes(r.kind)){
    const select=add(line,'select','');select.setAttribute('aria-label','Rate '+r.title);
    select.style.cssText='width:130px;min-height:44px;background:#263e56;color:white;font-size:15px';
    for(let n=0;n<=5;n++)add(select,'option',n?n+' / 5':'Rate (optional)').value=n;
    select.onchange=()=>{r.value=+select.value*20||null;r.setting=r.value?'self':'[]';refresh();};
   }else add(line,'b',r.value===null?(r.time===r.seconds?'✓':r.time?'Partial':'Skipped'):r.value+'%');
  }
  const id=Date.now(),details=add(d,'details','');
  add(details,'summary','Score details');
  const breakdown=add(details,'p','');
  add(details,'small','Performance 60% · Completion 25% · Progress 15%. Longer exercises count more. Unavailable measures and breaks are excluded. Matching your previous performance earns full progress credit. One minute changes uses 60 clean changes as the target.');
  const actions=add(d,'div','');
  actions.style.cssText='display:flex;gap:8px;margin-top:16px';
  const done=add(actions,'button','Done');
  done.style.cssText='flex:1;background:#2967a9;color:white;border-radius:12px;min-height:48px';
  const share=add(actions,'button','');
  share.setAttribute('aria-label','Share Score');
  share.title=window.hasPro()?'Share score and routine link':'Share score image';
  share.style.cssText='place-items:center;width:48px;height:48px;padding:0;border-radius:12px;background:#92e6cd;color:#10233a';
  share.innerHTML='<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V2 M7 7l5-5 5 5 M7 10H4v11h16V10h-3"/></svg>';
  const status=add(d,'div','');status.setAttribute('role','status');
  status.style.cssText='color:#ffe19a;font-size:14px;margin-top:6px';
  share.onclick=async()=>{
   const {mark,caption,stats,badge}=snapshot;
   share.disabled=true;
   const withLink=window.hasPro();
   status.textContent=withLink?'Preparing score and routine link…':'Preparing score image…';
   window.scoreShareDone=(ok,linked=true)=>{
    share.disabled=false;
    status.textContent=!ok?'Could not share this score. Please try again.':linked||!withLink?'':'Link unavailable. Sharing the score image only.';
   };
   try{
    const png=await scoreImage(name,mark,caption,stats,badge);
    let routine=null;
    if(withLink)try{routine=doc.defaultView.routinePayload({...s.plan,name,id:s.plan.id||'auto-'+id});}catch{}
    if(!window.webkit?.messageHandlers?.songs)throw Error();
    window.routineNative('scoreShare',{png,routine});
   }catch{window.scoreShareDone(false);}
  };
  done.onclick=()=>d.close();d.onclose=()=>d.remove();
  refresh();d.showModal();
 }
 function card(root,plan){
  const a=sessions(plan);
  if(!window.hasPro()&&history().some(h=>h.key===key(plan)&&!window.practiceAccess.visible(h.id))){
   const more=add(root,'button','View older scores · Pro');
   more.onclick=()=>window.practiceAccess.restrict('history',()=>root.ownerDocument.defaultView.dispatchEvent(new Event('practice-restored')));
  }
  if(!a.length)return;
  const last=a[0],same=a.filter(h=>h.items.every((r,i)=>r.setting===last.items[i]?.setting));
  const unit=last.performance===null?'% complete':'/100';
  const trend=same.slice(0,10).reverse().map(h=>'▁▂▃▄▅▆▇█'[Math.round(h.score*.07)]).join('');
  const line=add(root,'div','Last '+last.score+unit+' · Best '+Math.max(...same.map(h=>h.score))+' · '+a.length+' sessions');
  line.classList.add('mr-score');
  line.style.cssText='color:#99dfce;font-size:14px;margin:6px 0';
  if(same.length>1)add(line,'span','  '+trend+'  '+(last.score>same[1].score?'↑':last.score<same[1].score?'↓':'→'));
 }
 return {record,leave,summary,card,calculate,rows};
})();
