// Compare by the time of the actual edit, never by the download or retry time.
// Each installation publishes only its own fields in its own file.
function SongEdits(load,save,changed){
  const writer=load('writer')||Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,'0')).join('');
  save('writer',writer);
  const own=load('outgoing')||{}, latest=load('shared')||{};
  function merge(rows){
    for(const [id,row] of Object.entries(rows)){
      if(!/^[a-f0-9]{1,32}$/.test(id)||!row)continue;
      for(const key of ['notes','favourite','lessonUrl','mainTimeline','simpleTimeline','rhythm']){
        const edit=row[key], old=latest[id]?.[key];
        if(!edit||!Number.isSafeInteger(edit.at)||edit.at<=0||!/^([a-f0-9]{32}|pi)$/.test(edit.by))continue;
        if(key==='lessonUrl'){
          if(edit.value!==''&&!validLessonLink(edit.value))continue;
        } else if(key==='rhythm'){
          if(!edit.value?.audio||!validRhythm(edit.value.rhythm))continue;
        } else if(key.endsWith('Timeline')){
          const v=edit.value;
          if(typeof v?.audio!=='string'||!v.audio||!Array.isArray(v.changes)||!v.changes.length||v.changes.length>10000||
             v.changes.some((x,i)=>!Number.isFinite(x?.time)||x.time<0||(i&&x.time<=v.changes[i-1].time)||
             (x.name!=null&&(typeof x.name!=='string'||!x.name.trim()||x.name.length>30))))continue;
        } else if(key==='notes'?typeof edit.value!=='string'||edit.value.length>10000:typeof edit.value!=='boolean')continue;
        if(!old||edit.at>old.at||(edit.at===old.at&&edit.by>old.by))
          (latest[id]??={})[key]=edit;
      }
    }
  }
  merge(own);
  return {
    packet:()=>({writer,rows:own}),
    read:(id,key)=>latest[id]?.[key]?.value,
    timeline(id,key,audio,clock){
      const row=latest[id]?.[key];
      if(!row||row.value.audio!==audio)return;
      if(clock&&(clock.at>row.at||(clock.at===row.at&&clock.by>=row.by)))return;
      return key==='rhythm'?row.value.rhythm:row.value.changes;
    },
    // Edits made in another library on this device keep their own times.
    adopt(rows){
      const next={...own};
      for(const [id,row] of Object.entries(rows)){
        next[id]={...next[id]};
        for(const [key,edit] of Object.entries(row))
          if(!next[id][key]||next[id][key].at<edit.at)next[id][key]=edit;
      }
      if(save('outgoing',next)===false)return false;
      Object.assign(own,next);merge(rows);
    },
    receive(files){
      for(const rows of files)merge(rows);
      save('shared',latest);
    },
    put(id,key,value,base=0){
      const at=Math.max(Date.now(),base+1,(latest[id]?.[key]?.at||0)+1);
      const edit={at,by:writer,value};
      const next={...own,[id]:{...own[id],[key]:edit}};
      if(save('outgoing',next)===false)return false;
      own[id]=next[id];
      merge({[id]:{[key]:edit}});
      changed();return true;
    }
  };
}

const songMeters=['2/4','3/4','4/4','5/4','7/4','6/8','9/8','12/8'];
function validRhythm(r){
  const valid=p=>Number.isFinite(p?.bpm)&&p.bpm>=30&&p.bpm<=300&&
    songMeters.includes(p.meter);
  return valid(r)&&(r.firstDownbeat==null||(Number.isFinite(r.firstDownbeat)&&r.firstDownbeat>=0))&&
    (r.points==null||(Array.isArray(r.points)&&r.points.length<=200&&r.points.every((p,i)=>
      valid(p)&&Number.isFinite(p.time)&&p.time>=0&&(!i||p.time>r.points[i-1].time))));
}
function rhythmAt(r,time){
  const point=r.points?.findLast(p=>p.time<=time);
  return point?{...point,firstDownbeat:point.time}:r;
}
function markBar(r,time){
  const active=r.points?.findLastIndex(p=>p.time<=time)??-1;
  if(active<0)return {...r,confirmed:true,firstDownbeat:time};
  return {...r,confirmed:true,points:r.points.map((p,i)=>i===active?{...p,time}:p)};
}

function validLessonLink(text){
  if(typeof text!=='string'||text.length>2048||!/^https:\/\//i.test(text)||/[\\\s\x00-\x1f\x7f]/.test(text))return '';
  try {
    const url=new URL(text);
    return url.hostname&&!url.username&&!url.password&&url.href.length<=2048?url.href:'';
  }catch{return '';}
}
