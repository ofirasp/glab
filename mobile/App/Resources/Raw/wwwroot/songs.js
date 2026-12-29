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
  let edits=libraryEdits(libraryKey),phoneKey='';
  function selectLibrary(key){
    if(!key||key===libraryKey)return;
    libraryKey=key;
    edits=libraryEdits(key);
    // Notes and corrections made before connecting a folder follow the copied songs.
    if(phoneKey&&key!==phoneKey){
      const rows=load('library.'+phoneKey+'.outgoing');
      if(rows&&Object.keys(rows).length&&edits.adopt(rows)!==false)save('library.'+phoneKey+'.outgoing',{});
    }
    el('songSearch').value='';
  }
  function scheduleSync(delay=0){
    clearTimeout(syncTimer);
    if(!linked||!host)return;
    syncTimer=setTimeout(()=>{
      if(syncing||importBox.open||adding.open){pendingSync=true;return;}
      busy(true);send('sync',edits.packet());
    },delay);
  }
  document.addEventListener('visibilitychange',()=>{
    if(!document.hidden&&active) scheduleSync();
  });
  const star = s => edits.read(s.id,'favourite') ?? pref(s.id).star ?? s.favourite ?? false;
  const recent = s => pref(s.id).played ?? (Date.parse(s.lastPlayed)||0);
  let importNoticeTimer;
  function status(text) {
    clearTimeout(importNoticeTimer);
    el('songStatus').classList.remove('headphone-reminder');
    el('songStatus').textContent=text;
    el('songStatus').hidden=!text;
  }
  function headphoneReminder(ready){
    if(playing)return;
    clearTimeout(importNoticeTimer);
    const banner=el('songStatus');
    banner.classList.add('headphone-reminder');
    banner.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M3 16v-4a9 9 0 0 1 18 0v4"/><rect x="3" y="12" width="5" height="9" rx="2"/><rect x="16" y="12" width="5" height="9" rx="2"/></svg><span><strong>Use headphones</strong> <small></small></span>';
    banner.querySelector('small').textContent=ready?'Chord match ready':'Starting chord match…';
    banner.hidden=false;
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
    updateSongMeter();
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
  const routine=window.GuitarRoutineSession;
  function songStep(){
    const state=routine?.read();
    return routine?.inExercise(state)?state:null;
  }
  function playbackTimer(on){
    const state=songStep();
    if(state&&(state.deadline!==null)!==on)routine.toggle(state);
  }
  // Wait for the native catalog instead of assuming a particular demo ID.
  let intro=null;
  window.introSongs=(mode,replay=false)=>{
    intro={mode,replay};
    el('songsTab').click();
  };
  function leaveSongs(){
    intro=null;
    practiceRequest=null;
    if(current){library();send('close');}
    scheduleSync();
    active=false;el('songs').hidden=true;
    document.body.classList.remove('routine-songs');
    window.dispatchEvent(new Event('guitar-routine-change'));
  }
  window.leaveRoutineSongs=path=>{leaveSongs();window.practiceGo(path);};
  let heardInput=false;
  let matching=false,matched=new Set(),routineMatch=false;
  let matchKey='';
  // The native matcher shifts pitches and reports the original shape name.
  function matchShift(){
    return songCapo() || (sheet?.analysis?.shift ?? current.chordAnalysis?.shift ?? 0);
  }
  function recordMatch(index,correct){
    GuitarProgress.song.match(index,correct);
    if(!document.body.classList.contains('routine-songs'))return;
    const setting=[current.id,el('songSpeed').value];
    const shift=matchShift();
    if(shift)setting.push(shift);
    PracticeScore.record('match',correct?100:0,setting,index);
  }
  function matchOptions(){
    return {names:[...new Set(changes.map(c=>c.name))],shift:matchShift()};
  }
  function match(enabled){
    matching=enabled;
    el('chordMatch').setAttribute('aria-pressed',String(enabled));
    if(enabled){
      matched.clear();heardInput=false;
      headphoneReminder(false);
      const options=matchOptions();matchKey=JSON.stringify(options);send('match',options);
    }else{
      GuitarProgress.song.finishMatch();
      send('match',null);status('');
    }
    if(current)drawBars();
  }
  let resetForMatch=false;
  el('chordMatch').onclick=()=>{
    routineMatch=false;
    if(!playing){match(!matching);return;}
    if(resetForMatch)return;
    // Wait for the player's pause acknowledgement before arming the mic.
    resetForMatch=true;
    send('pause');
  };
  function heard(name){
    if(!matching)return;
    if(['failed','denied','unsupported'].includes(name)){
      routineMatch=false;match(false);
      status(name==='unsupported'?'No supported chords in this sheet.':name==='denied'?'Allow microphone access in Settings.':'Microphone unavailable.');
      return;
    }
    if(name==='ready'){headphoneReminder(true);return;}
    if(!playing)return;
    const index=changes.findLastIndex(c=>c.time<=t-(.128+mobileTiming.seconds())*parseFloat(el('songSpeed').value));
    if(name)heardInput=true;
    if(index>=0&&name){
      const correct=name===changes[index].name;
      if(correct)matched.add(index);
      recordMatch(index,correct);
    }
    status('Heard '+name+'  ·  '+matched.size+' / '+changes.length+' matched');
  }
  document.addEventListener('visibilitychange',()=>{if(document.hidden){resetForMatch=false;if(matching)match(false);}});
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
    if(!playing&&routineMatch&&!matching&&changes.length)match(true);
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
      const {anchor,bar,pulses,meter}=beatGrid(),rate=parseFloat(el('songSpeed').value);
      const beat=bar/(meter.endsWith('/8')?pulses/3:pulses);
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
  const trackLabels={original:'Original',backing:'Backing Track',vocals:'Vocals Only'};
  const notice=el('trackNotice');
  let noticeTimer;
  function hideTrackNotice(){
    clearTimeout(noticeTimer);
    notice.hidden=true;
  }
  function nextTrack(name){
    const available=Object.keys(trackLabels).filter(key=>current[key==='original'?'audioFile':key+'File']);
    return available[(available.indexOf(name)+1)%available.length];
  }
  function showTrack(name,announce){
    const label=trackLabels[name], next=nextTrack(name);
    const button=el('vocals');
    songIcon('vocals',name==='vocals'?'soloVoice':'mic',
      next===name?label:label+' · Switch to '+trackLabels[next],name==='backing');
    button.classList.toggle('solo-active',name==='vocals');
    el('trackSelect').value=name;
    if(!announce)return;
    clearTimeout(noticeTimer);
    notice.querySelector('span').replaceChildren(button.querySelector('svg').cloneNode(true));
    notice.querySelector('strong').textContent=label;
    notice.hidden=false;
    noticeTimer=setTimeout(hideTrackNotice,2000);
  }
  el('vocals').onclick=()=>send('track',nextTrack(el('trackSelect').value));
  function setTools(open){
    el('sheetBar').hidden=!open;
    el('extra').setAttribute('aria-expanded',String(open));
    songIcon('extra',el('sheetBar').hidden?'expand':'collapse',el('sheetBar').hidden?'Show tools':'Hide tools');
  }
  el('extra').onclick=()=>{
    setTools(el('sheetBar').hidden);
    requestAnimationFrame(refreshView);
  };
  window.resolveSuggestions=step=>{
    if(!step.songs?.length)return;
    const normalize=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/\s*[-–—]\s*chords\s*$/,'').replace(/[^\p{L}\p{N}]+/gu,'');
    const names=new Map(),byId=new Map(items.map(s=>[s.id,s]));
    for(const song of items){
      const k=normalize(song.title);
      if(k)names.set(k,names.has(k)?null:song);
    }
    const titles=new Map();
    for(const id of step.songs){
      const title=step.songTitles?.[id];
      const song=byId.get(id)||names.get(normalize(title));
      titles.set(song?.id??id,song?.title||title||'Unavailable song');
    }
    step.songs=[...titles.keys()];step.songTitles=Object.fromEntries(titles);
  };
  const songSlots=()=>practiceAccess.slots('songs',items);
  const songFor=id=>items.find(s=>s.id===id||s.auto===id);
  function availableSong(id){
    const song=songFor(id);
    if(!song||songSlots().status(song.id)==='open')return true;
    if(songSlots().status(song.id)==='choose')songPicker.present(song.id);
    else practiceAccess.restrict('lockedSong',()=>send('open',id));
    return false;
  }
  window.routineSongs=()=>items.map(({id,title})=>({id,title}));
  window.refreshRoutineSongs=()=>send('list');
  let allSongs=false;
  function render() {
    const query=el('songSearch').value.trim().toLocaleLowerCase();
    const state=songStep(),step=state?.plan.steps[state.index];
    const suggested=new Set(['match','song'].includes(step?.kind)?step.songs:[]);
    const byId=new Map(items.map(s=>[s.id,s]));
    const source=!allSongs&&suggested.size?[...suggested].map(id=>byId.get(id)||{
      id,title:step.songTitles?.[id]||'Unavailable song',missing:true
    }):items;
    const rows=source.filter(s=>s.title.toLocaleLowerCase().includes(query));
    rows.sort((x,y)=>Number(!!x.missing)-Number(!!y.missing)||Number(star(y))-Number(star(x)) ||
      (el('songSort').value==='recent' ? recent(y)-recent(x) : 0) || x.title.localeCompare(y.title));
    el('songCount').textContent=rows.filter(s=>!s.missing).length+' offline';
    const list=el('songRows');
    list.replaceChildren();
    if(suggested.size){
      const header=document.createElement('div'),toggle=document.createElement('button');
      header.className='song-suggestions';
      header.textContent=allSongs?'All songs':'Suggested songs';
        toggle.textContent=allSongs?'Suggestions':'All songs';
        toggle.onclick=()=>{allSongs=!allSongs;el('songSearch').value='';render();};
      header.append(toggle);
      list.append(header);
    }
    if (!rows.length) {
      const hint=document.createElement('p');
      hint.style.padding='12px';
      hint.textContent=items.length ? 'No matching songs.' : 'Tap + to add a song.';
      list.append(hint);
    }
    const slots=songSlots();
    if(items.some(s=>slots.status(s.id)==='choose')){
      const hint=document.createElement('button');
      hint.onclick=()=>songPicker.present();
      hint.className='free-choice';
      hint.textContent=slots.remaining===2?'Choose your two Free songs  ›':'Choose one more Free song  ›';
      list.append(hint);
    }
    if(active&&!current)songPicker.sync();
    for (const song of rows) {
      const row=document.createElement('div'), favourite=document.createElement('button');
      const title=document.createElement('button'), info=document.createElement('small');
      row.dataset.songId=song.id;row.className='song-row'; favourite.className='star'; title.className='song-name';
      if(song.missing){
        row.classList.add('missing-song');
        title.disabled=true;title.dir='auto';title.textContent=song.title;
        info.textContent='Not in library';
        row.append(title,info);list.append(row);continue;
      }
      favourite.textContent=star(song)?'★':'☆';
      favourite.setAttribute('aria-label','Favourite '+song.title);
      favourite.setAttribute('aria-pressed',String(star(song)));
      favourite.onclick=()=>{edits.put(song.id,'favourite',!star(song));render();};
      title.textContent=song.title;
      title.dir='auto';
      const access=slots.status(song.id);
      if(access!=='open'){
        const badge=document.createElement('span');
        badge.className='song-access';
        badge.textContent=access==='choose'?'Choose':'🔒 Pro';
        title.prepend(badge);
        favourite.disabled=true;
      }
      title.onclick=()=>{if(availableSong(song.id))send('open',song.id)};
      row.append(favourite,title);
      info.textContent=[song.backing?'Backing':'',song.pages?song.pages+' pp':'',song.duration?time(song.duration):''].filter(Boolean).join(' · ');
      row.append(info);

      const more=document.createElement('button');
      more.className='manage-song';more.textContent='•••';
      more.setAttribute('aria-label','Manage '+song.title);
      more.onclick=()=>manage(song);
      row.append(more);
      list.append(row);
    }
  }
  function offerLibraryTour(){
    if(!active||songStep()||load('libraryTour')||el('songSearch').value||
       items.length!==2||!items.every(song=>song.demo))return;
    const list=el('songRows'),add=el('songImport');
    featureTour.start({
      title:'SONGS',
      steps:[
        ['demos','Try a demo song','Tap either demo to follow the chords or play along with the backing track.'],
        ['songImport','Add your own songs','Tap + to add a song. You can include lyrics, a chord sheet or a backing track.']
      ],
      observe:[list,add],
      rect(id){
        if(id==='songImport')return add.getBoundingClientRect();
        if(items.length!==2||!items.every(song=>song.demo))return null;
        const first=list.firstElementChild.getBoundingClientRect();
        const last=list.lastElementChild.getBoundingClientRect();
        return new DOMRect(first.left,first.top,first.width,last.bottom-first.top);
      },
      visit(id,done){if(done)save('libraryTour',true)}
    });
  }
  let practiceRequest=null;
  function requestPractice(song,picker=null){
    const selected=pref(song.id).sheet;
    const sheet=selected==='simple'||(song.auto&&selected===song.auto)?selected:'main';
    practiceRequest={song,picker};
    if(!picker)status('Reading song chords…');
    send('practiceSource',{id:song.id,sheet});
  }
  window.practiceSongs=()=>{
    const slots=songSlots();
    return items.map(({id,title})=>({id,title,locked:slots.status(id)!=='open',saved:!!SongPractice.savedFor(id)}));
  };
  window.choosePracticeSong=(id,picker)=>{
    const song=songFor(id);
    if(!song)return picker.finish('Unavailable song');
    if(syncing)return picker.finish('Wait for sync to finish.');
    if(!availableSong(id))return picker.finish();
    const saved=SongPractice.savedFor(id);
    if(saved){
      if(SongPractice.openSaved(saved,false)===false)picker.finish('Unable to open this routine. Check device storage.');
      return;
    }
    requestPractice(song,picker);
  };
  function preparePractice(data){
    if(practiceRequest?.song.id!==data.id)return;
    const {song,picker}=practiceRequest;
    practiceRequest=null;
    if(picker){
      if(!picker.visible())return;
      if(!songFor(song.id)||songSlots().status(song.id)!=='open')return picker.finish('Unavailable song');
    }else if(!active||current||!availableSong(song.id))return;
    const audio=String(data.audio||'').toLowerCase();
    const rhythm=edits.timeline(song.id,'rhythm',audio,data.rhythmClock)||data.rhythm;
    const rows=edits.timeline(data.owner,data.simple?'simpleTimeline':'mainTimeline',
      String(data.sheetAudio||'').toLowerCase(),data.clock)||data.changes||[];
    const chords=rows.filter(c=>c.name);
    GuitarChordViewer.setSheet(song.id,[],chords);
    const selected=chords.map(c=>({name:GuitarChordViewer.alternate(c.name)}));
    if(picker){
      if(!SongPractice.analyse(selected).chords.length)return picker.finish('No playable chords on this sheet.',true);
      picker.finish();
    }else status('');
    SongPractice.show(song,selected,songCapo(song.id),rhythm);
  }
  function manage(song){
    if(syncing)return status('Wait for sync to finish.');
    const dialog=el('manageSong');
    dialog.returnValue='';
    el('manageTitle').textContent=song.title;
    const editable=!song.demo&&song.revision&&(linked||libraryKey===phoneKey);
    const practice=SongPractice.savedFor(song.id);
    const access=songSlots().status(song.id);
    const action=el('songPracticeAction');
    const reprocess=el('reprocessSong'),confirm=el('confirmReprocess');
    const cancel=dialog.querySelector('[value=cancel]');
    const canReprocess=editable&&song.audio&&access==='open';
    function showActions(){
      el('manageHint').textContent='';
      action.hidden=false;
      el('chooseSong').hidden=access!=='choose';
      reprocess.hidden=!canReprocess;
      el('removeSong').hidden=!editable;
      confirm.hidden=el('confirmRemove').hidden=true;
    }
    showActions();
    action.disabled=access!=='open'||!!songStep();
    action.textContent=practice?'Open Practice':'Generate Practice';
    reprocess.onclick=()=>{
      if(!canReprocess)return;
      el('manageHint').textContent=window.androidBack||AddSong.device==='Android device'?
        'Recheck chords and tempo on this device. Existing vocal and backing tracks are kept.':
        'Update vocals, chords, lyrics and PDF timing in place. A supplied backing track is kept.';
      action.hidden=reprocess.hidden=el('removeSong').hidden=true;
      confirm.hidden=false;
      cancel.focus();
    };
    cancel.onclick=dialog.oncancel=event=>{
      if(confirm.hidden)return;
      event.preventDefault();
      showActions();
      reprocess.focus();
    };
    el('removeSong').onclick=()=>{
      el('manageHint').textContent=!linked?'Remove this song from this '+AddSong.device+'? This can’t be undone. Your original files stay unchanged.':'Remove this song from the shared library on all synced devices? A copy stays in Guitar Lab → Recovery. Your source files stay unchanged.';
      action.hidden=el('chooseSong').hidden=el('reprocessSong').hidden=el('removeSong').hidden=true;
      el('confirmRemove').textContent=linked?'Remove everywhere':'Remove';
      el('confirmRemove').hidden=false;
      dialog.querySelector('[value=cancel]').focus();
    };
    dialog.onclose=()=>{
      if(dialog.returnValue==='choose'){
        songPicker.present(song.id);return;
      }
      if(dialog.returnValue==='practice'&&!action.disabled){
        if(syncing)return status('Wait for sync to finish.');
        if(practice){
          if(SongPractice.openSaved(practice)===false)status('Unable to open this routine. Check device storage.');
          return;
        }
        requestPractice(song);
        return;
      }
      if(!editable||!['remove','reprocess'].includes(dialog.returnValue))return;
      if(dialog.returnValue==='reprocess'&&(!canReprocess||confirm.hidden))return;
      if(syncing)return status('Wait for sync to finish.');
      busy(true);
      if(dialog.returnValue==='reprocess')showWork();
      send(dialog.returnValue==='remove'?'removeSong':'reprocess',{id:song.id,revision:song.revision});
    };
    dialog.showModal();
  }
  const tips=[
    ['focus','Change views','Tap here to switch between the PDF sheet and the chord view with lyrics and finger positions.'],
    ['sheetScroll','Tap a PDF chord','Tap a chord on the sheet to see its fingering. Select “Choose alternate chord” to play a different chord in its place.'],
    ['vocals','Switch tracks','Tap the microphone to cycle through Original, Backing Track and Vocals Only when available.'],
    ['notesButton','Song notes','Tap the pencil to set the capo, add a lesson or write notes. You can also save images and riffs here.']
  ];
  const seenTips=new Set(load('tour')||[]);
  let tourTimer;
  function startTour(replay=false){
    clearTimeout(tourTimer);
    tourTimer=0;
    if(!current||(!replay&&(songStep()||playing)))return;
    const rect=id=>id==='sheetScroll'?GuitarChordViewer.visibleChord():el(id).getBoundingClientRect();
    const steps=tips.filter(([id])=>(replay||!seenTips.has(id))&&!el(id).disabled&&el(id).getClientRects().length&&rect(id));
    featureTour.start({title:'SONG PLAYER',steps,rect,
      observe:['songs','songPlayer','transport',...tips.map(([id])=>id)].map(el),
      visit(id,done,skip){
        if(skip)tips.forEach(([key])=>seenTips.add(key));
        else seenTips.add(id);
        save('tour',[...seenTips]);
      }
    });
  }
  el('replaySongTour').onclick=()=>{el('iconGuide').close();startTour(true)};
  function offerTour(){
    if(!el('focus').hidden&&!seenTips.has('sheetScroll')){
      // Native PDF pages arrive after the song. Don't block a tour on a failed PDF.
      tourTimer=setTimeout(()=>startTour(),1800);
    }else startTour();
  }
  function library() {
    GuitarProgress.song.reset();
    if(playing)GuitarProgress.activity(false);
    clearTimeout(tourTimer);
    tourTimer=0;
    featureTour.close();
    el('importDone').close();
    if(playing)playbackTimer(false);
    playing=false;routineMatch=false;resetForMatch=false;
    if(matching)match(false);
    ChordFocusNeck.pause(el('songNeck'));
    resetSheet();
    lockBar();
    hideTrackNotice();
    current=null;mainLines=null;sheet=null;
    el('songPlayer').hidden=true;
    el('library').hidden=false;
    el('songTitle').translate=true;el('songTitle').textContent='Songs';
    el('extra').hidden=true;el('songMeter').textContent='';finishCount(false);
    el('songImport').hidden=false;
    for(const id of ['focus','sheetMode','songGuide','notesButton']) el(id).hidden=true;
    render();
  }
  function focused(value) {
    el('songPlayer').classList.toggle('focused',value);
    songIcon('focus',value?'sheet':'neck',value?'Show PDF':'Show chords');
    el('focus').dataset.label=value?'PDF':'Chords';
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
        songId:current.id,capo:songCapo()});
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
    if (!following || resizeTimer || pinching()) return;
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
    const autoMatch=routineMatch&&changes.length&&!document.hidden;
    if(matching&&!autoMatch)match(false);
    if(autoMatch&&(!matching||matchKey!==JSON.stringify(matchOptions())))match(true);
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
    if(resizeTimer||pinching())return;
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
      if(playing&&matching&&heardInput&&index===chordIndex+1&&chordIndex>=0)
        recordMatch(chordIndex,false);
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
  const capoSelect=el('songCapo');
  for(let fret=1;fret<=12;fret++)capoSelect.add(new Option('Fret '+fret,String(fret)));
  function songCapo(id=current?.id){
    const fret=id && pref(id).capo;
    return Number.isInteger(fret)&&fret>0&&fret<=12?fret:0;
  }
  const rhythmForm=el('songRhythmForm'), bpmField=el('songBpm'), signature=el('songSignature');
  const feedback=el('rhythmFeedback');
  for(const meter of songMeters)signature.add(new Option(meter,meter));
  function fillRhythm(){
    const r=playerRhythm();
    bpmField.value=r?.bpm||'';
    signature.value=songMeters.includes(r?.meter)?r.meter:'4/4';
    rhythmForm.querySelector('[type=submit]').disabled=!recording();
    feedback.textContent=!recording()?'Song audio is required to save rhythm.':
      'Applies to the whole song. Playback speed stays the same.';
  }
  const rhythmDialog=el('songRhythmDialog');
  el('editRhythm').onclick=()=>{fillRhythm();rhythmDialog.showModal();};
  el('cancelRhythm').onclick=()=>rhythmDialog.close();
  rhythmForm.oninput=()=>{feedback.textContent='Tap Save rhythm to apply changes.';};
  rhythmForm.onsubmit=event=>{
    event.preventDefault();
    if(!current||!recording())return;
    const base=playerRhythm()||{}, bpm=bpmField.valueAsNumber, meter=signature.value;
    // Keep bar anchors and any variation in the setting the user left alone.
    const points=(base.points||[]).map(p=>({...p,
      bpm:bpm===base.bpm?p.bpm:bpm,meter:meter===base.meter?p.meter:meter}));
    const rhythm={...base,bpm,meter,confirmed:true,points};
    if(!validRhythm(rhythm)){feedback.textContent='Check the tempo and time signature.';return;}
    const original=originalBar()||(validRhythm(base)?base:undefined);
    if(!edits.put(current.id,'rhythm',{audio:recording(),original,rhythm},current.rhythmClock?.at)){
      feedback.textContent='Could not save rhythm. Please try again.';return;
    }
    barButton.hidden=!current.audioFile;
    updateSongMeter();
    drawBars();
    rhythmDialog.close();
  };
  function updateSongMeter(){
    const capo=songCapo(), rhythm=playerRhythm();
    capoSelect.value=String(capo);
    const meter=el('songMeter');
    meter.textContent=[rhythm?.meter,rhythm?.bpm && rhythm.bpm+' BPM'].filter(Boolean).join(' · ');
    if(capo){
      const badge=document.createElement('strong');
      badge.textContent='Capo '+capo;
      meter.append(meter.textContent?' · ':'',badge);
    }
  }
  capoSelect.onchange=()=>{
    if(!current)return;
    const settings=pref(current.id), old=songCapo();
    settings.capo=Number(capoSelect.value);
    if(save('prefs',prefs)===false)settings.capo=old;
    updateSongMeter();
    refreshView();
  };
  function open(song) {
    GuitarProgress.song.reset();
    if(playing)GuitarProgress.activity(false);
    lockBar();
    hideTrackNotice();
    current=song;sheet=null;el('sharePdf').hidden=true;
    const step=songStep();
    routineMatch=step?.plan.steps[step.index].kind==='match';
    if(!song.rhythmClock&&validRhythm(song.rhythm)&&!load(baselineKey()))save(baselineKey(),song.rhythm);
    barButton.hidden=!song.audioFile||!validRhythm(playerRhythm());
    songIcon('barTap','bar','Bar starts now');
    el('sheetBar').scrollLeft=0;
    resetForMatch=false;t=pages=0; mainLines=null; playing=dragging=muted=false;
    a=b=null;loop();
    resetSheet();
    applyZoom();
    sheet=null;
    el('extra').hidden=false;setTools(false);
    updateSongMeter();
    countSetting();
    el('songTitle').translate=false;el('songTitle').textContent=song.title;
    el('songImport').hidden=el('library').hidden=true;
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
    el('vocals').disabled=[song.audioFile,song.backingFile,song.vocalsFile].filter(Boolean).length<2;
    el('focus').hidden=!song.pdfFile;
    el('follow').disabled=!song.cues?.length;
    follow(!!song.cues?.length);
    el('transport').hidden=!song.audioFile && !song.backingFile;
    el('trackSelect').disabled=el('vocals').disabled;
    el('songSpeed').value='1×';
    el('songVolume').value=100;songIcon('songMute','sound','Mute');
    songIcon('playSong','play','Play');


    status('');
    marks=[]; changes=[];
    focused(!song.pdfFile);
    changeTimeline();
  }
  let openingImport=null;
  const importTitles=new Map();
  const importKey=title=>title.trim().normalize('NFC').toLowerCase();
  function openFromImport(id,source){
    if(!availableSong(id))return;
    openingImport={id,source};
    send('open',id);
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
    el('songFolder').disabled=value;
    el('importConfirm').disabled=value||!choice.value;
  }
  const cloud=el('cloudSetup');
  let choosingCloud=false,cloudFolder='';
  function presentCloud(){
    el('cloudCurrent').textContent=linked?'Current folder · '+cloudFolder:'';
    el('cloudChange').hidden=!linked;el('cloudKeep').hidden=linked;
    el('cloudChoose').textContent=linked?'Change cloud folder':'Choose cloud folder';
    if(!cloud.open)cloud.showModal();
    cloud.scrollTop=0;
  }
  el('openCloud').onclick=()=>{presentCloud();cloudPractice.sync(true)};
  cloud.oncancel=e=>{if(choosingCloud)e.preventDefault()};
  el('cloudLater').onclick=()=>cloud.close();
  function cloudBusy(value){
    choosingCloud=value;
    for(const id of ['cloudChoose','cloudLater'])el(id).disabled=value;
  }
  el('cloudChoose').onclick=()=>{
    if(syncing){el('cloudStatus').textContent='Please wait for song sync to finish.';return}
    cloudBusy(true);
    el('cloudStatus').textContent='Choose a folder in Files.';
    busy(true);send('choose',edits.packet());
  };
  window.addEventListener('practice-restored',({detail})=>{
    for(const id of ['roomNoise','practiceClicks']){
      const input=el(id),saved=localStorage.getItem('practice.'+id);
      if([...input.options].some(o=>o.value===saved))input.value=saved;
    }
    if(detail.has('songs.prefs'))Object.assign(prefs,load('prefs'));
    if(detail.has('songs.order'))el('songSort').value=load('order')||'az';
    if(detail.has('songs.lyricPaper'))paperColor(load('lyricPaper')!==false);
    const restored=load('pdfZoom');
    if(detail.has('songs.pdfZoom')&&restored>=.5&&restored<=3){zoom=restored;applyZoom()}
    if(active&&!current)render();
  });
  const plans=GuitarPlans(send);
  const songPicker=practiceAccess.selector('songs',()=>items,render);
  function refreshLocks(){
    if(document.body.classList.contains('routine-songs')&&!practiceAccess.canRun(routine?.read()?.plan.id)){
      window.leaveRoutineSongs('/routines.html?mine=1');return;
    }
    if(current&&songSlots().status(songFor(current.id)?.id||current.id)!=='open'){send('close');library();}
    else if(active&&!current)render();
  }
  window.addEventListener('plan-changed',refreshLocks);
  window.addEventListener('practice-restored',refreshLocks);
  window.songEvent = ({type,data}) => {
    if(type==='plan')return plans.receive(data);
    if(type==='cloudPractice')return cloudPractice.receive(data);
    if(type==='cloudState'){
      linked=data.linked;cloudFolder=data.folder;phoneKey=data.phone||'';
      if(data.device)AddSong.device=data.device;
      el('addPhoneName').textContent='On this '+AddSong.device;
      selectLibrary(data.library);
      cloudPractice.connect(linked?data.library:'');
      return;
    }
    if(choosingCloud){
      if(type==='progress')el('cloudStatus').textContent=data;
      if(['error','done','cancel'].includes(type)){
        cloudBusy(false);
        el('cloudStatus').textContent=type==='error'?String(data):'';
        if(type==='done')cloud.close();
      }
    }
    if(type==='practiceSource')return preparePractice(data);
    if(type==='error'||type==='cancel'){
      practiceRequest?.picker?.finish(type==='error'?'Unable to read song chords.':'');
      practiceRequest=null;
    }
    if(type==='add')return adding.receive(data);
    if(type==='progress' && work.open)el('songStep').textContent=data;
    if(type==='imports'){
      busy(false);
      if(!importBox.open)return;
      el('folderName').textContent=data.folder;
      el('changeFolder').hidden=false;
      const title=n=>n.replace(/^[.*]\//,'');
      const inLibrary=n=>importTitles.has(importKey(title(n)));
      // Offer new songs first.
      const names=[...data.songs].sort((a,b)=>inLibrary(a)-inLibrary(b));
      songFiles=new Map((data.details||[]).map(d=>[d.name,d]));
      const fresh=names.filter(n=>!inLibrary(n)).length;
      choice.replaceChildren(...names.map(n=>{
        const label=!/^[.*]\//.test(n)&&names.includes('./'+title(n))?'Import / '+title(n):title(n);
        return new Option(label+(inLibrary(n)?' · In library':''),n);
      }));
      if(names.includes(returnToSong))choice.value=returnToSong;
      returnToSong='';
      importState(fresh?fresh+' new '+(fresh===1?'song':'songs')+' found':'No new songs yet. Put each song’s folder inside '+data.folder+', then open this screen again. Cloud files can take a few minutes to arrive.');
      return;
    }
    if(type==='timingRoute')return mobileTiming.route(data);
    if (['error','cancel','done'].includes(type)){
      busy(false);
      if(queued){const next=queued;queued=null;create(...next);return;}
      if(adding.result(type,data))return;
      if(importBox.open){
        if(type==='error')importState(String(data));
        else if(linked)loadChoices();
        else importState(folderHint);
      }else if(pendingSync){pendingSync=false;scheduleSync();}
    }
    if(type==='imageList'){
      if(data.saved)scheduleSync(350);
      if(current?.id===data.id){
        if(data.images)current.images=data.images;
        notebook.imageList(data);
      }
      return;
    }
    if(type==='edits'){
      const before=current && timelineSource().rows;
      edits.receive(data);
      if(current){updateSongMeter();barButton.hidden=!current.audioFile||!validRhythm(playerRhythm());drawBars();}
      if(current && JSON.stringify(before)!==JSON.stringify(timelineSource().rows))changeTimeline();
      notebook.refreshShared();
      if(active&&!current)render();
      return;
    }
    if (type==='list') {
      selectLibrary(data.library);
      // Match folder names against the full catalog before grouping alternate sheets.
      importTitles.clear();
      for(const song of data.songs){
        const key=importKey(song.title);
        importTitles.set(key,importTitles.has(key)?null:song.id);
      }
      items=families(data.songs);linked=data.linked;
      plans.library(data.songs);
      // Older routine steps held IDs only. Remember titles while the files are available.
      function rememberTitles(plans){
        const before=JSON.stringify(plans);
        for(const plan of plans)for(const step of plan.steps)resolveSuggestions(step);
        return before!==JSON.stringify(plans);
      }
      try{
        const key='guitar.saved-routines.v1',plans=JSON.parse(localStorage.getItem(key)||'[]');
        if(rememberTitles(plans))localStorage.setItem(key,JSON.stringify(plans));
        const session=routine?.read();
        if(session&&rememberTitles([session.plan]))routine.save(session);
      }catch{/* Library browsing still works if device storage is full. */}
      window.dispatchEvent(new Event('routine-library'));
      if(active&&!syncing)scheduleSync();
      if(current)refreshLocks();
      else if(active&&el('featureTour').open)render(); // Keep the current tip during sync.
      else if(active&&intro){
        library();
        if(intro.mode==='import'){
          intro=null;
          el('songImport').click();
          if(adding.open)el('addPhone').click();
        }else if(!intro.id){
          const demo=items.find(s=>s.demo&&s.backing)||items.find(s=>s.demo);
          if(demo){intro.id=demo.id;send('open',demo.id);}
          else {intro=null;window.firstMinute.noDemo();}
        }
      }else {library();offerLibraryTour();}
      return;
    }
    if (!active) return;
    if(type==='imported'){
      if(!current && data && !importBox.open && !adding.open){
        openFromImport(data,'new');
      }
      return;
    }
    if(type==='error'||type==='cancel'){
      openingImport=null;
      if(intro&&!intro.started)intro=null;
    }
    if(type==='song'){
      const imported=openingImport?.id===data.id ? openingImport?.source : null;
      openingImport=null;
      // Reimporting the same files reuses the ID of the removed song.
      if(imported==='new' && pref(data.id).capo){
        pref(data.id).capo=0;
        save('prefs',prefs);
      }
      if(songSlots().status(songFor(data.id)?.id||data.id)!=='open'){send('close');library();return;}
      open(data);
      if(imported){
        window.firstMinute?.completedStep('song');
        importDone(imported);
      }else if(intro?.id===data.id){
        intro.started=true;
        focused(true);
        if(innerHeight>innerWidth){
          const tip='This practice view is designed for landscape.';
          status(tip);
          setTimeout(()=>{if(intro?.started&&el('songStatus').textContent===window.GuitarI18n.text(tip))status('');},3600);
        }
        if(data.backingFile)send('track','backing');
        send('play');
      }
      else offerTour();
    }
    if(type==='error')el('sheetMode').disabled=false;
    if (type==='cancel') status('');
    if(type==='error')status(data);
    if(type==='done'){
      const {imported,skipped,retryEdits}=data;
      if(retryEdits||skipped){
        const issues=[];
        if(retryEdits)issues.push('Shared edits incomplete');
        if(skipped)issues.push(skipped+' '+(skipped===1?'song':'songs')+' skipped');
        status(issues.join(' · ')+' · Reopen Songs to retry');
      }else if(!current){
        status(imported?imported+' '+(imported===1?'song':'songs')+' imported':'');
        if(imported)importNoticeTimer=setTimeout(()=>status(''),2500);
      }
    }
    if (!current) return;
    if(type==='sheet'&&(data.key===el('sheetMode').value||(!sheet&&data.key==='main'))){
      resetSheet();sheet=data;el('sharePdf').hidden=false;current.cues=data.cues||[];changeTimeline();
    }
    if(type==='barTime'&&press&&data.tap===press.tap){
      press.sample=data;
      if(press.released)finishBar();
    }
    if(type==='heard')heard(data);
    if(type==='riffList'&&data.id===current.id)current.riffs=data.riffs;
    if(type==='riffResult'){notebook.riffResult(data);if(data.saved||data.removed)scheduleSync(900);}
    if(type==='attachment') notebook.receive(data);
    if (type==='track') {
      showTrack(data.name,data.announce);
      el('seekSong').max=data.duration;
      el('length').textContent=time(data.duration);
    }
    if (type==='clock') {
      if(!intro?.replay){
        GuitarProgress.song.clock(data.t,data.playing,Number(el('seekSong').max)||current.duration);
        if(playing!==data.playing)GuitarProgress.activity(data.playing);
      }
      if(playing&&!data.playing&&matching&&!resetForMatch)match(false);
      if (data.playing && !playing) { pref(current.id).played=Date.now();save('prefs',prefs); }
      if(playing!==data.playing)playbackTimer(data.playing);
      playing=data.playing;
      if(playing&&el('songStatus').classList.contains('headphone-reminder'))status('');
      songIcon('playSong',playing?'pause':'play',playing?'Pause':'Play');
      displayTime(data.t);notebook.clock(data);
      if(intro?.started&&window.firstMinute.played(data.t,playing)){
        leaveSongs();showHome();window.firstMinute.finish('song');
        return;
      }
      if(resetForMatch&&!playing){
        resetForMatch=false;
        send('seek',0);
        match(true);
      }
    }
    if (type==='page') {
      if (data.id && data.id.replaceAll('-','').toLowerCase()!==current.id) return;
      if(data.key&&data.key!==sheet?.key)return;
      const blank=images[data.number-1];
      if(blank?.redrawing){
        blank.redrawing=false;
        blank.src='data:image/jpeg;base64,'+data.image;
        return;
      }
      if(data.number!==images.length+1)return;
      pages=data.total;addLines(data);
      const img=new Image();
      if(sheet?.generated)img.classList.add('auto-sheet');
      img.alt='Chord sheet page '+data.number;
      img.decoding='sync'; // Never show an undecoded, empty page.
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
          // The first sheet after launch can draw without any ink. Every generated
          // page has text, so ask for an empty one again.
          let ink=false;
          for(let i=0;i<rgba.length&&!ink;i+=4)ink=rgba[i+3]>0&&rgba[i]<160;
          const tries=img.redraws||0;
          if(!ink&&tries<4){
            img.redraws=tries+1;
            canvas.width=canvas.height=0;
            setTimeout(()=>{
              if(!current||!images.includes(img))return;
              img.redrawing=true;send('page',data.number);
            },150*(tries+1));
            return;
          }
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
        if(tourTimer&&images.length===pages&&images.every(page=>page.naturalWidth))startTour();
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
  // Rotation reports several intermediate sizes. Follow the latest cue once settled.
  let resizeTimer=0;
  window.addEventListener('resize',()=>{
    clearTimeout(resizeTimer);
    resizeTimer=setTimeout(()=>{
      resizeTimer=0;
      if(!current)return;
      refreshView();
      if(following && pages && !marks[highlightIndex(chordIndex)]?.hit && current.cues?.[cueIndex])
        positionSheet(current.cues[cueIndex]);
    },150);
  });
  el('songsTab').onclick=()=>{
    songPicker.reset();
    allSongs=false;
    el('songSearch').value='';
    currentPage='songs';active=true;
    el('homeMenu').hidden=true; el('songs').hidden=false;
    status(''); library(); send('list');
    const session=songStep(),block=session?.plan.steps[session.index];
    const id=block?.directSong&&block.songs?.[0];
    if(id&&songFor(id)&&availableSong(id))send('open',id);
  };
  el('songBack').onclick=()=>{
    if(intro){leaveSongs();showHome();return;}
    if (current) { send('close');status('');library();scheduleSync();return; }
    leaveSongs();showHome();
  };
  const importBox=el('importDialog'),choice=el('importChoice'),info=el('importInfo');
  const examples=document.querySelectorAll('#importHelp .fileExample');
  function showExample(selected){
    for(const button of examples){
      const open=button===selected;
      button.setAttribute('aria-expanded',String(open));
      el(button.getAttribute('aria-controls')).hidden=!open;
    }
    if(selected)el(selected.getAttribute('aria-controls')).scrollIntoView({block:'nearest'});
  }
  for(const button of examples)button.onclick=()=>showExample(button.getAttribute('aria-expanded')==='true'?null:button);
  const help=el('importHelp'),track=el('guideTrack'),more=el('guideMore');
  function updateGuide(){
    const range=help.scrollHeight-help.clientHeight;
    track.hidden=range<=1;
    more.hidden=range-help.scrollTop<=1;
    if(track.hidden)return;
    const thumb=track.firstElementChild;
    const height=Math.max(18,track.clientHeight*help.clientHeight/help.scrollHeight);
    thumb.style.height=height+'px';
    thumb.style.top=(track.clientHeight-height)*Math.min(1,Math.max(0,help.scrollTop/range))+'px';
  }
  const guideSize=new ResizeObserver(updateGuide);
  guideSize.observe(help);
  guideSize.observe(el('importCopy'));
  help.addEventListener('scroll',updateGuide,{passive:true});
  more.onclick=()=>help.scrollBy({top:Math.max(48,help.clientHeight-44),behavior:'smooth'});
  const folderHint='Choose a cloud folder you can also open on your computer. Tap ⓘ for instructions.';
  function explain(show){
    showExample(null);
    el('importGuide').hidden=help.hidden=!show;
    if(show)help.scrollTop=0;
    info.setAttribute('aria-expanded',String(show));
  }
  let songFiles=new Map(),returnToSong='';
  function copyTitle(title){
    let n=2,candidate;
    do{
      const suffix=' ('+(n++)+')';
      candidate=title.slice(0,200-suffix.length).replace(/[\uD800-\uDBFF]$/,'').trimEnd()+suffix;
    }while(importTitles.has(importKey(candidate)));
    return candidate;
  }
  function existingSong(){
    return importTitles.get(importKey(choice.value.replace(/^[.*]\//,'')));
  }
  function updateImportAction(){
    const existing=existingSong();
    el('importConfirm').textContent=existing?'Open existing':'Add song';
    el('importCopySong').hidden=!existing;
    el('importCopySong').disabled=syncing;
    const files=songFiles.get(choice.value);
    el('importFiles').hidden=!files&&!existing;
    if(existing){
      el('importFiles').textContent='New copy: “'+copyTitle(choice.selectedOptions[0].value.replace(/^[.*]\//,''))+'”';
      return;
    }
    if(files)el('importFiles').textContent='MP3 ✓ · '+(files.pdf?'Chord sheet ✓'+(files.lyrics?' · Lyrics ✓':''):files.lyrics?'Lyrics ✓ · No chord sheet. Add a PDF for better chords.':'No chord sheet or lyrics yet. You can paste lyrics next.');
  }
  choice.onchange=updateImportAction;
  function importState(message){
    updateImportAction();
    el('importEmpty').textContent=message;
    el('importEmpty').hidden=!message;
    // Keep the song list in place once a folder is chosen, even when it is empty.
    if(linked&&!choice.value)choice.replaceChildren(new Option(syncing?'Looking for songs…':'No songs found',''));
    choice.disabled=!choice.value;
    choice.hidden=el('choiceLabel').hidden=!linked;
    el('importWhere').hidden=linked;el('importSwitch').hidden=!linked;
    el('importConfirm').disabled=syncing||!choice.value;
  }
  function loadChoices(){
    choice.replaceChildren();songFiles.clear();
    importState('Looking for songs…');
    if(!syncing){busy(true);send('imports');}
  }
  info.onclick=()=>explain(el('importHelp').hidden);
  el('songFolder').onclick=()=>{
    if(syncing)return;
    explain(false);
    busy(true);importState('Choose a folder in Files.');send('choose',edits.packet());
  };
  if(host)window.addEventListener('load',()=>send('cloudState'),{once:true});
  function resumeSync(){if(pendingSync&&!syncing){pendingSync=false;scheduleSync();}}
  const adding=AddSong({send,time,copyTitle,exists:title=>importTitles.get(importKey(title)),closed:resumeSync,
    open:id=>{openFromImport(id,'existing');resumeSync();},
    computer:fromComputer,
    create});
  // A background sync can be running. Start as soon as it ends.
  let queued=null;
  function create(action,value){
    el('songSearch').value='';
    if(syncing){queued=[action,value];showWork();return;}
    busy(true);showWork();send(action,value);
  }
  el('songImport').onclick=()=>plans.add(()=>adding.start());
  function fromComputer(source=''){
    returnToSong=source;
    choice.replaceChildren();songFiles.clear();
    el('folderName').textContent=linked?'Select folder again':'Choose folder';
    el('changeFolder').hidden=true;
    // Only the info button opens the instructions.
    explain(false);
    importState(linked?'':folderHint);
    importBox.returnValue='';importBox.showModal();importBox.scrollTop=0;
    if(linked)loadChoices();
  }
  importBox.onclose=()=>{
    const copy=importBox.returnValue==='copy';
    if((!copy&&importBox.returnValue!=='import')||!choice.value||syncing){
      if(pendingSync&&!syncing){pendingSync=false;scheduleSync();}
      return;
    }
    el('songSearch').value='';
    const existing=existingSong();
    if(existing&&!copy){
      openFromImport(existing,'existing');
      if(pendingSync){pendingSync=false;scheduleSync();}
      return;
    }
    const files=songFiles.get(choice.value);
    const label=choice.value.replace(/^[.*]\//,'');
    const title=copy?copyTitle(label):label;
    if(files&&!files.lyrics&&!files.pdf)return adding.words(choice.value,title,copy);
    create('import',copy?{name:choice.value,title}:choice.value);
  };
  el('songSearch').oninput=render;
  el('songSort').value=load('order')||'az';
  el('songSort').onchange=()=>{save('order',el('songSort').value);render();};
  const notebook=SongNotes({send,save,load,time,loop,playerRhythm,edits:{
    read:(...args)=>edits.read(...args),put:(...args)=>edits.put(...args)
  }});
  el('seeImages').addEventListener('click',()=>scheduleSync(250));
  function openNotes(){
    if(matching)match(false);
    send('refreshRiffs');
    notebook.open(current,t,playing);
  }
  // The song is ready behind this message. Tapping outside just shows it.
  const doneBox=el('importDone');
  function importDone(source){
    el('importDoneTitle').textContent=source==='existing'?'Already in your library':'Import done';
    el('importDoneSong').textContent=current.title;
    doneBox.showModal();
    doneBox.focus();
  }
  el('importPlay').onclick=()=>{doneBox.close();if(current&&!playing)startPlay();};
  el('importDetails').onclick=()=>{doneBox.close();if(current)openNotes();};
  doneBox.onclick=e=>{if(e.target===doneBox)doneBox.close();};
  el('notesButton').onclick=()=>openNotes();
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
  el('sharePdf').onclick=()=>{
    const song=current,displayed=sheet;
    function share(){
      if(song&&displayed&&current===song&&sheet===displayed)
        send('sharePdf',{id:song.id,key:displayed.key});
    }
    if(!practiceAccess.restrict('pdf',share))share();
  };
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
