// Each install owns one row per practice day. Copies from other installs are read-only.
// Store daily totals and bounded scores only, never recordings or song names.
(()=>{
 const levels=['Beginner','Guitar Explorer','Chord Player','Rhythm Player','Rising Guitarist','Skilled Guitarist','Lead Guitarist','Guitar Hero','Virtuoso','Guitar Master'];
 const achievements={song:'First full song',week:'7-day streak',clean:'Perfect chord',speed:'60 changes / min',keys:'All 12 keys',hours:'100 hours'};
 const floors=[0,250,750,1500,3000,6000,10000,20000,35000,50000];
 const skills={
  clean:['Chord accuracy',25,'Chord Clean Check'],
  changes:['Chord changes',20,'1 Minute Changes'],
  rhythm:['Rhythm & timing',20,'Strumming Timing'],
  scales:['Scale accuracy',15,'Follow notes with the mic on'],
  match:['Song performance',20,'Song chord match']
 };
 const awards={intro:20,clean:10,changes:10,bar:10,scales:10,song:20,routine:30};
 const day=date=>Date.UTC(date.getFullYear(),date.getMonth(),date.getDate())/86400000;
 const fresh=()=>({days:{},xp:0,seconds:0,keys:[],badges:{},scores:{},best:{}});
 function streak(data,today){
  let end=data.days[today]?.active?today:today-1,n=0;
  while(data.days[end-n]?.active)n++;
  return n;
 }
 function record(data,today,{seconds=0,kind,score,setting,summary,measuredOnly=false}){
  const row=data.days[today]??={xp:0,seconds:0,rounds:0};
  let xp=measuredOnly?0:awards[kind]||0;
  if(summary){
   row.rounds+=summary.rounds;
   xp+=summary.points;
   if(summary.song)data.badges.song=true;
   for(const key of summary.keys)if(!data.keys.includes(key))data.keys.push(key);
   if(data.keys.length>=12)data.badges.keys=true;
   if(summary.skills)row.skills={...row.skills,...summary.skills};
  }
  if(!summary&&xp)row.rounds++;
  const before=Math.floor(data.seconds/300);
  data.seconds+=seconds;row.seconds+=seconds;
  xp+=10*(Math.floor(data.seconds/300)-before);
  if(data.seconds>=360000)data.badges.hours=true;
  if(kind==='scales'&&setting!=null){
   if(!data.keys.includes(setting))data.keys.push(setting);
   if(data.keys.length>=12)data.badges.keys=true;
  }
  if(kind==='song')data.badges.song=true;
  const category=kind==='bar'||kind==='strum'?'rhythm':kind;
  if(skills[category]&&Number.isFinite(score)){
   const value=Math.min(100,Math.max(0,score));
   if(kind==='changes'&&value===100)data.badges.speed=true;
   if(kind==='clean'&&value===100)data.badges.clean=true;
   const samples=data.scores[category]??=[];
   samples.unshift(value);samples.length=Math.min(11,samples.length);
   if(data.best[kind]!=null&&value>data.best[kind])xp+=15;
   data.best[kind]=Math.max(value,data.best[kind]??0);
   (row.skills??={})[category]=Math.round(average(samples));
  }
  if(!row.active&&(row.seconds>=60||row.rounds||row.skills)){
   row.active=true;
   const count=streak(data,today);
   if(count===3)xp+=30;
   if(count===7){xp+=100;data.badges.week=true;}
  }
  row.xp+=xp;data.xp+=xp;
 }
 function average(values){
  const list=values.slice(0,10);
  return list.reduce((sum,v,i)=>sum+v*(list.length-i),0)/(list.length*(list.length+1)/2);
 }
 function rating(data){
  let sum=0,total=0;
  const rows=Object.entries(skills).map(([id,[name,weight,exercise]])=>{
   const a=data.scores[id]||[],value=a.length?average(a):null;
   if(value!==null){sum+=value*weight;total+=weight;}
   return {id,name,exercise,value:value===null?null:Math.round(value),count:Math.min(10,a.length),
    delta:a.length>1?Math.round(value)-Math.round(average(a.slice(1))):null};
  });
  return {rows,overall:total?Math.round(sum/total):null};
 }
 // Count natural playback only. Seeking or repeating a short loop cannot finish a song.
 // Scores are end-of-day ratings. A day without a measurement is not a zero.
 function series(days,now,span,metric){
  return Array.from({length:span},(_,i)=>{
   const d=days[now-span+1+i];
   if(metric==='minutes')return (d?.seconds||0)/60;
   if(metric==='xp')return d?.xp||0;
   return d?.skills?.[metric]??null;
  });
 }
 function personalPlan(rows,minutes){
  if(![10,15,30].includes(minutes))return null;
  const focus=rows.filter(r=>r.value!==null).sort((a,b)=>a.value-b.value).slice(0,2);
  if(!focus.length)return null;
  const [first,second]=focus;
  const names={warmup:'Warm up',clean:'Chord Clean Check',changes:'1 Minute Changes',strum:'Strumming timing',
   bar:'Change After a Bar',scales:'Scales',find:'Find the Notes',match:'Song chord match',song:'Play a song',rest:'Recovery break'};
  const drills={changes:['changes','bar'],clean:['clean','changes'],rhythm:['strum','bar'],scales:['scales','find'],match:['match','song']};
  const steps=[];
  const add=(kind,min)=>steps.push({kind,seconds:min*60,title:names[kind]});
  const [warm,main,support,apply]=minutes===10?[1,4,3,2]:minutes===15?[1,6,4,4]:[2,12,8,7];
  add('warmup',warm);
  const [primary,related]=drills[first.id];
  const secondary=second?drills[second.id][0]:first.id==='match'?'changes':related;
  // Split longer practice into two passes with a recovery break.
  const passes=minutes===30?2:1;
  for(let i=0;i<passes;i++){
   if(i)add('rest',1);
   add(primary,main/passes);
   add(secondary,support/passes);
  }
  add(related===secondary?'song':related,apply);
  return {name:first.name+' practice',steps,focus};
 }
 function songTracker(emit){
  let last=null,covered=0,furthest=0;
  const matches=new Map();
  function finishMatch(){
   if(matches.size)emit({kind:'match',score:100*[...matches.values()].filter(Boolean).length/matches.size});
   matches.clear();
  }
  function discard(){
   matches.clear();last=null;covered=furthest=0;
  }
  function reset(){
   finishMatch();discard();
  }
  function clock(position,playing,length){
   if(!(length>0))return;
   if(last!==null){
    const delta=position-last;
    if(delta>0&&delta<1.5){
     covered+=Math.max(0,position-Math.max(last,furthest));
     furthest=Math.max(position,furthest);
    }
    if(!playing){
     finishMatch();
     if(furthest>=length-Math.min(.6,length*.05)&&covered>=length*.9){
      emit({kind:'song'});reset();
     }
    }
   }
   if(playing&&position<.3&&furthest>length*.95)reset();
   last=playing?position:null;
  }
  return {clock,reset,discard,finishMatch,match:(index,ok)=>matches.set(index,ok||matches.get(index)||false)};
 }
 // Keep completion XP separate. Time, streak and personal-best bonuses are
 // recalculated in calendar order, even when an older offline day arrives.
 const storage='guitar.progress.days.v2';
 const kinds=['clean','changes','strum','bar','scales','match'];
 const blank=()=>({seconds:0,rounds:0,points:0,keys:[],song:false,samples:[]});
 const integer=(x,max)=>Number.isSafeInteger(x)&&x>=0&&x<=max;
 function valid(id,b){
  if(b?.epoch!==undefined&&!integer(b.epoch,Date.now()+86400000))return false;
  if(id==='reset')return b?.epoch>0&&Object.keys(b).length===1;
  if(!/^[a-f0-9]{32}:[0-9]{1,6}$/.test(id)||!b||typeof b!=='object')return false;
  if(!Number.isFinite(b.seconds)||b.seconds<0||b.seconds>100000||!integer(b.points,1e7)||!integer(b.rounds,1e6)||typeof b.song!=='boolean')return false;
  if(!Array.isArray(b.keys)||b.keys.length>12||!b.keys.every(k=>typeof k==='string'&&/^(?:[0-9]|1[01])$/.test(k)))return false;
  if(b.skills&&(typeof b.skills!=='object'||Array.isArray(b.skills)))return false;
  if(b.skills&&Object.entries(b.skills).some(([k,v])=>!Object.hasOwn(skills,k)||!integer(v,100)))return false;
  if(b.best&&(typeof b.best!=='object'||Array.isArray(b.best)))return false;
  if(b.best&&Object.entries(b.best).some(([k,v])=>!kinds.includes(k)||!Number.isFinite(v)||v<0||v>100))return false;
  return Array.isArray(b.samples)&&b.samples.every(a=>Array.isArray(a)&&a.length===3&&integer(a[0],8640000000000000)&&kinds.includes(a[1])&&Number.isFinite(a[2])&&a[2]>=0&&a[2]<=100);
 }
 function append(b,{seconds=0,kind,setting,score},time){
  b.seconds+=seconds;
  if(awards[kind]){b.points+=awards[kind];b.rounds++;}
  if(kind==='song')b.song=true;
  if(kind==='scales'&&setting!=null&&!b.keys.includes(String(setting)))b.keys.push(String(setting));
  if(!kinds.includes(kind)||!Number.isFinite(score))return;
  b.samples.push([time,kind,Math.max(0,Math.min(100,score))]);
  // Older attempts only matter if they could have set a personal best.
  if(b.samples.length>11){
   const recent=b.samples.filter(a=>a[1]===kind).slice(-11);
   let high=-1;
   b.samples=b.samples.filter(a=>{
    if(a[1]!==kind)return true;
    if(a[2]>high){high=a[2];return true;}
    return recent.includes(a);
   });
  }
 }
 function combine(book){
  const data=fresh(),days=new Map();
  for(const id of Object.keys(book).sort()){
   const b=book[id];
   if(id==='reset'||!valid(id,b)||(b.epoch||0)!==(book.reset?.epoch||0))continue;
   const date=Number(id.split(':')[1]);
   if(!days.has(date))days.set(date,[]);
   days.get(date).push(b);
  }
  for(const date of [...days.keys()].sort((a,b)=>a-b)){
   const samples=[];
   for(const b of days.get(date)){
    record(data,date,{seconds:b.seconds,summary:b});
    for(const [kind,value] of Object.entries(b.best||{})){
     data.best[kind]=Math.max(data.best[kind]??0,value);
     if(kind==='clean'&&value===100)data.badges.clean=true;
     if(kind==='changes'&&value===100)data.badges.speed=true;
    }
    for(const sample of b.samples)samples.push(sample);
   }
   for(const [time,kind,score] of samples.sort((a,b)=>a[0]-b[0])){
    if(time===0){
     // Legacy scores already contributed their personal bests and daily ratings.
     const skill=kind==='strum'?'rhythm':kind;
     const recent=data.scores[skill]??=[];
     recent.unshift(score);recent.length=Math.min(11,recent.length);
    }else record(data,date,{kind,score,measuredOnly:true});
   }
  }
  return data;
 }
 // Pre-sync previews retained only daily totals and the latest scores.
 // Preserve earned exercise and best XP, removing derived daily bonuses.
 function migrate(old,writer){
  const book={};
  let seconds=0,last;
  for(const [date,row] of Object.entries(old.days)){
   const d=Number(date),days=streak(old,d),before=Math.floor(seconds/300);
   seconds+=row.seconds;
   const bonus=10*(Math.floor(seconds/300)-before)+(row.active?(days===3?30:days===7?100:0):0);
   last=book[writer+':'+date]={...blank(),seconds:row.seconds,rounds:row.rounds,points:Math.max(0,row.xp-bonus),skills:row.skills};
  }
  if(last){
   last.keys=old.keys.map(String);last.song=!!old.badges.song;last.best=old.best;
   for(const [skill,values] of Object.entries(old.scores)){
    const kind=skill==='rhythm'?'strum':skill;
    for(const value of values.slice().reverse())last.samples.push([0,kind,value]);
   }
  }
  return book;
 }
 if(typeof module!=='undefined'&&module.exports){
  module.exports={series,personalPlan,fresh,day,record,streak,rating,songTracker,blank,valid,append,combine,migrate};return;
 }
 const $=id=>document.getElementById(id);
 const today=()=>day(new Date());
 let book={},data=fresh(),failed=false,dirty=false,lastDay=today(),lastSave=0;
 let writer=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
 try{
  const previousWriter=localStorage.getItem('guitar.progress.writer');
  if(previousWriter && !localStorage.getItem('guitar.firstMinute'))localStorage.setItem('guitar.firstMinute','done');
  writer=previousWriter||writer;
  localStorage.setItem('guitar.progress.writer',writer);
  const saved=localStorage.getItem(storage);
  if(saved)book=JSON.parse(saved);
  else{
   const old=JSON.parse(localStorage.getItem('guitar.progress.v1'));
   if(old){book=migrate(old,writer);dirty=true;save();}
  }
  data=combine(book);
 }catch{failed=true;}
 function save(){
  if(!dirty)return;
  try{localStorage.setItem(storage,JSON.stringify(book));dirty=false;failed=false;lastSave=Date.now();}
  catch{failed=true;}
 }
 // Only local practice events enqueue rewards. Rebuilding synced history never does.
 const pending={level:0,badges:[]};
 let timer=0,showing=false;
 function schedule(){
  if(showing||timer||(!pending.level&&!pending.badges.length))return;
  timer=setTimeout(()=>{
   timer=0;
   if(document.hidden||running)return;
   const session=window.GuitarRoutineSession?.read();
   if((session?.active&&!session.complete&&session.deadline>Date.now()&&$('homeMenu').hidden)||
      document.querySelector('dialog[open]')||document.querySelector('#exerciseHost iframe')?.contentDocument?.querySelector('dialog[open]')){
    schedule();return;
   }
   if(pending.level){
    const n=pending.level;pending.level=0;
    celebrate(n,data.xp);
   }else notifyBadge(pending.badges.shift());
  },650);
 }
 function shield(parent,n){
  const badge=row(parent,'span',String(n),'pg-shield');
  badge.style.background=['#8de4ca','#78dcec','#90c6ff','#a9afff','#c6a2ff','#f2aaed','#ff9c9c','#ffae75','#ffd676','#fff1ad'][n-1];
  badge.setAttribute('aria-hidden','true');
  return badge;
 }
 function celebrate(n,xp){
  showing=true;
  const dialog=row(document.body,'dialog','','pg-win');
  dialog.setAttribute('aria-labelledby','pg-win-title');
  const card=row(dialog,'div','','pg-win-card');
  const sparks=row(card,'div','','pg-sparks');
  sparks.setAttribute('aria-hidden','true');
  for(let i=0;i<18;i++){
   const piece=row(sparks,'i','');
   piece.style.cssText='left:'+(4+(i*37)%92)+'%;top:'+(6+(i*23)%40)+'%;--angle:'+i*53+'deg;animation-delay:'+(i%6)*55+'ms';
  }
  row(card,'div','Level up!','pg-kicker');
  const medal=row(card,'div','','pg-medal');
  shield(medal,n);
  row(card,'h2','Level '+n+' · '+levels[n-1]).id='pg-win-title';
  const format=v=>v.toLocaleString(document.documentElement?.lang || 'en-US');
  row(card,'p','You’ve earned '+format(xp)+' XP.');
  if(n<levels.length){
   const next=row(card,'div','','pg-next');
   row(next,'span','Next level');
   row(next,'strong',levels[n]+' · '+format(floors[n])+' XP');
  }else row(card,'strong','You’ve reached the highest level!');
  row(card,'button','Share','pg-win-share').onclick=()=>shareProgress('level');
  const done=row(card,'button','Continue');
  done.type='button';done.autofocus=true;
  done.onclick=()=>dialog.close();
  dialog.onclose=()=>{dialog.remove();showing=false;schedule();};
  dialog.showModal();
  // Reuse the app's playback context. If sound is blocked the visual still works.
  if(typeof audio==='function')audio().then(()=>{
   if(!dialog.open||document.hidden||running)return;
   sound(880,ctx.currentTime,.22,.055);
   sound(1320,ctx.currentTime+.085,.36,.035);
  }).catch(()=>{});
 }
 function notifyBadge(key){
  showing=true;
  const toast=row(document.body,'div','','pg-earned');
  toast.setAttribute('role','status');
  const medal=row(toast,'span','','pg-ribbon');
  medal.setAttribute('aria-hidden','true');
  icon(medal,key);
  const label=row(toast,'div','');
  row(label,'small','Achievement unlocked');
  row(label,'strong',achievements[key]);
  const dismiss=()=>{toast.remove();showing=false;schedule();};
  const hide=setTimeout(dismiss,3400);
  row(toast,'button','Share').onclick=()=>{clearTimeout(hide);dismiss();shareProgress(key);};
 }
 function log(event){
  if(event.kind==='changes'||event.kind==='clean')window.firstMinute?.completedStep(event.kind);
  const before=data.xp,owned=Object.keys(data.badges);
  const date=today(),id=writer+':'+date;
  const bucket=book[id]??=blank();
  if(book.reset)bucket.epoch=book.reset.epoch;
  append(bucket,event,Date.now());
  record(data,date,event);dirty=true;
  const unlocked=floors.findLastIndex(x=>x>before&&x<=data.xp);
  if(unlocked>0)pending.level=unlocked+1;
  for(const key of Object.keys(data.badges)){
   if(!owned.includes(key)&&achievements[key]&&!pending.badges.includes(key))pending.badges.push(key);
  }
  schedule();
  if(event.kind||Date.now()-lastSave>=10000)save();
 }
 window.addEventListener('practice-restored',e=>{
  if(!e.detail?.has?.(storage))return;
  const restored=JSON.parse(localStorage.getItem(storage));
  if(restored.reset?.epoch!==book.reset?.epoch)clearSession();
  book=restored;
  data=combine(book);render();
 });
 const song=songTracker(log);
 let running=false,alongKey=null,alongTime=0,previous=performance.now();
 function tick(){
  const now=performance.now(),seconds=(now-previous)/1000;previous=now;
  const session=window.GuitarRoutineSession?.read();
  const timed=session?.active&&session.deadline>Date.now()&&session.plan.steps[session.index].kind!=='rest'&&$('homeMenu').hidden;
  if(!document.hidden&&seconds>0&&seconds<3&&(running||timed)){
   log({seconds});
   if(alongKey!==null&&(alongTime+=seconds)>=60){
    log({kind:'scales',setting:alongKey});alongTime=0;
   }
  }
  if(lastDay!==today()){lastDay=today();render();}
 }
 function activity(on,key=null){
  if(on===running&&key===alongKey)return;
  tick();running=on;
  if(key!==alongKey)alongTime=0;
  alongKey=key;
  if(!on){save();schedule();}
 }
 setInterval(tick,1000);
 document.addEventListener('visibilitychange',()=>{previous=performance.now();if(document.hidden)save();else{render();schedule();}});
 window.addEventListener('pagehide',save);
 window.addEventListener('plan-changed',render);
 window.GuitarProgress={rank(){
  const i=floors.findLastIndex(n=>data.xp>=n);
  return {title:'Level '+(i+1)+' · '+levels[i],xp:data.xp,base:floors[i],next:floors[i+1]};
 },log,activity,song,storage,valid,flush:()=>{save();return !dirty;}};
 const panel=$('progressPanel'),entry=$('progressEntry');
 function clearSession(){
  pending.level=0;pending.badges.length=0;
  clearTimeout(timer);timer=0;
  song.discard();alongTime=0;previous=performance.now();limit=14;
  document.querySelector('.pg-earned')?.remove();
 }
 const resetDialog=$('progressReset'),resetStatus=$('progressResetStatus');
 $('openProgressReset').onclick=()=>{
  resetStatus.hidden=true;
  $('progressResetError').hidden=true;
  resetDialog.showModal();
 };
 $('cancelProgressReset').onclick=()=>resetDialog.close();
 $('confirmProgressReset').onclick=()=>{
  // Persist the reset boundary even when offline or a sync is in flight.
  const next={reset:{epoch:Math.max(Date.now(),(book.reset?.epoch||0)+1)}};
  try{localStorage.setItem(storage,JSON.stringify(next));}
  catch{$('progressResetError').hidden=false;return;}
  book=next;data=fresh();dirty=failed=false;lastSave=Date.now();
  clearSession();render();resetDialog.close();
  resetStatus.textContent='Progress reset. You’re back at Level 1.';
  resetStatus.hidden=false;
  window.cloudPractice?.sync(true);
 };
 const fmt=s=>s>=60?Math.floor(s/60)+' min':Math.floor(s)+' sec';
 const row=(parent,tag,text,cls='')=>{
  const node=document.createElement(tag);node.className=cls;node.textContent=text;parent.append(node);return node;
 };
 const body=$('progressDetails'),hero=$('progressHero');
 const tabs=document.createElement('nav');
 tabs.setAttribute('aria-label','Progress views');
 hero.before(tabs);
 body.setAttribute('role','region');
 let view=0,limit=14;
 for(const [i,title] of ['Overview','Skills','History','How XP works'].entries()){
  const button=row(tabs,'button',title);
  button.type='button';button.setAttribute('aria-controls',body.id);
  button.onclick=()=>select(i);
 }
 let span=7,metric='minutes',minutes=15,planning=false,pendingPlan=null;
 window.GuitarProgress.takePlan=()=>{
  const draft=pendingPlan;pendingPlan=null;
  return window.hasPro?.()?draft:null;
 };
 function choices(parent,label,options,current,suffix,choose){
  const group=row(parent,'div','','pg-options');
  group.setAttribute('role','group');group.setAttribute('aria-label',label);
  for(const n of options){
   const b=row(group,'button',n+suffix);
   b.setAttribute('aria-pressed',String(n===current));
   b.onclick=()=>{if(window.hasPro?.())choose(n);};
  }
 }
 function editPracticePlan(plan){
  const translate=key=>window.GuitarI18n?.text(key)||key;
  const name=plan.focus.length
   ?translate('Practice plan')+' · '+plan.focus.map(r=>translate(r.name)).join(' / ')
   :translate('Balanced practice');
  pendingPlan={name:name.slice(0,70),starter:!plan.focus.length,steps:plan.steps.map(({kind,seconds})=>({kind,seconds}))};
  if(panel.open)panel.close();
  window.practiceGo('/routines.html?mine=1&personal=1');
 }
 function planView(rows){
  const plan=personalPlan(rows,minutes);
  if(!plan){planning=false;return render();}
  const card=row(body,'div','','pg-feature');
  const head=row(card,'div','','pg-line');
  row(head,'strong','Your practice plan');
  row(head,'span','PRO','pg-label');
  row(card,'p',plan.focus.length===1?'Based on your first assessed skill.':'More time for your two lowest-rated skills.');
  for(const r of plan.focus){
   const line=row(card,'div','','pg-line pg-focus');
   row(line,'span',r.name);row(line,'b',r.value+' / 100');
  }
  choices(card,'Plan duration',[10,15,30],minutes,' min',n=>{minutes=n;render();});
  plan.steps.forEach((s,i)=>{
   const line=row(card,'div','','pg-line pg-drill');
   row(line,'small',String(i+1).padStart(2,'0'));row(line,'span',s.title);
   row(line,'b',s.seconds/60+' min');
  });
  const edit=row(card,'button','Edit & save routine','pg-action');
  edit.onclick=()=>{
   if(!window.hasPro?.())return render();
   editPracticePlan(plan);
  };
  row(body,'button','Back to skills','pg-back').onclick=()=>select(1);
 }
 function chart(now){
  const card=row(body,'div','','pg-feature');
  const head=row(card,'div','','pg-line');
  const picker=row(head,'select','','pg-metric');
  picker.setAttribute('aria-label','Chart metric');
  for(const [id,label] of [['minutes','Practice time'],['xp','XP earned'],...Object.entries(skills).map(([id,s])=>[id,s[0]])]){
   row(picker,'option',label).value=id;
  }
  picker.value=metric;
  picker.onchange=()=>{metric=picker.value;render();};
  row(head,'span','PRO','pg-label');
  choices(card,'Chart period',[7,30,90],span,' days',n=>{span=n;render();});
  const values=series(data.days,now,span,metric),rated=values.filter(v=>v!==null);
  const score=Object.hasOwn(skills,metric),total=rated.reduce((a,b)=>a+b,0);
  if(!rated.length||(!score&&!total)){
   row(card,'p',score?'No scores for this skill in this period.':'No activity in this period yet.');return;
  }
  const diff=rated.at(-1)-rated[0],summary=row(card,'div','','pg-line pg-total');
  row(summary,'strong',score?rated.at(-1)+' / 100':metric==='minutes'?fmt(Math.max(1,Math.round(total*60))):total+' XP');
  const days=values.filter(v=>v>0).length;
  row(summary,'span',score?(rated.length===1?'First score':(diff>0?'+':'')+diff+' pts since first score'):days+' day'+(days===1?'':'s'));
  const svg=(parent,tag,attrs)=>{
   const el=document.createElementNS('http://www.w3.org/2000/svg',tag);
   for(const [k,v] of Object.entries(attrs))el.setAttribute(k,v);
   parent.append(el);return el;
  };
  const max=score?100:Math.max(2,Math.ceil(Math.max(...rated)/2)*2);
  const graph=svg(card,'svg',{viewBox:'0 0 320 116',role:'img','aria-label':score?'Daily scores from '+rated[0]+' to '+rated.at(-1):'Daily totals, peak '+Number(Math.max(...rated).toFixed(1))+' '+metric});
  for(const n of [0,.5,1]){
   const y=104-n*96;
   svg(graph,'line',{x1:30,y1:y,x2:318,y2:y,stroke:'#3a5368','stroke-dasharray':n?'3 4':'none'});
   svg(graph,'text',{x:25,y:y+4,fill:'#aac3d8','font-size':11,'text-anchor':'end'}).textContent=max*n;
  }
  const stride=288/span,points=[];
  values.forEach((v,i)=>{
   if(v===null)return;
   const x=30+(i+.5)*stride,h=v/max*96;
   if(score)points.push([x,104-h]);
   else if(v>0)svg(graph,'rect',{x:x-stride*.36,y:104-Math.max(1,h),width:stride*.72,height:Math.max(1,h),rx:Math.min(4,stride*.24),fill:i===span-1?'#ffdc8a':'#82dec5'});
  });
  if(score){
   svg(graph,'polyline',{points:points.map(p=>p.join(',')).join(' '),stroke:'#85e3ca','stroke-width':2.5,fill:'none'});
   points.forEach(([cx,cy],i)=>svg(graph,'circle',{cx,cy,r:i===points.length-1?4:span===90?1.6:3,fill:i===points.length-1?'#ffdc8a':'#85e3ca'}));
  }
  const dates=row(card,'div','','pg-line pg-dates');
  const format=new Intl.DateTimeFormat(document.documentElement?.lang || undefined,{day:'numeric',month:'short',timeZone:'UTC'});
  for(const ago of [span-1,Math.floor((span-1)/2),0])row(dates,'span',ago?format.format((now-ago)*86400000):'Today');
 }
 function select(i){
  planning=false;
  view=i;limit=14;
  for(const [j,b] of [...tabs.children].entries())b.setAttribute('aria-pressed',String(i===j));
  body.setAttribute('aria-label',tabs.children[i].textContent);
  hero.hidden=i!==0;
  render();body.scrollTop=0;
 }
 const art={
  song:'M9 17V5l11-2v12M9 18a3 3 0 1 1-6 0 3 3 0 1 1 6 0M20 16a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  week:'M12 22C3 22 1 13 7 7l1 5Q14 7 12 2C24 10 22 22 12 22ZM12 21Q7 20 13 13Q18 20 12 21Z',
  clean:'M4 3v18M12 3v18M20 3v18M2 8h20M2 16h20M12 10a2 2 0 1 1 0 4 2 2 0 1 1 0-4',
  speed:'M3 18a10 10 0 1 1 18 0M12 14l5-6M5 12h1M12 5v1M18 12h1M5 20h14',
  keys:'M2 19h5v-5h5V9h5V4h5M12 19h10',
  hours:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2',
  routine:'M9 6h12M9 12h12M9 18h12M2 5l2 2 3-4M2 11l2 2 3-4M2 17l2 2 3-4',
  best:'M6 3h12v6a6 6 0 0 1-12 0ZM6 5H2q0 7 5 7M18 5h4q0 7-5 7M12 15v5M7 21h10'
 };
 function icon(parent,key){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
  const path=document.createElementNS(svg.namespaceURI,'path');
  path.setAttribute('d',art[key]);svg.append(path);parent.append(svg);
 }
 function guide(){
  for(const [title,items] of [
   ['Practice rewards',[
    ['hours','Every 5 minutes of practice',10],
    ['clean','Complete a Chord Clean Check',10],
    ['speed','Finish a chord change drill',10],
    ['keys','Play a scale or play along for 1 min',10],
    ['song','Finish a song',20],
    ['routine','Complete a routine',30]]],
   ['Bonuses',[
    ['best','Beat your personal best',15],
    ['week','Reach a 3-day streak',30],
    ['week','Reach a 7-day streak',100]]]
  ]){
   row(body,'h3',title);
   const list=row(body,'div','','pg-rewards');
   for(const [key,label,xp] of items){
    const item=row(list,'div','');
    icon(item,key);row(item,'span',label);row(item,'b','+'+xp+' XP');
   }
  }
 }
 function shareProgress(milestone){
  const now=today(),level=floors.findLastIndex(x=>data.xp>=x)+1;
  window.progressCards.open({
   level:'Level '+level+' · '+levels[level-1],xp:data.xp,streak:streak(data,now),
   milestones:{level:level>1?'Level up!':'Level 1',...Object.fromEntries(Object.keys(data.badges).filter(k=>data.badges[k]&&achievements[k]).map(k=>[k,achievements[k]]))},
   ...rating(data),days:Array.from({length:30},(_,i)=>data.days[now-29+i]||{})
  },milestone);
 }
 window.progressCards?.mount($('progressTitle'),()=>shareProgress());
 function render(){
  const now=today(),level=floors.findLastIndex(n=>data.xp>=n),next=floors[level+1];
  const firstDay=['he','ar'].includes(document.documentElement?.lang)?0:1;
  const weekStart=now-(new Date().getDay()-firstDay+7)%7;
  const weekdays=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  const week=Array.from({length:7},(_,i)=>data.days[weekStart+i]);
  const goal=week.filter(d=>d?.active).length;
  const count=streak(data,now),{overall,rows}=rating(data);
  const points=data.xp.toLocaleString(document.documentElement?.lang || 'en-US')+(next?' / '+next.toLocaleString(document.documentElement?.lang || 'en-US'):'')+' XP';
  const title='Level '+(level+1)+' · '+levels[level];
  const percent=next?(data.xp-floors[level])/(next-floors[level])*100:100;
  const score=overall===null?'Unrated':overall+' / 100';
  const stats=[['Today',fmt(data.days[now]?.seconds||0)],['Weekly goal',goal+' / 5 days'],['Playing score',score]];
  for(const root of [entry,$('progressHero')]){
   root.replaceChildren();
   const line=row(root,'span','','pg-line');
   row(line,'strong',root===entry?'My Progress':'Level '+(level+1),'pg-name');
   row(line,'span',count+'-day streak','pg-streak');
   const meta=row(root,'span','','pg-line');
   const rank=row(meta,'span','','pg-rank');
   shield(rank,level+1);
   row(rank,'b',root===entry?title:levels[level]);
   row(meta,'span',points,'pg-xp');
   const bar=row(root,'span','','pg-bar');
   row(bar,'span','').style.width=percent+'%';
   const grid=row(root,'span','','pg-stats');
   for(const [label,value] of stats){
    const cell=row(grid,'span','');row(cell,'small',label);row(cell,'b',value);
   }
  }
  if(!panel.open)return;
  const pro=window.hasPro?.();body.replaceChildren();
  if(view===3)return guide();
  if(view===0){
   if(failed)row(body,'p','Could not save progress. Check device storage.');
   row(body,'h3','This week');
   const calendar=row(body,'div','','pg-week');
   week.forEach((item,i)=>{
    const cell=row(calendar,'span',weekdays[(firstDay+i)%7],weekStart+i===now?'pg-now':'');
    row(cell,'b',item?.active?'✓':'·',item?.active?'pg-hit':'');
   });
   row(body,'p','Practice for a minute or finish a scored attempt to mark a day. Aim for five days each week.');
   row(body,'h3','Achievements · '+Object.keys(data.badges).length+' / 6');
   const badges=row(body,'div','','pg-badges');
   for(const [key,label] of Object.entries(achievements)){
    const won=data.badges[key],cell=row(badges,'div','',won?'pg-won':'');
    icon(cell,key);if(won)row(cell,'b','✓');row(cell,'span',label);
   }
   return;
  }
  if(view===1){
   if(pro&&planning)return planView(rows);
   const assessed=rows.filter(r=>r.value!==null).length;
   const coverage=row(body,'div','','pg-coverage');
   const heading=row(coverage,'div','','pg-line');
   row(heading,'strong','Playing score');
   row(heading,'b',score);
   const summary=row(coverage,'div','','pg-line');
   row(summary,'span','Skill coverage');
   row(summary,'span',assessed+' of '+rows.length+' assessed');
   const meter=row(coverage,'div','','pg-segments');
   meter.setAttribute('aria-hidden','true');
   rows.forEach((_,i)=>row(meter,'span','',i<assessed?'pg-assessed':''));

   const toggle=row(heading,'button','?','pg-help-toggle');
   toggle.type='button';
   toggle.setAttribute('aria-label','How scoring works');
   toggle.setAttribute('aria-controls','pgScoreHelp');
   toggle.setAttribute('aria-expanded','false');
   const help=row(coverage,'div','','pg-score-help');
   help.id='pgScoreHelp';help.hidden=true;
   toggle.onclick=()=>{
    help.hidden=!help.hidden;
    toggle.setAttribute('aria-expanded',String(!help.hidden));
   };
   row(help,'p','Your score uses up to 10 recent attempts per skill. Newer attempts count more. Unrated skills are excluded.');
   row(help,'p','Score weights · Chords 25%, changes 20%, rhythm 20%, scales 15%, songs 20%.');
   for(const {name,value,count,delta} of rows){
    const line=row(body,'div','','pg-line pg-skill');
    row(line,'span',name);
    row(line,'b',value===null?'Unrated':value+' / 100'+(pro&&delta?'  '+(delta>0?'↑ ':'↓ ')+Math.abs(delta):''),value===null?'pg-muted':'');
    if(value!==null){
     const bar=row(body,'div','','pg-bar');row(bar,'span','').style.width=value+'%';
     if(pro)row(body,'small',count+' measured attempt'+(count===1?'':'s'));
    }
   }
   if(pro){
    const focus=rows.filter(r=>r.value!==null).sort((a,b)=>a.value-b.value)[0];
    const tip=row(body,'aside','','pg-pro-tip');
    row(tip,'h3','Pro tip');
    row(tip,'p',focus?'Work on '+focus.name.toLowerCase()+' with '+focus.exercise+'. Try to beat '+focus.value+' / 100.':'Start with Chord Clean Check to get your first score.');
    if(focus)row(tip,'button','Build my practice plan','pg-action').onclick=()=>{
     if(!window.hasPro?.())return render();
     planning=true;render();body.scrollTop=0;
    };
   }else{
    const upgrade=row(body,'button','Unlock trends & practice plans · Pro','pg-upgrade');
    upgrade.onclick=()=>window.practiceAccess.restrict('progress',render);
   }
   return;
  }
  if(pro)chart(now);
  else row(body,'button','Unlock progress charts · Pro','pg-upgrade').onclick=()=>window.practiceAccess.restrict('progress',render);
  row(body,'h3',pro?'Practice history':'Last 7 days');
  const dates=Object.keys(data.days).map(Number).filter(d=>pro||d>=now-6).sort((a,b)=>b-a);
  if(!dates.length)row(body,'p','Your first practice will appear here.');
  const format=new Intl.DateTimeFormat(document.documentElement?.lang || undefined,{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
  for(const date of dates.slice(0,limit)){
   const d=data.days[date],line=row(body,'div','','pg-line pg-day');
   row(line,'span',date===now?'Today':format.format(date*86400000));
   row(line,'span',fmt(d.seconds));row(line,'b','+'+d.xp+' XP');
   if(pro&&d.skills)row(body,'small',Object.entries(d.skills).map(([k,v])=>skills[k][0]+' '+v).join(' · '));
  }
  if(dates.length>limit){
   const more=row(body,'button','Show older days','pg-more');
   more.onclick=()=>{limit+=14;render();};
  }
  row(body,'p','Connect the same private folder in Settings to sync My Progress across devices.');
 }
 $('globalSettings').onclose=()=>{resetStatus.hidden=true;};
 window.GuitarProgress.openPlan=function openPlan(){
  if(!window.hasPro?.())return window.practiceAccess.restrict('progress',openPlan);
  window.cloudPractice?.sync(true);
  // The creation menu opens a draft directly, even before the first assessment.
  const plan=personalPlan(rating(data).rows,15);
  editPracticePlan(plan||{focus:[],steps:[
   {kind:'warmup',seconds:60},{kind:'clean',seconds:180},
   {kind:'changes',seconds:180},{kind:'strum',seconds:240},{kind:'scales',seconds:240}
  ]});
 };
 entry.onclick=()=>{window.cloudPractice?.sync(true);panel.showModal();select(0);};
 window.addEventListener('plan-changed',()=>{if(panel.open)render();});
 new MutationObserver(()=>{if(!$('homeMenu').hidden){save();render();}}).observe($('homeMenu'),{attributes:true,attributeFilter:['hidden']});
 render();
})();
