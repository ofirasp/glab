// The bookmark and calibration stay on the device. Only these records can cross devices.
window.cloudPractice=(()=>{
 const plans='guitar.saved-routines.v1', scores='guitar.practice-scores.v1', patterns='guitar.routine.patterns.v1';
 const lists=new Map([[plans,Infinity],[scores,300],[patterns,Infinity],['practice.minuteHistory',Infinity],['guitar-bar-change-results',100]]);
 const progress=window.GuitarProgress;
 const maps=new Set([progress.storage,'songs.prefs','guitar-guess-chord-progress','guitar-strumming-timing-progress']);
 const keys=[...lists.keys(),...maps,'guitar.free.songs','guitar.free.routines','practice.roomNoise','practice.practiceClicks','songs.count','songs.order',
  'songs.pdfZoom','songs.lyricPaper','guitar-bar-strumming-patterns-v1','guitar-recent-chord-pairs','strumPreset','guitar-warmup-exercise','guitar-practice-focus'];
 const storage='cloud.records.v1';
 const json=JSON.stringify;
 function recordId(key,row){
  if(!row || typeof row!=='object')return;
  if(key===plans)return typeof row.name==='string'&&Array.isArray(row.steps)&&row.steps.every(s=>s&&typeof s.kind==='string'&&Number.isFinite(s.seconds))?row.id:undefined;
  if(key===patterns)return Array.isArray(row.slots)?json([row.meter,row.slots]):undefined;
  if(key===scores)return Array.isArray(row.items)&&Number.isFinite(row.id)?String(row.id):undefined;
  return row.finished;
 }
 function collect(){
  const rows=new Map();
  for(const key of keys){
   const raw=localStorage.getItem(key);
   if(raw===null)continue;
   const put=(id,v)=>{if(typeof id==='string'&&id)rows.set(json([key,id]),v)};
   if(lists.has(key))for(const row of JSON.parse(raw))put(recordId(key,row),row);
   else if(maps.has(key))for(const [id,v] of Object.entries(JSON.parse(raw)))put(id,v);
   else put('-',raw);
  }
  return rows;
 }
 // Keep the last observed value so unchanged devices never re-stamp an older edit.
 function capture(){
  const rows=JSON.parse(localStorage.getItem(storage)||'{}'),now=Date.now(),current=collect();
  for(const [k,v] of current){
   const old=rows[k];
   if(!old||json(old[1])!==json(v))rows[k]=[old?Math.max(now,old[0]+1):Number(v.updated)||now,v];
  }
  for(const [k,[time,v]] of Object.entries(rows)){
   if(!current.has(k)&&v!==null){
    if(JSON.parse(k)[0]===plans)rows[k]=[Math.max(now,time+1),null];
    else delete rows[k];
   }
  }
  return rows;
 }
 function merge(files){
  const rows=capture(),changed=new Set();
  for(const file of files)for(const [k,pair] of Object.entries(file)){
   if(!Array.isArray(pair)||pair.length!==2||!Number.isSafeInteger(pair[0])||pair[0]<0||pair[0]>Date.now()+86400000)continue;
   let parts;
   try{parts=JSON.parse(k)}catch{continue}
   if(!Array.isArray(parts)||parts.length!==2||json(parts)!==k)continue;
   const [key,id]=parts,[time,v]=pair,old=rows[k];
   if(!keys.includes(key)||typeof id!=='string'||!id||Object.hasOwn(Object.prototype,id))continue;
   if(lists.has(key)){
    if(!(v===null&&key===plans)&&recordId(key,v)!==id)continue;
   }else if(maps.has(key)){
    if(!v||typeof v!=='object'||Array.isArray(v))continue;
    if(key===progress.storage&&!progress.valid(id,v))continue;
   }else if(id!=='-'||typeof v!=='string')continue;
   // A later upload from an offline device must not undo a reset.
   const generation=key===progress.storage?(v.epoch||0)-(old?.[1]?.epoch||0):0;
   if(old&&(generation<0||generation===0&&(old[0]>time||old[0]===time&&json(old)>=json(pair)))){
    if(['guitar-guess-chord-progress','guitar-strumming-timing-progress'].includes(key)&&Number.isFinite(v.best)&&v.best>old[1]?.best){
     old[1].best=v.best;changed.add(key);
    }
    continue;
   }
   if(old&&['guitar-guess-chord-progress','guitar-strumming-timing-progress'].includes(key)&&Number.isFinite(old[1]?.best)&&Number.isFinite(v.best)){
    v.best=Math.max(v.best,old[1].best);
   }
   rows[k]=pair;
   changed.add(key);
  }
  const epoch=rows[json([progress.storage,'reset'])]?.[1]?.epoch||0;
  if(changed.has(progress.storage)){
   for(const [k,[,v]] of Object.entries(rows)){
    if(JSON.parse(k)[0]===progress.storage&&(v.epoch||0)!==epoch)delete rows[k];
   }
  }
  for(const key of changed){
   const entries=[];
   for(const [k,[time,v]] of Object.entries(rows)){
    const [name,id]=JSON.parse(k);
    if(name===key&&v!==null)entries.push({id,v,time,k});
   }
   let raw;
   if(lists.has(key)){
    const rank=e=>key===scores?Number(e.id):Date.parse(e.v.finished)||e.time;
    entries.sort((a,b)=>rank(b)-rank(a));
    for(const e of entries.slice(lists.get(key)))delete rows[e.k];
    raw=json(entries.slice(0,lists.get(key)).map(e=>e.v));
   }else if(maps.has(key))raw=json(Object.fromEntries(entries.map(e=>[e.id,e.v])));
   else raw=entries[0].v;
   if(localStorage.getItem(key)!==raw)localStorage.setItem(key,raw);
  }
  localStorage.setItem(storage,json(rows));
  if(changed.size){
   window.dispatchEvent(new CustomEvent('practice-restored',{detail:changed}));
   for(const frame of document.querySelectorAll('iframe[srcdoc]'))frame.contentWindow?.dispatchEvent(new Event('practice-restored'));
  }
 }
 let library='',pending='',last='',timer;
 function error(){document.getElementById('cloudStatus').textContent='Practice sync unavailable. Check folder access and device storage. Your local data stays here.'}
 function snapshot(){return json(keys.map(k=>localStorage.getItem(k)))}
 function sync(force=false){
  if(!library||pending)return;
  try{
   if(force&&!progress.flush())throw Error('Could not save local progress');
   const before=snapshot();
   if(!force&&last===before)return;
   let writer=localStorage.getItem('cloud.writer');
   if(!writer){
    writer=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
    localStorage.setItem('cloud.writer',writer);
   }
   const rows=capture();
   localStorage.setItem(storage,json(rows));
   pending=library;last=before;
   window.webkit.messageHandlers.songs.postMessage(json({action:'cloudPractice',value:{writer,library,rows}}));
  }catch{pending='';error()}
 }
 function schedule(){clearTimeout(timer);timer=setTimeout(()=>sync(),450)}
 document.getElementById('practiceTab').addEventListener('click',()=>sync(true));
 window.addEventListener('storage',e=>{if(keys.includes(e.key))schedule()});
 window.addEventListener('change',schedule);
 window.addEventListener('click',schedule);
 document.addEventListener('visibilitychange',()=>sync(true));
 window.addEventListener('pagehide',()=>sync());
 setInterval(()=>{if(!document.hidden)sync()},5000);
 return {
  connect(key){if(key!==library){pending='';library=key;sync(true)}},
  sync,
  receive(data){
   if(!pending||data.library!==pending)return;
   pending='';
   try{
    // Practice may continue while the folder provider is reading files.
    if(!progress.flush())throw Error('Could not save local progress');
    const edited=last!==snapshot();
    merge(data.files);
    if(!edited)last=snapshot();else schedule();
    document.getElementById('cloudStatus').textContent='Practice data synced with this folder.';
   }catch{error()}
  }
 };
})();
