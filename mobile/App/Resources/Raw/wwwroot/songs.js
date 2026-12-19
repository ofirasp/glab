(() => {
  const el = id => document.getElementById(id);
  const host = window.webkit?.messageHandlers?.songs;
  const send = (action,value) => {
    if (!host) return status('Open Guitar Lab on your iPhone or iPad to access songs.');
    host.postMessage(JSON.stringify({action,value}));
  };
  let items=[], current=null, linked=false, syncing=false, playing=false, dragging=false;
  let t=0, pages=0, following=false, cueIndex=-1, chordIndex=-1;
  let mainLines=null, changes=[], muted=false, a=null, b=null, active=false;
  const load = key => { try { return JSON.parse(localStorage.getItem('songs.'+key)); } catch { return null; } };
  function save(key,value) {
    try { localStorage.setItem('songs.'+key,JSON.stringify(value)); }
    catch { status('Local storage is full. Changes could not be saved.');return false; }
  }
  const savedZoom=load('pdfZoom');
  let zoom=Number.isFinite(savedZoom) && savedZoom>=.5 && savedZoom<=3 ? savedZoom : 1;
  function applyZoom(){
    el('sheetCanvas').style.width=(100*zoom)+'%';
  }
  function paperColor(enabled){
    el('sheetScroll').classList.toggle('lyric-paper',enabled);
    for(const page of el('sheetCanvas').querySelectorAll('img.auto-sheet')){
      if(page.paperSources)page.src=enabled?page.paperSources.navy:page.paperSources.white;
    }
    el('paperColor').setAttribute('aria-pressed',String(enabled));
  }
  paperColor(load('lyricPaper')!==false);
  el('paperColor').onclick=()=>{
    const enabled=!el('sheetScroll').classList.contains('lyric-paper');
    paperColor(enabled);
    save('lyricPaper',enabled);
  };
  const prefs = load('prefs') || {};
  const pref = id => prefs[id] ??= {};
  const time = n => Math.floor((n||0)/60)+':'+String(Math.floor((n||0)%60)).padStart(2,'0');
  let pendingSync=false, syncTimer;
  let libraryKey='';
  function libraryEdits(key){
    const prefix=key ? 'library.'+key+'.' : '';
    return SongEdits(k=>load(prefix+k),(k,v)=>save(prefix+k,v),()=>scheduleSync(900));
  }
  let edits=libraryEdits(libraryKey);
  function selectLibrary(key){
    if(!key||key===libraryKey)return;
    libraryKey=key;
    edits=libraryEdits(key);
    el('songSearch').value='';
  }
  function scheduleSync(delay=0){
    clearTimeout(syncTimer);
    if(!linked||!host)return;
    syncTimer=setTimeout(()=>{
      if(syncing){pendingSync=true;return;}
      busy(true);send('sync',edits.packet());
    },delay);
  }
  document.addEventListener('visibilitychange',()=>{
    if(!document.hidden&&active) scheduleSync();
  });
  const star = s => edits.read(s.id,'favourite') ?? pref(s.id).star ?? s.favourite ?? false;
  const recent = s => pref(s.id).played ?? (Date.parse(s.lastPlayed)||0);
  function status(text) {
    el('songStatus').textContent=text;
    el('songStatus').hidden=!text;
  }
  let sheet=null,lyrics=[],counting=null;
  function families(songs) {
    const stem=s=>(s.pdfStem||s.title).normalize('NFC').trim().toLowerCase();
    const auto=s=>s.pdfKind==='auto'||/-auto(-pdf)?$/.test(stem(s));
    const folded=new Set();
    for(const alt of songs.filter(auto)) {
      const mains=songs.filter(s=>!auto(s)&&stem(s)===stem(alt).replace(/-auto(-pdf)?$/,'')&&s.audioHash===alt.audioHash);
      if(mains.length!==1 || mains[0].auto) continue;
      const main=mains[0];
      main.auto=alt.id;main.lessonUrl ||= alt.lessonUrl;
      main.favourite ||= star(alt);
      folded.add(alt.id);
    }
    return songs.filter(s=>!folded.has(s.id));
  }
  const barButton=el('barTap');
  const recording=()=>String(current.audioHash||current.audioFile||'').toLowerCase();
  function playerRhythm(){
    return edits.timeline(current.id,'rhythm',recording(),current.rhythmClock)||current.rhythm;
  }
  const barWarning=el('barWarning');
  const resetDialog=el('barReset');
  let barUntil=0, barTimeout, press, tapNumber=0;
  function cancelPress(){
    clearTimeout(press?.timer);
    press=null;
  }
  function baselineKey(){
    return 'originalBar.'+libraryKey+'.'+current.id+'.'+recording();
  }
  function originalBar(){
    const shared=edits.read(current.id,'rhythm');
    if(shared?.audio===recording()&&validRhythm(shared.original))return shared.original;
    const local=load(baselineKey());
    if(validRhythm(local))return local;
    if(!current.rhythmClock&&validRhythm(current.rhythm))return current.rhythm;
  }
  function restorePrompt(){
    lockBar();
    const original=originalBar();
    const timing=r=>JSON.stringify([r.firstDownbeat,r.bpm,r.meter,(r.points||[]).map(p=>[p.time,p.bpm,p.meter])]);
    const changed=original&&timing(original)!==timing(playerRhythm());
    el('resetConfirm').hidden=!changed;
    el('barResetText').textContent=!original?'No original timing was saved for this recording. Nothing will change.':
      !changed?'The song already uses its original bar timing.':
      'This clears all bar timing corrections for this song and syncs the reset to linked devices. Chord edits and notes stay unchanged.';
    resetDialog.showModal();
  }
  el('resetCancel').onclick=()=>resetDialog.close();
  el('resetConfirm').onclick=()=>{
    const original=originalBar();
    if(!original||!resetDialog.open||el('resetConfirm').hidden)return;
    // An explicit, newer edit prevents an older device from replaying its corrections.
    if(!edits.put(current.id,'rhythm',{audio:recording(),original,rhythm:{...original,points:original.points||[]}},current.rhythmClock?.at))return;
    resetDialog.close();
    drawBars();
    status('Original bar timing restored.');
  };
  function lockBar(){
    cancelPress();
    if(resetDialog.open)resetDialog.close();
    clearTimeout(barTimeout);
    barUntil=0;
    if(barWarning.open)barWarning.close();
    barButton.classList.remove('armed');
    songIcon('barTap','bar','Bar starts now');
  }
  function allowBar(){
    clearTimeout(barTimeout);
    barUntil=Date.now()+60000;
    barTimeout=setTimeout(lockBar,60000);
    barButton.classList.add('armed');
  }
  el('barCancel').onclick=lockBar;
  el('barAllow').onclick=()=>{
    barWarning.close();
    allowBar();
  };
  // Sample the audio clock on contact, but only commit on a short release.
  function beginBar(e){
    if(!current||barButton.hidden||barWarning.open||resetDialog.open)return;
    cancelPress();
    const tap=++tapNumber;
    press={tap,id:e?.pointerId,x:e?.clientX,y:e?.clientY,armed:Date.now()<barUntil};
    if(e){
      barButton.setPointerCapture(e.pointerId);
      press.timer=setTimeout(restorePrompt,700);
    }
    if(press.armed)send('barTap',tap);
  }
  function finishBar(){
    if(!press)return;
    clearTimeout(press.timer);
    if(!press.armed||Date.now()>=barUntil){
      lockBar();barWarning.showModal();return;
    }
    press.released=true;
    if(press.sample){
      const sample=press.sample;
      cancelPress();allowBar();saveBar(sample);
    }
  }
  barButton.onpointerdown=e=>{if(e.isPrimary&&e.button===0)beginBar(e);};
  barButton.onpointermove=e=>{
    if(press?.id===e.pointerId&&Math.hypot(e.clientX-press.x,e.clientY-press.y)>12)cancelPress();
  };
  barButton.onpointercancel=cancelPress;
  barButton.oncontextmenu=e=>e.preventDefault();
  barButton.onpointerup=e=>{if(press?.id===e.pointerId)finishBar();};
  barButton.onclick=e=>{if(!e.detail){beginBar();finishBar();}};
  function saveBar({id,time}){
    if(current.id!==id||barButton.hidden)return;
    if(!Number.isFinite(time)||time<0||time>=current.duration)return status('Choose a beat inside the song.');
    const rhythm=markBar(playerRhythm(),time);
    const original=originalBar()||playerRhythm();
    if(save(baselineKey(),original)===false)return;
    if(!edits.put(id,'rhythm',{audio:recording(),rhythm,original},current.rhythmClock?.at))return;
    t=time;drawBars();
    songIcon('barTap','done','Bar saved');
    barButton.setAttribute('aria-label','Bar starts now · saved at '+time.toFixed(2)+' seconds');
  }
  function beatGrid() {
    const r=rhythmAt(playerRhythm()||{},t),meter=r.meter||'4/4',pulses=parseInt(meter)||4;
    const pulse=60/(r.bpm||60)/(meter.endsWith('/8')?3:1);
    const anchor=r.firstDownbeat||0,bar=pulse*pulses;
    return {pulse,pulses,meter,bar,anchor,windowBar:Math.floor((t-anchor)/bar+1e-6)};
  }
  let matching=false,matched=new Set();
  function match(enabled){
    matching=enabled;
    el('chordMatch').setAttribute('aria-pressed',String(enabled));
    if(enabled){
      matched.clear();
      status('Chord match · Use headphones to keep the backing track out of the microphone.');
      send('match',{names:[...new Set(changes.map(c=>c.name))],shift:sheet?.analysis?.shift??current.chordAnalysis?.shift??0});
    }else{
      send('match',null);status('');
    }
    if(current)drawBars();
  }
  el('chordMatch').onclick=()=>match(!matching);
  function heard(name){
    if(!matching)return;
    if(['failed','denied','unsupported'].includes(name)){
      match(false);
      status(name==='unsupported'?'No supported chords in this sheet.':name==='denied'?'Allow microphone access in Settings.':'Microphone unavailable.');
      return;
    }
    if(name==='ready'){status('Chord match ready · Use headphones');return;}
    if(!playing)return;
    const index=changes.findLastIndex(c=>c.time<=t-(.128+mobileTiming.seconds())*parseFloat(el('songSpeed').value));
    if(index>=0 && name===changes[index].name)matched.add(index);
    status('Heard '+name+'  ·  '+matched.size+' / '+changes.length+' matched');
  }
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&matching)match(false);});
  function drawBars(){
    const grid=beatGrid(),{anchor,pulse,bar,windowBar}=grid;
    const timeline=[];
    for(const [sourceIndex,change] of changes.entries()){
      const time=anchor+Math.round((change.time-anchor)/pulse)*pulse;
      if(timeline.at(-1)?.time===time)timeline.pop();
      timeline.push({time,name:change.name,sourceIndex});
    }
    CleanChordBars.render(el('beatStrip'),{...grid,time:t,timeline,matched:i=>matching&&matched.has(i),
      windowStart:Math.max(0,anchor+windowBar*bar),windowEnd:anchor+(windowBar+2)*bar});
  }
  function addLines(data){
    for(const row of lyricRows(data.lines||[])){
      const text=row.text.trim();
      if(!/[a-zA-Zא-ת]{2}/.test(text)||/^\[|www\.|https?:|אקורדים|מילים ולחן|טיוטה אוטומטית|SUPPLIED LYRICS|פתיחה|מעבר:|פזמון:|^capo|^tuning/i.test(text))continue;
      if(text.split(/[\s|]+/).every(w=>!w||/^[A-G][#b]?(?:m|maj|min|dim|add|sus|aug)?[0-9]*(?:\/[A-G][#b]?)?$/.test(w)))continue;
      lyrics.push({text,y:(data.number-1+row.y)/data.total});
    }
    lyrics.sort((a,b)=>a.y-b.y);
  }
  function showLines(){
    // Generated RTL PDFs can store glyph fragments in visual order. Use the
    // matching recording's Main lyric positions and clock for those sheets.
    const source=mainLines?.lyrics.length && /[א-ת]/.test(current.title)
      ? mainLines : {changes,marks,lyrics};
    if(current.timedLyrics?.length){
      const rows=current.timedLyrics;
      const i=rows.findLastIndex(row=>row.time<=t);
      for(const [id,text] of [['lineNow',rows[i]?.text],['lineNext',rows[i+1]?.text],
          ['moreLyrics',rows.slice(i+2,i+9).map(row=>row.text).join('\n')]]){
        if(el(id).textContent!==(text||''))el(id).textContent=text||'';
      }
      return;
    }
    let i=source.changes.findLastIndex(c=>c.time<=t);
    while(i>=0&&!source.marks[i]?.hit)i--;
    const hit=source.marks[i]?.hit||source.marks.find(x=>x.hit)?.hit;
    const index=hit?source.lyrics.findIndex(l=>l.y>hit.y+hit.height*.5):0;
    const now=source.lyrics[index]?.text||'',next=index>=0?source.lyrics[index+1]?.text||'':'';
    if(el('lineNow').textContent!==now)el('lineNow').textContent=now;
    if(el('lineNext').textContent!==next)el('lineNext').textContent=next;
    const extra=index<0?'':source.lyrics.slice(index+2,index+9).map(l=>l.text).join('\n');
    if(el('moreLyrics').textContent!==extra)el('moreLyrics').textContent=extra;
  }
  function countSetting(){
    const on=load('count')!==false;
    songIcon('countToggle','timer','Five-second count-in');
    el('countToggle').setAttribute('aria-pressed',String(on));
  }
  el('countToggle').onclick=()=>{save('count',load('count')===false);countSetting();};
  function finishCount(start){
    if(!counting)return;
    clearInterval(counting.interval);
    counting.tones.forEach(o=>o.stop());
    counting=null;el('countDialog').close();
    if(!start&&matching)match(false);
    if(start&&current&&!document.hidden)send('play');
  }
  el('countSkip').onclick=()=>finishCount(true);
  el('countCancel').onclick=el('countDialog').oncancel=()=>finishCount(false);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)finishCount(false);});
  async function startPlay(){
    if(playing||load('count')===false)return send('play');
    if(counting)return;
    const job=counting={end:performance.now()+5000,tones:[]};
    el('countNumber').textContent='5';el('countDialog').showModal();
    job.interval=setInterval(()=>{
      const left=Math.ceil((job.end-performance.now())/1000);
      if(left<=0)finishCount(true);else el('countNumber').textContent=left;
    },40);
    try{
      await audio();
      if(job!==counting||muted)return;
      const {anchor,bar,pulses}=beatGrid(),rate=parseFloat(el('songSpeed').value);
      const beat=bar/(current.rhythm?.meter?.endsWith('/8')?pulses/3:pulses);
      for(let k=Math.ceil((t-5*rate-anchor)/beat);k*beat+anchor<t;k++){
        const delay=(job.end-performance.now())/1000+(anchor+k*beat-t)/rate;
        if(delay<0)continue;
        const osc=ctx.createOscillator(),g=ctx.createGain(),start=ctx.currentTime+delay;
        osc.frequency.value=k%pulses?800:1200;
        g.gain.setValueAtTime(.001+.13*el('songVolume').value/100,start);
        g.gain.exponentialRampToValueAtTime(.001,start+.055);
        osc.connect(g).connect(ctx.destination);osc.start(start);osc.stop(start+.06);job.tones.push(osc);
      }
    }catch{ /* The visual countdown still runs without Web Audio. */ }
  }
  el('restart').onclick=()=>send('seek',0);
  el('vocals').onclick=()=>send('track',el('trackSelect').value==='original'?'backing':'original');
  el('extra').onclick=()=>{
    el('sheetBar').hidden=!el('sheetBar').hidden;
    songIcon('extra',el('sheetBar').hidden?'expand':'collapse',el('sheetBar').hidden?'Show tools':'Hide tools');
    requestAnimationFrame(refreshView);
  };
  function render() {
    const query=el('songSearch').value.trim().toLocaleLowerCase();
    const rows=items.filter(s=>s.title.toLocaleLowerCase().includes(query));
    rows.sort((x,y)=>Number(star(y))-Number(star(x)) ||
      (el('songSort').value==='recent' ? recent(y)-recent(x) : 0) || x.title.localeCompare(y.title));
    el('songCount').textContent=rows.length+' offline';
    const list=el('songRows');
    list.replaceChildren();
    if (!rows.length) {
      const hint=document.createElement('p');
      hint.style.padding='12px';
      hint.textContent=items.length ? 'No matching songs.' : 'Choose folder → iCloud Drive → Guitar Lab, then tap Open.';
      list.append(hint);
    }
    for (const song of rows) {
      const row=document.createElement('div'), favourite=document.createElement('button');
      const title=document.createElement('button'), info=document.createElement('small');
      row.dataset.songId=song.id;row.className='song-row'; favourite.className='star'; title.className='song-name';
      favourite.textContent=star(song)?'★':'☆';
      favourite.setAttribute('aria-label','Favourite '+song.title);
      favourite.setAttribute('aria-pressed',String(star(song)));
      favourite.onclick=()=>{edits.put(song.id,'favourite',!star(song));render();};
      title.textContent=song.title;
      title.dir='auto';
      title.onclick=()=>send('open',song.id);
      row.append(favourite,title);
      info.textContent=[song.backing?'Backing':'',song.pages?song.pages+' pp':'',song.duration?time(song.duration):''].filter(Boolean).join(' · ');
      row.append(info);
      if(linked && song.revision){
        const more=document.createElement('button');
        more.className='manage-song';more.textContent='•••';
        more.setAttribute('aria-label','Manage '+song.title);
        more.onclick=()=>manage(song);
        row.append(more);
      }
      list.append(row);
    }
  }
  function manage(song){
    if(syncing)return status('Wait for sync to finish.');
    const dialog=el('manageSong');
    dialog.returnValue='';
    el('manageTitle').textContent=song.title;
    el('manageHint').textContent='Update chords, lyrics and PDF timing in place. A supplied backing track is kept.';
    el('reprocessSong').hidden=!song.audio;
    el('removeSong').hidden=false;
    el('confirmRemove').hidden=true;
    el('removeSong').onclick=()=>{
      el('manageHint').textContent='Remove this song from the shared library on all synced devices? A copy stays in Guitar Lab → Recovery. The Pi copy is removed when Song Studio next syncs with the Pi. The Import folder stays unchanged.';
      el('reprocessSong').hidden=el('removeSong').hidden=true;
      el('confirmRemove').hidden=false;
      dialog.querySelector('[value=cancel]').focus();
    };
    dialog.onclose=()=>{
      if(!['remove','reprocess'].includes(dialog.returnValue))return;
      if(syncing)return status('Wait for sync to finish.');
      busy(true);
      if(dialog.returnValue==='reprocess')showWork();
      send(dialog.returnValue==='remove'?'removeSong':'reprocess',{id:song.id,revision:song.revision});
    };
    dialog.showModal();
  }
  function library() {
    if(matching)match(false);
    ChordFocusNeck.pause(el('songNeck'));
    resetSheet();
    lockBar();
    current=null;mainLines=null;sheet=null;
    el('songPlayer').hidden=true;
    el('library').hidden=false;
    el('songTitle').textContent='Songs';
    el('extra').hidden=true;el('songMeter').textContent='';finishCount(false);
    el('songFolder').hidden=false;
    el('songSync').hidden=false;el('songImport').hidden=false;
    for(const id of ['focus','sheetMode','songGuide','notesButton']) el(id).hidden=true;
    render();
  }
  function focused(value) {
    el('songPlayer').classList.toggle('focused',value);
    songIcon('focus',value?'sheet':'neck',value?'PDF View':'Chord Focus');
    if (!value) ChordFocusNeck.pause(el('songNeck'));
    refreshView();
  }
  let marks=[];
  function refreshView() {
    if (!current) return;
    if (el('songPlayer').classList.contains('focused')) {
      showLines();
      const change=changes[chordIndex];
      ChordFocusNeck.render(el('songNeck'),{current:change?.name,time:t,playing,
        sweepStart:change?.time||0,sweepEnd:changes[chordIndex+1]?.time||+el('seekSong').max,
        songId:current.id});
      return;
    }
    const mark=el('sheetMark'), hit=marks[highlightIndex(chordIndex)]?.hit;
    mark.hidden=true;
    if (!hit || !pages) return;
    if (images.length!==pages || !images.every(img=>img.naturalWidth)) return;
    if(sheet?.generated){
      // Global fractions in the generated map correspond to equal-sized PDF pages.
      // Use the actual rendered page bounds, including WebKit's rounding at zoom.
      const page=images[hit.page-1];
      if(!page || !page.complete || !page.clientHeight)return;
      const y=hit.y*pages-(hit.page-1);
      if(y<0 || y>=1)return;
      Object.assign(mark.style,{left:(page.offsetLeft+hit.x*page.clientWidth-3)+'px',
        top:(page.offsetTop+y*page.clientHeight-2)+'px',
        width:(hit.width*page.clientWidth+6)+'px',height:(hit.height*pages*page.clientHeight+4)+'px'});
    }else{
      Object.assign(mark.style,{left:'calc('+hit.x*100+'% - 3px)',top:'calc('+hit.y*100+'% - 2px)',
      width:'calc('+hit.width*100+'% + 6px)',height:'calc('+hit.height*100+'% + 4px)'});
    }
    mark.hidden=false;
    if (!following || pinching()) return;
    const scroll=el('sheetScroll');
    const dy=mark.offsetTop-scroll.scrollTop, dx=mark.offsetLeft-scroll.scrollLeft;
    if (dy<8 || dy+mark.offsetHeight>scroll.clientHeight-56)
      scroll.scrollTop=Math.max(0,mark.offsetTop-scroll.clientHeight*.28);
    if (dx<0 || dx+mark.offsetWidth>scroll.clientWidth)
      scroll.scrollLeft=Math.max(0,mark.offsetLeft-scroll.clientWidth*.35);
  }
  function timelineSource(){
    const kind=sheet?.key==='simple' && sheet.analysis?'simple':'main';
    const id=sheet?.analysis && sheet.owner || current.id;
    const audio=String(sheet?.analysis && sheet.syncAudio || current.audioHash || current.audioFile || '').toLowerCase();
    const clock=sheet?.analysis && sheet.clock || current[kind+'Clock'];
    const key=kind+'Timeline';
    const base=(sheet?.analysis || current.chordAnalysis)?.changes || [];
    const rows=edits.timeline(id,key,audio,clock)||base;
    return {kind,id,audio,clock,key,rows};
  }
  const editor=el('timelineDialog'), pick=el('tlSelect'), start=el('tlStart'), nameInput=el('tlChord');
  let draft, target, selected, originalText, initialRows;
  const seconds=v=>Number(v.toFixed(4)).toString();
  const hint=msg=>{el('tlHelp').textContent=msg||'Save updates this sheet across devices. The latest save wins.';};
  const readSeconds=()=>Number(start.value.trim().replace(',','.'));
  function selectChange(i){
    selected=i; pick.selectedIndex=i;
    const row=draft[i];
    nameInput.value=row.name||'';
    originalText=start.value=seconds(row.time);
    el('tlRemove').disabled=draft.length===1;
    hint();
  }
  function drawDraft(index){
    const list=document.createDocumentFragment();
    draft.forEach((row,i)=>list.append(new Option((i+1)+' · '+(row.name||'Rest')+' · '+seconds(row.time)+' s',String(i))));
    pick.replaceChildren(list);selectChange(index);
  }
  function commitRow(){
    const row=draft[selected], name=nameInput.value.trim().replace(/[♯♭]/g,x=>x==='♯'?'#':'b').replace(/(^|\/)[a-g]/g,x=>x.toUpperCase());
    const value=start.value===originalText?row.time:readSeconds();
    if(name!==(row.name||'') && name && !GuitarChords.parse(name)){hint('Enter a chord such as G, Am, F# or C/E.');return false;}
    if(!start.value.trim()||!Number.isFinite(value)||value<0||value>=Number(current.duration||el('seekSong').max)||
       value<=(draft[selected-1]?.time??-1)||value>=(draft[selected+1]?.time??Infinity)){
      hint('Choose a start within the song, after the previous chord and before the next one.');return false;
    }
    row.name=name||null;row.time=value;
    pick.options[selected].textContent=(selected+1)+' · '+(name||'Rest')+' · '+seconds(value)+' s';
    return true;
  }
  el('editTimeline').onclick=()=>{
    target=timelineSource();
    if(!target.rows.length)return;
    initialRows=JSON.stringify(target.rows);
    draft=JSON.parse(initialRows);
    el('tlTitle').textContent='Chords & timing · '+(target.kind==='simple'?'Simple':target.id===current.id?'Main':'Auto');
    drawDraft(Math.max(0,draft.findLastIndex(row=>row.time<=t)));
    editor.showModal();
  };
  pick.onchange=()=>{const next=pick.selectedIndex;if(commitRow())selectChange(next);else pick.selectedIndex=selected;};
  el('tlNow').onclick=()=>{start.value=seconds(t);};
  for(const [button,step] of [['tlEarlier',-.1],['tlLater',.1]])
    el(button).onclick=()=>{start.value=seconds(Math.max(0,(readSeconds()||0)+step));};
  el('tlRemove').onclick=()=>{
    if(draft.length<2)return;
    draft.splice(selected,1);drawDraft(Math.min(selected,draft.length-1));
  };
  el('tlAdd').onclick=()=>{
    if(!commitRow())return;
    const end=draft[selected+1]?.time??Number(current.duration||el('seekSong').max);
    const time=(draft[selected].time+end)/2;
    if(draft.length>=10000||end-time<.001)return hint('No room for another change.');
    draft.splice(selected+1,0,{time,name:draft[selected].name||'C',pdfChordIndex:null});
    drawDraft(selected+1);
  };
  el('tlCancel').onclick=()=>editor.close();
  el('tlForm').onsubmit=e=>{
    e.preventDefault();
    if(!commitRow())return;
    const now=timelineSource();
    if(target.id!==now.id||target.key!==now.key||target.audio!==now.audio||JSON.stringify(now.rows)!==initialRows)
      return hint('This sheet changed. Cancel and reopen to see the latest changes.');
    if(JSON.stringify(draft)!==initialRows && !edits.put(target.id,target.key,{audio:target.audio,changes:draft},target.clock?.at))
      return hint('Could not save. Check available storage.');
    editor.close();el('closeNotes').click();changeTimeline();
    status(linked?'Saved on this device · Sync pending':'Saved on this device');
  };
  function changeTimeline() {
    const source=timelineSource();
    changes=source.rows.filter(x=>x.name);
    el('editTimeline').hidden=!source.rows.length||!source.audio;
    if(sheet?.key==='main')mainLines=null;

    el('chordMatch').disabled=!changes.length;
    if(matching)match(false);
    chordIndex=-2;
    const positions=sheet?.positions||current.originalPositions;
    const hits=PdfChordAlignment.positions(positions||[],'auto',/[א-ת]/.test(current.title));
    GuitarChordViewer.setSheet(current.id,hits,changes,sheet?.tapPages);
    marks=[];
    if (positions?.length) {
      try {
        const a=PdfChordAlignment;
        // Generated sheets have one printed label per change, including repeats.
        const exact=sheet?.generated && changes.length===hits.length &&
          changes.every((c,i)=>c.name===hits[i].name);
        marks=exact ? hits.map(hit=>({hit})) :
          a.continueFromAnchors(a.resolveHeldBars(a.align(changes,hits),changes,hits),changes,hits);
      }
      catch { marks=changes.map(c=>({hit:hits[c.pdfChordIndex]})); }
    }
    changes=changes.map(c=>({...c,name:GuitarChordViewer.alternate(c.name)}));
    el('follow').disabled=!marks.some(m=>m.hit) && !current.cues?.length;
    follow(!el('follow').disabled);
    displayTime(t);
  }
  document.addEventListener('guitar-chord-shape-change',refreshView);
  document.addEventListener('guitar-chord-alternate-change',()=>{
    const wasFollowing=following;
    changeTimeline();
    follow(wasFollowing);
    refreshView();
  });
  function follow(on) {
    following=on;
    el('follow').setAttribute('aria-pressed',String(on));
    cueIndex=lastPaint=-2;
  }
  let images=[];
  function resetSheet() {
    pages=0;
    lyrics=[];images=[];
    el('sheetMark').hidden=true;
    el('sheetCanvas').replaceChildren(el('sheetMark'));
    el('sheetScroll').scrollTo(0,0);
  }

  function positionSheet(cue) {
    if(pinching())return;
    const scroll=el('sheetScroll'),img=images[(cue.page||1)-1];
    if (img) scroll.scrollTop=img.offsetTop+(cue.position||0)*Math.max(0,img.clientHeight-scroll.clientHeight);
  }
  // The strip rounds changes to beats. Follow its visible chord without
  // modifying the recorded timings used by the editor and audio player.
  function highlightIndex(index){
    if(!sheet?.generated)return index;
    const segment=el('beatStrip').querySelector('.clean-chord-segment.current');
    return segment ? Number(segment.dataset.sourceIndex??-1) : index;
  }
  let lastPaint=-2;
  function displayTime(seconds) {
    if(t!==seconds || lastPaint===-2) {t=seconds;drawBars();}
    el('position').textContent=time(t);
    if (!dragging) el('seekSong').value=t;
    const index=changes.findLastIndex(change=>change.time<=t);
    if (index!==chordIndex) {
      chordIndex=index;
      el('chordNow').textContent=changes[index]?.name || '—';
      el('chordNext').textContent=changes[index+1] ? 'Next · '+changes[index+1].name : '';
    }
    const painted=highlightIndex(index);
    if (painted!==lastPaint || el('songPlayer').classList.contains('focused')) refreshView();
    lastPaint=painted;
    if (following && !marks[painted]?.hit && painted>=0 && current?.cues?.length && pages) {
      const ci=current.cues.findLastIndex(c=>c.time<=t);
      if (ci!==cueIndex) {
        cueIndex=ci;
        const cue=current.cues[ci] || {page:1};
        positionSheet(cue);
      }
    }
  }
  function loop() {
    songIcon('loop','loop',b!==null?'Clear loop':a!==null?'Set B':'Set A',false,a===null?'':b===null?'A':'B');
    el('loop').setAttribute('aria-pressed',String(b!==null));
    send('loop',{a,b});
  }
  function open(song) {
    lockBar();
    current=song;
    if(!song.rhythmClock&&validRhythm(song.rhythm)&&!load(baselineKey()))save(baselineKey(),song.rhythm);
    barButton.hidden=!song.audioFile||!validRhythm(playerRhythm());
    songIcon('barTap','bar','Bar starts now');
    el('sheetBar').scrollLeft=0;
    t=pages=0; mainLines=null; playing=dragging=muted=false;
    a=b=null;loop();
    resetSheet();
    applyZoom();
    sheet=null;
    el('extra').hidden=false;el('sheetBar').hidden=true;songIcon('extra','expand','Show tools');
    el('songMeter').textContent=song.rhythm?.bpm?song.rhythm.meter+' · '+song.rhythm.bpm+' BPM':'';
    countSetting();
    el('songTitle').textContent=song.title;
    el('songImport').hidden=el('songFolder').hidden=el('songSync').hidden=el('library').hidden=true;
    el('songGuide').hidden=el('songPlayer').hidden=el('notesButton').hidden=false;
    const listed=items.find(s=>s.id===song.id);
    const auto=listed?.auto;
    song.lessonUrl ||= listed?.lessonUrl;
    const mode=el('sheetMode');
    mode.replaceChildren(new Option('Main','main'));
    if(song.simple)mode.add(new Option('Simple','simple'));
    if(auto)mode.add(new Option('Auto PDF',auto));
    mode.hidden=mode.length===1;
    const remembered=pref(song.id).sheet;
    if([...mode.options].some(o=>o.value===remembered))mode.value=remembered;
    mode.disabled=true;
    el('vocals').disabled=!(song.audioFile&&song.backingFile);
    el('focus').hidden=!song.pdfFile;
    el('follow').disabled=!song.cues?.length;
    follow(!!song.cues?.length);
    el('transport').hidden=!song.audioFile && !song.backingFile;
    el('trackSelect').disabled=!(song.audioFile && song.backingFile);
    el('songSpeed').value='1×';
    el('songVolume').value=100;songIcon('songMute','sound','Mute');
    songIcon('playSong','play','Play');


    status('');
    marks=[]; changes=[];
    focused(!song.pdfFile);
    changeTimeline();
  }
  const work=el('songWork');
  work.oncancel=e=>e.preventDefault();
  function showWork(){
    el('songStep').textContent='Reading song files…';
    if(!work.open)work.showModal();
  }
  function busy(value) {
    if(!value && work.open)work.close();
    syncing=value;
    el('songImport').disabled=el('songSync').disabled=el('songFolder').disabled=value;
  }
  window.songEvent = ({type,data}) => {
    if(type==='progress' && work.open)el('songStep').textContent=data;
    if(type==='imports'){
      busy(false);
      if(!active||current)return;
      el('importChoice').replaceChildren(...data.map(n=>new Option(n,n)));
      el('importChoice').hidden=el('importConfirm').disabled=!data.length;
      el('importEmpty').hidden=!!data.length;
      el('importDialog').returnValue='';
      el('importDialog').showModal();
      return;
    }
    if(type==='timingRoute')return mobileTiming.route(data);
    if (['error','cancel','done'].includes(type)){
      busy(false);
      if(pendingSync){pendingSync=false;scheduleSync();}
    }
    if(type==='edits'){
      const before=current && timelineSource().rows;
      edits.receive(data);
      if(current){barButton.hidden=!current.audioFile||!validRhythm(playerRhythm());drawBars();}
      if(current && JSON.stringify(before)!==JSON.stringify(timelineSource().rows))changeTimeline();
      notebook.refreshShared();
      if(active&&!current)render();
      return;
    }
    if (type==='list') {
      selectLibrary(data.library);
      items=families(data.songs);linked=data.linked;
      if(active&&!syncing)scheduleSync();
      if (!current) library();
      return;
    }
    if (!active) return;
    if (type==='song') open(data);
    if(type==='error')el('sheetMode').disabled=false;
    if (type==='cancel') status('');
    if (['progress','error','done'].includes(type) && (!current||type==='error'||String(data).includes('retry Sync'))) status(data);
    if (!current) return;
    if(type==='sheet'&&(data.key===el('sheetMode').value||(!sheet&&data.key==='main'))){
      resetSheet();sheet=data;current.cues=data.cues||[];changeTimeline();
    }
    if(type==='barTime'&&press&&data.tap===press.tap){
      press.sample=data;
      if(press.released)finishBar();
    }
    if(type==='heard')heard(data);
    if(type==='riffList'&&data.id===current.id)current.riffs=data.riffs;
    if(type==='riffResult'){notebook.riffResult(data);if(data.saved)scheduleSync(900);}
    if(type==='attachment') notebook.receive(data);
    if (type==='track') {
      songIcon('vocals','mic',data.name==='original'?'Switch to backing':'Switch to original',data.name==='backing');
      el('trackSelect').value=data.name;
      el('seekSong').max=data.duration;
      el('length').textContent=time(data.duration);
    }
    if (type==='clock') {
      if(playing&&!data.playing&&matching)match(false);
      if (data.playing && !playing) { pref(current.id).played=Date.now();save('prefs',prefs); }
      playing=data.playing;
      songIcon('playSong',playing?'pause':'play',playing?'Pause':'Play');
      displayTime(data.t);notebook.clock(data);
    }
    if (type==='page') {
      if ((data.id && data.id.replaceAll('-','').toLowerCase()!==current.id) || data.number!==images.length+1) return;
      if(data.key&&data.key!==sheet?.key)return;
      pages=data.total;addLines(data);
      const img=new Image();
      if(sheet?.generated)img.classList.add('auto-sheet');
      img.alt='Chord sheet page '+data.number;
      images.push(img);
      el('sheetCanvas').append(img);
      // Older generated PDFs have black ink. Tint only mapped chord boxes in memory.
      const boxes=sheet?.generated && !sheet.blueChords && sheet.positions?.[data.number-1]?.chords;
      const generated=sheet?.generated;
      img.onload=()=>{
        if (!current || !images.includes(img)) return;
        if(generated && !img.paperSources){
          // Pre-render both palettes. Offscreen SVG filters can leave later pages
          // blank when a WKWebView scrolls across a page boundary.
          const canvas=document.createElement("canvas");
          const w=canvas.width=img.naturalWidth,h=canvas.height=img.naturalHeight;
          const ctx=canvas.getContext("2d");
          if(!ctx){ img.classList.remove('auto-sheet');refreshView();return; }
          ctx.drawImage(img,0,0);
          const pixels=ctx.getImageData(0,0,w,h),rgba=pixels.data;
          for(const hit of boxes||[]){
            const top=Math.max(0,Math.floor((hit.y*data.total-data.number+1)*h));
            const bottom=Math.min(h,Math.ceil((hit.y*data.total-data.number+1+hit.height*data.total)*h));
            const right=Math.min(w,Math.ceil((hit.x+hit.width)*w)+1);
            for(let y=top;y<bottom;y++)for(let x=Math.max(0,Math.floor(hit.x*w)-1);x<right;x++){
              const i=(y*w+x)*4,ink=1-rgba[i]/255;
              rgba[i]=255-232*ink;rgba[i+1]=255-150*ink;rgba[i+2]=255-85*ink;
            }
          }
          ctx.putImageData(pixels,0,0);
          const white=boxes?.length?canvas.toDataURL():img.src;
          for(let i=0;i<rgba.length;i+=4){
            const r=rgba[i],g=rgba[i+1],b=rgba[i+2];
            rgba[i]=255+.16574*r-.65351*g-.42596*b;
            rgba[i+1]=227-.47758*r-.53009*g+.26649*b;
            rgba[i+2]=162-1.01588*r-.28889*g+.90085*b;
          }
          ctx.putImageData(pixels,0,0);
          const navy=canvas.toDataURL();
          canvas.width=canvas.height=0;
          if(navy==='data:,' || white==='data:,'){
            img.classList.remove('auto-sheet');
            refreshView();return;
          }
          img.width=w;img.height=h;
          img.paperSources={white,navy};
          const src=el('sheetScroll').classList.contains('lyric-paper')?navy:white;
          if(src===img.src){refreshView();return;}
          img.src=src;
          return;
        }
        refreshView();
        if (following && !marks[chordIndex]?.hit) positionSheet(current.cues?.[cueIndex]||{});
      };
      img.src='data:image/jpeg;base64,'+data.image;
      if (data.number<pages) send('page',data.number+1);
      else {
        if (sheet?.key==='main') mainLines={lyrics,marks,changes};
        const mode=el('sheetMode');
        if(sheet && mode.value!==sheet.key)send('sheet',mode.value);
        else mode.disabled=false;
      }
    }
  };
  window.addEventListener('resize',()=>requestAnimationFrame(refreshView));
  el('songsTab').onclick=()=>{
    el('songSearch').value='';
    currentPage='songs';active=true;
    el('homeMenu').hidden=true; el('songs').hidden=false;
    status(syncing?'Syncing…':''); library(); send('list');
  };
  el('songBack').onclick=()=>{
    if (current) { send('close');status('');library();return; }
    active=false;el('songs').hidden=true;showHome();
  };
  for (const [id,action] of [['songFolder','choose'],['songSync','sync']])
    el(id).onclick=()=>{if(host) busy(true);send(action,edits.packet());};
  el('songImport').onclick=()=>{
    if(!linked)return status('Tap the folder icon and choose iCloud Drive → Guitar Lab first.');
    busy(true);send('imports');
  };
  el('importDialog').onclose=()=>{
    if(el('importDialog').returnValue!=='import'||!el('importChoice').value)return;
    if(syncing)return status('Sync in progress. Try Import again when it finishes.');
    el('songSearch').value='';
    busy(true);showWork();send('import',el('importChoice').value);
  };
  el('songSearch').oninput=render;
  el('songSort').value=load('order')||'az';
  el('songSort').onchange=()=>{save('order',el('songSort').value);render();};
  const notebook=SongNotes({send,save,load,time,loop,edits:{
    read:(...args)=>edits.read(...args),put:(...args)=>edits.put(...args)
  }});
  el('notesButton').onclick=()=>{if(matching)match(false);send("refreshRiffs");notebook.open(current,t,playing);};
  el('trackSelect').onchange=e=>send('track',e.target.value);
  el('songSpeed').onchange=e=>send('speed',parseFloat(e.target.value));
  el('playSong').onclick=startPlay;
  el('seekSong').oninput=e=>{dragging=true;el('position').textContent=time(+e.target.value);};
  el('seekSong').onchange=e=>{dragging=false;send('seek',+e.target.value);};
  el('rewind').onclick=()=>send('seek',Math.max(0,t-5));
  el('forwardSong').onclick=()=>send('seek',t+5);
  function volume() {
    songIcon('songMute','sound',muted?'Unmute':'Mute',muted);
    send('volume',muted?0:Number(el('songVolume').value)/100);
  }
  el('songMute').onclick=()=>{muted=!muted;volume();};
  el('songVolume').oninput=()=>{muted=false;volume();};
  el('loop').onclick=()=>{
    if (a===null) a=t;
    else if (b!==null) a=b=null;
    else if (t>a+.25) { b=t;send('seek',a); }
    else return status('Move past point A before setting B.');
    status('');loop();
  };
  el('focus').onclick=()=>focused(!el('songPlayer').classList.contains('focused'));
  el('sheetMode').onchange=e=>{
    pref(current.id).sheet=e.target.value;save('prefs',prefs);send('sheet',e.target.value);
  };
  el('follow').onclick=()=>{follow(!following);displayTime(t);};
  const pinching=pinchPaper(el('sheetScroll'),el('sheetCanvas'),()=>zoom,value=>{
    zoom=Math.min(3,Math.max(.5,value));
    applyZoom();
    refreshView();
  },()=>save('pdfZoom',zoom));
})();
