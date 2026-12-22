function SongNotes({send,save,load,time,loop,playerRhythm,edits}) {
  const el=id=>document.getElementById(id), dialog=el('songNotes');
  // On landscape iPhones the web view can be narrower than the CSS viewport.
  function fitDialog(){
    const host=el('songs').getBoundingClientRect();
    const viewport=window.visualViewport;
    const width=Math.min(host.width,document.documentElement.clientWidth,viewport?.width||Infinity);
    const height=Math.min(host.height,document.documentElement.clientHeight,viewport?.height||Infinity);
    dialog.style.setProperty('--notes-width',Math.floor(width-16)+'px');
    dialog.style.setProperty('--notes-height',Math.floor(height-16)+'px');
  }
  const resize=()=>{if(dialog.open)fitDialog();};
  new ResizeObserver(resize).observe(el('songs'));
  window.visualViewport?.addEventListener('resize',resize);
  window.addEventListener('resize',resize);
  const tabs=['readNotes','seeImages','seeRiffs','seeAdvanced'];
  let song,kind,index,page,pages,zoom,ticket=0,previewing=false,returnTime=0;
  const riff=()=>song.riffs?.[index];
  const shared=el('sharedText');
  function refreshShared(){
    if(!song)return;
    refreshLesson();
    if(!shared.hidden)return;
    shared.value=edits.read(song.id,'notes')??song.notes??'';
    el('originalNotes').textContent=shared.value;
  }
  function sharedEditing(on){
    shared.hidden=!on;
    el('originalNotes').hidden=on;
    songIcon('editShared',on?'done':'notes',on?'Done':'Edit shared notes');
    if(on)shared.focus();
    else {shared.blur();refreshShared();}
  }
  el('editShared').onclick=()=>sharedEditing(shared.hidden);
  shared.oninput=()=>edits.put(song.id,'notes',shared.value);
  const lessonForm=el('lessonForm'), address=el('lessonAddress'), watch=el('watchLesson');
  const lessonLink=()=>validLessonLink(edits.read(song.id,'lessonUrl')??song.lessonUrl);
  function refreshLesson(){
    const linked=!!lessonLink();
    watch.classList.toggle('hasLesson',linked);
    watch.querySelector('span').textContent=linked?'Watch Lesson':'Add Lesson';
    el('removeLessonLink').hidden=!linked;
  }
  function showLessonEditor(on){
    lessonForm.hidden=!on;
    watch.parentElement.hidden=on;
    el('lessonError').textContent='';
    address.value=on?lessonLink():'';
    if(on){address.focus();address.select();}
    else address.blur();
  }
  watch.onclick=()=>{
    const url=lessonLink();
    if(url)send('lesson',url);
    else showLessonEditor(true);
  };
  const confirmRemoval=el('lessonConfirm');
  el('removeLessonLink').onclick=()=>{
    const id=song.id, url=lessonLink();
    el('removeLessonError').textContent='';
    el('unlinkLesson').onclick=()=>{
      if(song.id===id && url===lessonLink() && !edits.put(id,'lessonUrl','')){
        el('removeLessonError').textContent='Could not remove the link. Check available storage.';
        return;
      }
      confirmRemoval.close();
      refreshLesson();
      watch.focus();
    };
    confirmRemoval.showModal();
  };
  el('keepLesson').onclick=()=>confirmRemoval.close();
  el('cancelLesson').onclick=()=>showLessonEditor(false);
  lessonForm.onsubmit=e=>{
    e.preventDefault();
    const url=validLessonLink(address.value.trim());
    if(!url){
      el('lessonError').textContent='Enter a complete https:// link without login details.';
      address.focus();return;
    }
    if(!edits.put(song.id,'lessonUrl',url)){
      el('lessonError').textContent='Could not save the link. Check available storage.';return;
    }
    showLessonEditor(false);refreshLesson();watch.focus();
  };
  function stopRiff(){
    if(!previewing)return;
    previewing=false;
    send('pause');send('seek',returnTime);loop();
    songIcon('riffPlay','play','Loop riff');
    el('riffMark').hidden=true;
  }
  function setZoom(value){
    zoom=Math.max(1,Math.min(4,value));
    el('mediaPaper').style.width=zoom*100+'%';
    el('mediaFit').textContent=Math.round(zoom*100)+'%';
  }
  function controls(){
    const number=kind==='images'?Math.min(index+1,pages):page;
    el('mediaPrev').disabled=number<=1;
    el('mediaNext').disabled=number>=pages;
    el('mediaCount').textContent=number+' / '+pages;
  }
  let cursor=0,viewKey='';
  const view=el('riffView');
  function configure(){
    const r=kind==='riffs' && riff();
    view.hidden=!r;
    if(!r){view.replaceChildren();return;}
    viewKey='riffView.'+song.id+'.'+r.id;
    const modes=['pdf'];
    if(r.notes?.length)modes.push('neck');
    if(r.tabText?.trim())modes.push('text');
    const labels={pdf:'PDF',neck:'Animate',text:'Text tab'};
    const show=mode=>{
      view.value=mode;
      view.disabled=modes.length===1;
      view.textContent=labels[mode]+(view.disabled?'':' ↻');
      const next=modes[(modes.indexOf(mode)+1)%modes.length];
      view.setAttribute('aria-label',view.disabled?'PDF':labels[mode]+', switch to '+labels[next]);
      view.onclick=()=>{show(next);save(viewKey,next);request();};
    };
    const previous=load(viewKey);
    show(modes.includes(previous)?previous:'pdf');
    cursor=r.start;
    const slider=el('riffSeek');
    slider.min=r.start;slider.max=r.end;slider.value=cursor;
    el('riffText').textContent=r.tabText||'';
  }
  function jump(t){
    cursor=Math.min(t,riff().end-.01);
    if(previewing)send('seek',cursor);
    paint();
  }
  el('riffSeek').oninput=e=>jump(+e.target.value);
  function paint(){
    if(!dialog.open||kind!=='riffs'||!riff()||view.hidden)return;
    const r=riff(),beat=(cursor-r.start)*r.bpm/60;
    el('riffSeek').value=cursor;
    if(view.value==='neck'){drawRiffNeck(r,cursor);return;}
    el('riffPlayerStatus').textContent='Bar '+(1+Math.floor(beat/(r.beatsPerBar||4)))+' · '+time(cursor);
  }
  window.addEventListener('resize',()=>requestAnimationFrame(paint));
  // Migrate earlier device-only additions on first viewing. Old hides stay private.
  let gallery=[],photoDB;
  async function photos(operation,write=false){
    if(!photoDB)photoDB=await new Promise((resolve,reject)=>{
      const db=indexedDB.open('song-images',1);
      db.onupgradeneeded=()=>db.result.createObjectStore('photos');
      db.onsuccess=()=>resolve(db.result);
      db.onerror=()=>reject(db.error);
    });
    return new Promise((resolve,reject)=>{
      const tx=photoDB.transaction('photos',write?'readwrite':'readonly');
      const result=operation(tx.objectStore('photos'));
      tx.oncomplete=()=>resolve(result.result);
      tx.onabort=()=>reject(tx.error);
    });
  }
  const addPhoto=el('addPhoto'),removePhoto=el('removePhoto'),picker=el('songPhotoFile');
  const confirmPhoto=el('confirmPhoto');
  songIcon('addPhoto','up','Add image');
  songIcon('removePhoto','trash','Remove image');
  function photoBusy(on){
    for(const button of [addPhoto,removePhoto,el('mediaPrev'),el('mediaNext')])button.disabled=on;
  }
  let hiddenPhotos=new Set(),pendingImage=null;
  function newKey(){
    return Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
  }
  function editImage(edit,legacy=null){
    pendingImage={ticket:++ticket,legacy};
    photoBusy(true);
    send('imageEdit',{id:song.id,ticket,...edit});
  }
  function rebuildGallery(){
    gallery=(song.images||[]).filter(i=>!hiddenPhotos.has(i.file));
    index=Math.max(0,Math.min(index,gallery.length-1));
    request();
  }
  async function imageList(data){
    const pending=pendingImage;
    if(data.ticket!=null && pending?.ticket===data.ticket){
      pendingImage=null;
      if(data.saved&&pending.legacy){
        try{await photos(store=>store.delete(pending.legacy),true);}catch{}
      }
    }
    if(!dialog.open||song.id!==data.id||el('seeImages').getAttribute('aria-selected')!=='true')return;
    if(data.ticket!=null && ticket!==data.ticket)return;
    if(data.ticket==null&&(pendingImage||confirmPhoto.open||addPhoto.disabled))return;
    if(data.error){rebuildGallery();el('photoError').textContent=data.error;return;}
    if(data.saved&&pending?.legacy)return loadGallery();
    const selected=data.saved?data.selected:gallery[index]?.imageKey;
    if(selected)index=Math.max(0,song.images.findIndex(i=>i.imageKey===selected));
    if(data.saved)setZoom(1);
    rebuildGallery();
  }
  async function loadGallery(){
    const id=song.id;
    hiddenPhotos=new Set();gallery=[];request();photoBusy(true);
    const version=ticket;
    try{
      const keys=await photos(store=>store.getAllKeys(IDBKeyRange.bound([id],[id,[]])));
      if(ticket!==version)return;
      hiddenPhotos=new Set(keys.filter(k=>k[1]==='hide').map(k=>k[2]));
      const legacy=keys.find(k=>k[1]==='add');
      if(legacy){
        const jpeg=await photos(store=>store.get(legacy));
        if(ticket!==version)return;
        const key=legacy.slice(2).map(n=>Math.floor(n<1?n*2**52:n).toString(16).padStart(16,'0')).join('');
        return editImage({key,jpeg},legacy);
      }
    }catch{
      if(ticket!==version)return;
      el('photoError').textContent='Device images unavailable.';
    }
    rebuildGallery();
  }
  addPhoto.onclick=()=>{picker.value='';picker.click();};
  picker.onchange=async()=>{
    const file=picker.files[0];if(!file)return;
    const token=++ticket,url=URL.createObjectURL(file);
    photoBusy(true);el('photoError').textContent='';
    try{
      const img=new Image();img.src=url;await img.decode();
      if(ticket!==token)return;
      const canvas=document.createElement('canvas'),scale=Math.min(1,3000/Math.max(img.width,img.height));
      canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale));
      const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.drawImage(img,0,0,canvas.width,canvas.height);
      const jpeg=canvas.toDataURL('image/jpeg',.94).split(',')[1];
      if(!jpeg||jpeg.length>11184812)throw Error();
      editImage({key:newKey(),jpeg});
    }catch{
      if(ticket===token){request();el('photoError').textContent='Could not save image. Check the file and available storage.';}
    }finally{URL.revokeObjectURL(url);}
  };
  removePhoto.onclick=()=>{
    el('photoQuestion').textContent='Remove image '+(index+1)+' from this song on all synced devices?';
    confirmPhoto.showModal();
  };
  el('keepPhoto').onclick=()=>confirmPhoto.close();
  el('deletePhoto').onclick=()=>{
    confirmPhoto.close();
    el('photoError').textContent='';
    editImage({key:gallery[index].imageKey,remove:true});
  };
  function request(){
    ticket++;
    const photosTab=kind==='images';
    const item=photosTab?gallery[index]:song[kind]?.[index];
    addPhoto.hidden=removePhoto.hidden=!photosTab;
    photoBusy(false);
    removePhoto.disabled=!item;
    el('mediaFit').hidden=photosTab&&!item;
    const image=el('mediaImage');
    image.hidden=el('riffMark').hidden=true;
    image.removeAttribute('src');
    const alternate=kind==='riffs'&&item&&view.value!=='pdf';
    el('noteMedia').classList.toggle('alternate',!!alternate);
    el('mediaFrame').hidden=!!alternate;
    el('riffStage').hidden=!alternate;
    el('riffNeck').toggleAttribute('hidden',view.value!=='neck');
    el('riffText').hidden=view.value!=='text';
    el('mediaTools').hidden=(!photosTab&&!item)||!!alternate;
    el('riffTools').hidden=kind!=='riffs';
    for(const id of ['riffPlay','editRiff','removeRiff','riffTimes','riffChoice'])el(id).hidden=!item;
    el('mediaMessage').textContent=item?'Loading…':'No '+kind+' saved for this song.';
    el('mediaFrame').scrollTo(0,0);
    if(!item){
      pages=0;controls();
      if(photosTab)el('mediaMessage').textContent='Tap + to add a song image.';
      return;
    }
    pages=photosTab?gallery.length:item.pages||1;
    if(kind==='riffs'){
      el('riffTimes').textContent=time(item.start)+' – '+time(item.end);
      el('riffPlay').disabled=!(item.end>item.start && (song.audioFile||song.backingFile));
    }
    if(alternate){paint();requestAnimationFrame(paint);return;}
    controls();
    send('attachment',{kind,index,imageKey:photosTab?item.imageKey:undefined,page,ticket});
  }
  function receive(data){
    if(data.ticket<0)return editor.attachment(data);
    if(!dialog.open||data.ticket!==ticket)return;
    if(data.pages)pages=data.pages;
    controls();
    el('mediaMessage').textContent=data.error||data.tab||'';
    if(data.image){
      const image=el('mediaImage');
      image.src='data:image/jpeg;base64,'+data.image;
      image.hidden=false;
    }
  }
  function choose(tab){
    stopRiff();ticket++;
    tabs.forEach((id,i)=>el(id).setAttribute('aria-selected',String(i===tab)));
    el('noteReading').hidden=tab!==0;
    el('noteAdvanced').hidden=tab!==3;
    el('noteMedia').hidden=tab!==1&&tab!==2;
    view.hidden=true;
    if(el('noteMedia').hidden)return;
    kind=tab===1?'images':'riffs';index=0;page=1;setZoom(1);
    if(tab===2){
      el('riffChoice').replaceChildren(...(song.riffs||[]).map((r,i)=>new Option(r.name||'Part '+(i+1),i)));
      songIcon('riffPlay','play','Loop riff');
    }
    el('photoError').textContent='';
    configure();
    if(tab===1)loadGallery();else request();
  }
  tabs.forEach((id,i)=>el(id).onclick=()=>choose(i));
  el('riffChoice').onchange=e=>{stopRiff();index=Number(e.target.value);page=1;setZoom(1);configure();request();};
  for(const [id,step] of [['mediaPrev',-1],['mediaNext',1]])el(id).onclick=()=>{
    stopRiff();
    if(kind==='images')index+=step;else page+=step;
    request();
  };
  const mediaPinching=pinchPaper(el('mediaFrame'),el('mediaPaper'),()=>zoom,setZoom);
  el('mediaFit').onclick=()=>setZoom(1);
  el('riffPlay').onclick=()=>{
    if(previewing)return stopRiff();
    const r=riff();previewing=true;
    send('loop',{a:r.start,b:r.end});send('seek',cursor>=r.end-.05?r.start:cursor);send('play');
    songIcon('riffPlay','pause','Stop riff');
  };
  function clock(data){
    editor.clock(data);
    if(!previewing||!data.playing)return;
    const r=riff(),beat=(data.t-r.start)*r.bpm/60;
    cursor=data.t;
    if(view.value!=='pdf'){paint();return;}
    const spots=(r.notes||[]).filter(n=>n.beat<=beat&&beat<n.beat+n.length&&n.spot).map(n=>n.spot);
    const spot=spots.length?{...spots[0]}:null;
    if(spot){
      spot.x=Math.min(...spots.map(n=>n.x));spot.y=Math.min(...spots.map(n=>n.y));
      spot.width=Math.max(...spots.map(n=>n.x+n.width))-spot.x;
      spot.height=Math.max(...spots.map(n=>n.y+n.height))-spot.y;
    }
    const mark=el('riffMark');
    mark.hidden=!spot;
    if(!spot)return;
    if(spot.page!==page){page=spot.page;request();return;}
    Object.assign(mark.style,{left:spot.x*100+'%',top:spot.y*100+'%',width:spot.width*100+'%',height:spot.height*100+'%'});
    const frame=el('mediaFrame');
    if(mediaPinching())return;
    if(mark.offsetTop<frame.scrollTop||mark.offsetTop+mark.offsetHeight>frame.scrollTop+frame.clientHeight)
      frame.scrollTop=mark.offsetTop-frame.clientHeight*.3;
  }
  el('closeNotes').onclick=()=>dialog.close();
  dialog.onclose=()=>{stopRiff();ticket++;el('mediaImage').removeAttribute('src');};
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stopRiff();});
  function open(item,t,playing,imported=false){
    pendingImage=null;song=item;returnTime=t;
    if(playing)send('pause');
    el('importSetup').hidden=!imported;
    el('importSetup').querySelector('strong').textContent=imported==='existing'
      ?'Already in library · No files replaced':'Song imported';
    sharedEditing(false);
    showLessonEditor(false);
    const previous=load('note.'+item.id)||'';
    el('legacyNotes').open=false;
    el('legacyNotes').hidden=!previous.trim();
    el('notePreview').textContent=previous;
    choose(0);fitDialog();dialog.showModal();el('noteReading').scrollTop=0;el('readNotes').focus({preventScroll:true});
  }
  const editor=RiffEditor(send,loop,part=>{
    const parts=song.riffs??=[];
    const i=parts.findIndex(r=>r.id===part.id);
    parts[i<0?parts.length:i]=part;
    choose(2);
    el('riffChoice').value=parts.findIndex(r=>r.id===part.id);
    el('riffChoice').dispatchEvent(new Event('change'));
  });
  const confirmRiff=el('confirmRiff');
  let removal=null,removeTicket=0;
  songIcon('removeRiff','trash','Remove riff');
  el('removeRiff').onclick=()=>{
    if(!riff()||removal)return;
    stopRiff();
    removal={song,id:riff().id,index};
    el('riffQuestion').textContent='Remove “'+(riff().name||'Part '+(index+1))+'” from this song?';
    confirmRiff.showModal();
  };
  confirmRiff.oncancel=()=>{removal=null;};
  el('keepRiff').onclick=()=>{removal=null;confirmRiff.close();};
  el('deleteRiff').onclick=()=>{
    confirmRiff.close();
    send('riffAction',{op:'remove',ticket:--removeTicket,meter:4,song:removal.song.id,id:removal.id});
  };
  function riffResult(data){
    if(!removal||data.ticket!==removeTicket)return editor.receive(data);
    const target=removal;
    removal=null;
    if(song!==target.song)return;
    if(data.removed!==target.id){el('photoError').textContent=data.error||'Could not remove riff.';return;}
    song.riffs=song.riffs.filter(r=>r.id!==target.id);
    if(dialog.open&&kind==='riffs'&&!el('noteMedia').hidden){
      choose(2);
      if(song.riffs.length&&target.index){
        el('riffChoice').selectedIndex=Math.min(target.index,song.riffs.length-1);
        el('riffChoice').dispatchEvent(new Event('change'));
      }
    }
  }
  songIcon('addRiff','up','Add riff');
  songIcon('editRiff','notes','Edit riff');
  el('addRiff').onclick=()=>{stopRiff();editor.open({...song,rhythm:playerRhythm()},null,returnTime);};
  el('editRiff').onclick=()=>{stopRiff();editor.open(song,riff(),returnTime);};
  return {open,receive,clock,imageList,refreshShared,riffResult};
}

function RiffEditor(send,loop,saved){
  const box=document.createElement('dialog');
  box.id='riffEditor';
  document.getElementById('songs').append(box);
  box.innerHTML=`
    <header><button id="rCancel" aria-label="Cancel riff edits">×</button><input aria-label="Riff name" placeholder="Riff name" id="rName" maxlength="120"><button id="rSave">Save</button></header>
    <nav>
      <button id="rReview">Review notes</button><button id="rEditTab">Edit tab</button><button id="rRefresh">Refresh PDF timing</button>
      <span id="rPages"><button id="rLeft">‹</button><span id="rCount"></span><button id="rRight">›</button></span>
      <span id="rZoom"><button id="rFitPage">Fit</button></span>
    </nav>
    <div id="rStage">
      <div id="rPaper"><div id="rSheet"><img id="rPdf" alt="Riff tab"><i hidden id="rMark"></i></div><pre id="rDraft" hidden></pre></div>
      <svg id="rNeck" hidden></svg>
      <section id="rPanel" hidden>
        <div><strong id="rTitle"></strong><button id="rDone">Done</button></div>
        <div id="rSource">
          <textarea aria-label="Tab text" id="rTab" wrap="off" spellcheck="false" autocapitalize="off" placeholder="Paste six lines from high e to low E"></textarea>
          <div><button id="rApply">Read tab</button><button id="rImage">Choose image</button></div>
          <input type="file" hidden accept="image/*" id="rFile">
          <img hidden id="rPhoto" alt="Imported tab">
        </div>
        <div id="rNotes">
      <div><label>Start (sec)<input id="rStart"></label><label>End (sec)<input id="rEnd"></label></div>
      <div><label>Tempo (BPM)<input id="rTempo"></label><label>Beats per bar<input id="rMeter"></label></div>
      <div><button id="rFit">Fit end to notes</button></div>
      <div><button id="rPrev" aria-label="Previous note">‹</button><select id="rIndex" aria-label="Note"></select><button id="rNext" aria-label="Next note">›</button></div>
      <fieldset id="rFields">
        <div><label>String<input id="rString"></label><label>Fret<input id="rFret"></label></div>
        <div><label>Beat offset<input id="rBeat"></label><label>Length (beats)<input id="rLength"></label></div>
        <label>Technique<select id="rTechnique"><option value="">Normal</option><option>mute</option><option>bend</option><option>slide</option><option>hammer</option><option>pull</option></select></label>
      </fieldset>
      <div><button id="rAdd">Add note</button><button id="rRemove">Remove note</button></div>
        </div>
        <small>Saves here and syncs with the linked library.</small>
      </section>
    </div>
    <div id="rLabels"><span id="rA"></span><span id="rHint" role="status"></span><span id="rB"></span></div>
    <div id="rRail"><div id="rBand"></div><i id="rCursor"></i><button id="rFrom" aria-label="Drag start A">↑</button><button id="rTo" aria-label="Drag end B">↑</button></div>
    <footer>
      <button id="rLoop" aria-label="Play loop">▶</button><output id="rTime"></output>
      <input id="rSeek" type="range" step=".001" aria-label="Riff position">
      <select id="rSpeed" aria-label="Playback speed"></select>
      <button id="rSound" aria-label="Mute">♪</button><input type="range" id="rVolume" aria-label="Volume" min="0" max="100">
      <button id="rAnimate">Animation</button>
    </footer>
    <div role="status" id="rStatus"></div>
  `;
  const get=id=>box.querySelector('#r'+id),value=id=>get(id).valueAsNumber;
  const status=t=>get('Status').textContent=t;
  const keys=['String','Fret','Beat','Length','Technique'];
  for(const id of ['Start','End','Tempo','Meter',...keys.slice(0,4)]){
    Object.assign(get(id),{type:'number',step:'any',inputMode:'decimal'});
  }
  let page,zoom,position,animated,attachmentId=0,reference,segment,previewSource;
  const timeLabel=n=>{
    const ms=Math.round(n*1000);
    return Math.floor(ms/60000)+':'+String(Math.floor(ms/1000)%60).padStart(2,'0')+'.'+String(ms%1000).padStart(3,'0');
  };
  const main=id=>document.getElementById('song'+id);
  function panel(mode){
    stop();
    get('Panel').hidden=!mode;
    get('Notes').hidden=mode!=='notes';
    get('Source').hidden=mode!=='tab';
    get('Title').textContent=mode==='notes'?'Review notes':'Edit tab';
    get('Panel').scrollTop=0;
    if(!mode)update();
  }
  get('Review').onclick=()=>panel('notes');
  get('EditTab').onclick=()=>panel('tab');
  get('Done').onclick=()=>dirty?get('Apply').click():panel('');
  function paperScale(n){
    zoom=Math.max(1,Math.min(5,n));
    get('Sheet').style.width=100*zoom+'%';
    get('FitPage').textContent=zoom===1?'Fit':Math.round(zoom*100)+'%';
  }
  const pinching=pinchPaper(get('Paper'),get('Sheet'),()=>zoom,paperScale);
  get('FitPage').onclick=()=>paperScale(1);
  function sheet(n){
    page=n;attachmentId--;
    const pages=part.pages||1;
    get('Pages').hidden=pages<=1;
    get('Count').textContent=n+'/'+pages;
    get('Left').disabled=n===1;get('Right').disabled=n===pages;
    get('Paper').scrollTo(0,0);
    get('Pdf').removeAttribute('src');
    get('Draft').hidden=!!previewSource;
    get('Sheet').hidden=!previewSource;
    if(!previewSource){get('Draft').textContent=part.tabText||'Add tab text or choose an image.';return;}
    if(scan){get('Pdf').src=get('Photo').src;return;}
    send('attachment',{kind:'riffs',index:song.riffs.findIndex(r=>r.id===part.id),page,ticket:attachmentId});
  }
  function attachment(data){
    if(!box.open||data.ticket!==attachmentId)return;
    if(data.image)get('Pdf').src='data:image/jpeg;base64,'+data.image;
    else status(data.error||'No PDF available.');
  }
  get('Left').onclick=()=>sheet(page-1);
  get('Right').onclick=()=>sheet(page+1);
  function paint(at){
    if(!segment)return;
    position=Math.max(segment.a,Math.min(segment.b,at));
    get('Time').textContent=timeLabel(position);
    get('Seek').value=position;
    get('Cursor').style.left=100*position/segment.duration+'%';
    if(animated){drawRiffNeck(part,position,box);return;}
    const beat=(position-segment.a)*part.bpm/60;
    const spots=part.notes.filter(n=>n.spot&&beat>=n.beat&&beat<n.beat+n.length).map(n=>n.spot);
    const mark=get('Mark');
    mark.hidden=!spots.length||!previewSource;
    if(mark.hidden)return;
    if(playing&&page!==spots[0].page)sheet(spots[0].page);
    const here=spots.filter(s=>s.page===page);
    if(!here.length){mark.hidden=true;return;}
    const x=Math.min(...here.map(s=>s.x)),y=Math.min(...here.map(s=>s.y));
    Object.assign(mark.style,{left:x*100+'%',top:y*100+'%',width:100*(Math.max(...here.map(s=>s.x+s.width))-x)+'%',height:100*(Math.max(...here.map(s=>s.y+s.height))-y)+'%'});
    if(playing&&zoom>1&&!pinching())mark.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  function update(){
    const range=timing();if(!range)return;
    const {a,b}=range,duration=song.duration||b;
    segment={a,b,duration};
    Object.assign(part,{start:a,end:b,bpm:value('Tempo')||90});
    get('A').textContent='A · '+timeLabel(a);get('B').textContent='B · '+timeLabel(b);
    get('Hint').textContent=part.notes.length+' notes · drag arrows to adjust';
    Object.assign(get('Seek'),{min:a,max:b});
    const left=100*a/duration+'%',right=100*b/duration+'%';
    get('From').style.left=get('Band').style.left=left;
    get('To').style.left=right;get('Band').style.width=100*(b-a)/duration+'%';
    get('Animate').disabled=!part.notes.length;
    get('Refresh').disabled=!reference?.length;
    paint(position);
  }
  for(const [id,start] of [['From',true],['To',false]]){
    const handle=get(id);
    function move(seconds){
      const {a,b,duration}=segment;
      const target=start?Math.max(0,Math.min(b-.01,seconds)):Math.min(duration,Math.max(a+.01,seconds));
      get(start?'Start':'End').value=target.toFixed(3);
      position=start?target:a;update();
    }
    let origin,initial;
    handle.onpointerdown=e=>{
      stop();origin=e.clientX;initial=start?segment.a:segment.b;
      handle.setPointerCapture(e.pointerId);
    };
    handle.onpointermove=e=>{
      if(handle.hasPointerCapture(e.pointerId))move(initial+(e.clientX-origin)*segment.duration/get('Rail').clientWidth);
    };
    handle.onkeydown=e=>{
      if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();move((start?segment.a:segment.b)+(e.key==='ArrowLeft'?-.01:.01));}
    };
  }
  get('Seek').oninput=e=>{paint(+e.target.value);if(playing)send('seek',position);};
  get('Animate').onclick=()=>{
    animated=!animated;
    get('Paper').hidden=animated;get('Neck').toggleAttribute('hidden',!animated);
    get('Animate').textContent=animated?'PDF':'Animation';
    get('Zoom').hidden=animated;get('Pages').hidden=animated||!(part.pages>1);
    update();
  };
  get('Refresh').onclick=()=>{
    stop();
    try{
      part=RiffNoteTiming.refresh(part,reference);
      select(idx);update();status('Reference timing restored. Save to keep it.');
    }catch(e){status(e.message);}
  };
  get('Speed').innerHTML=main('Speed').innerHTML;
  get('Speed').onchange=()=>{main('Speed').value=get('Speed').value;main('Speed').onchange({target:main('Speed')});};
  function sound(){
    const muted=main('Mute').title==='Unmute';
    songIcon('rSound','sound',muted?'Unmute':'Mute',muted);
    get('Volume').value=muted?0:main('Volume').value;
  }
  get('Volume').oninput=()=>{main('Volume').value=get('Volume').value;main('Volume').oninput();sound();};
  get('Sound').onclick=()=>{main('Mute').click();sound();};
  function clock(data){if(box.open&&playing&&data.playing)paint(data.t);}
  let part,song,t,idx,scan,rewrite,pending,playing,dirty,serial=0;
  function stop(){
    if(playing){send('pause');send('seek',t);loop();playing=false;}
    songIcon('rLoop','play','Play loop');
  }
  function busy(op){
    pending=op;
    for(const node of box.querySelectorAll('nav,#rStage,footer,#rRail'))node.inert=!!op;
    get('Save').disabled=!!op;
    get('Cancel').disabled=op==='save';
  }
  function call(op,data){
    busy(op);status(op==='scan'?'Reading image…':op==='save'?'Saving…':'Reading tab…');
    send('riffAction',{op,ticket:++serial,meter:value('Meter'),...data});
  }
  function select(i){
    const notes=part.notes;
    idx=Math.max(0,Math.min(i,notes.length-1));
    get('Index').replaceChildren(...notes.map((n,j)=>new Option((j+1)+' / '+notes.length+' · S'+n.string+' · '+n.fret,j)));
    get('Index').selectedIndex=idx;
    get('Prev').disabled=!idx;
    get('Next').disabled=idx>=notes.length-1;
    get('Fields').hidden=get('Remove').disabled=!notes.length;
    if(notes.length)for(const key of keys)get(key).value=notes[idx][key.toLowerCase()]??'';
  }
  function open(item,r,initialTime){
    song=item;t=initialTime;scan=null;dirty=rewrite=playing=false;serial++;busy('');status('');
    const start=t<song.duration-.1?t:0;
    part=r?JSON.parse(JSON.stringify(r)):{id:crypto.randomUUID?.()||Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,"0")).join(""),name:'',start,end:Math.min(song.duration||Infinity,start+15),
      bpm:song.rhythm?.bpm||90,beatsPerBar:parseInt(song.rhythm?.meter)||4,notes:[],textBased:true,pages:1};
    part.notes??=[];
    get('Title').textContent=r?'Edit riff':'Add riff';
    for(const [id,v] of Object.entries({Name:part.name,Start:+part.start.toFixed(3),End:+part.end.toFixed(3),Tempo:part.bpm,Meter:part.beatsPerBar||4,Tab:part.tabText||'',File:''}))get(id).value=v;
    get('Photo').hidden=true;get('Photo').removeAttribute('src');
    reference=structuredClone(part.pdfTiming||part.notes);
    previewSource=!!r;position=part.start;animated=false;segment=null;
    get('Neck').setAttribute('hidden','');get('Paper').hidden=get('Zoom').hidden=false;
    get('Animate').textContent='Animation';
    get('Speed').value=main('Speed').value;sound();
    paperScale(1);sheet(1);
    get('Loop').disabled=!(song.audioFile||song.backingFile);
    select(0);box.showModal();panel(r?'':'tab');update();
  }
  get('Cancel').onclick=()=>box.close();
  box.oncancel=e=>{if(pending==='save')e.preventDefault();};
  box.onclose=()=>{serial++;stop();};
  get('Index').onchange=e=>select(+e.target.value);
  get('Prev').onclick=()=>select(idx-1);
  get('Next').onclick=()=>select(idx+1);
  for(const key of keys)get(key).oninput=e=>{
    rewrite=true;
    part.notes[idx][key.toLowerCase()]=key==='Technique'?e.target.value:e.target.valueAsNumber;
  };
  get('Photo').onclick=e=>{
    const n=part.notes[idx];if(!scan||!n)return;
    const rect=e.target.getBoundingClientRect();
    n.spot={page:1,x:Math.max(0,Math.min(.97,(e.clientX-rect.left)/rect.width-.015)),
      y:Math.max(0,Math.min(.92,(e.clientY-rect.top)/rect.height-.04)),width:.03,height:.08};
    status('Position updated for note '+(idx+1)+'.');
  };
  get('Add').onclick=()=>{
    const n=part.notes[idx];
    part.notes.splice(n?idx+1:0,0,{beat:n?n.beat+n.length:0,length:n?.length||.5,string:n?.string||1,fret:0,technique:''});
    rewrite=true;select(n?idx+1:0);
  };
  get('Remove').onclick=()=>{part.notes.splice(idx,1);rewrite=true;select(idx);};
  function fit(){
    const beats=Math.max(0,...part.notes.map(n=>n.beat+n.length));
    if(beats&&value('Tempo')>0)get('End').value=Math.min(song.duration||Infinity,value('Start')+60*beats/value('Tempo')).toFixed(3);
  }
  get('Fit').onclick=fit;
  function timing(){
    const a=value('Start'),b=value('End');
    if(a>=0&&b>a&&b<=(song.duration||Infinity))return {a,b};
    status('Check the start and end against the song duration.');
  }
  get('Loop').onclick=()=>{
    if(playing)return stop();
    const range=timing();if(!range)return;
    if(position>=range.b-.01||position<range.a)position=range.a;
    send('loop',range);send('seek',position);send('play');playing=true;songIcon('rLoop','pause','Pause loop');
  };
  get('Tab').oninput=()=>dirty=true;
  get('Apply').onclick=()=>call('parse',{text:get('Tab').value});
  get('Image').onclick=()=>get('File').click();
  get('File').onchange=async e=>{
    const file=e.target.files[0];if(!file)return;
    const token=++serial,url=URL.createObjectURL(file),img=new Image();
    busy('image');status('Opening image…');
    try{
      img.src=url;await img.decode();if(token!==serial)return;
      const canvas=document.createElement('canvas'),scale=Math.min(1,2500/Math.max(img.width,img.height));
      canvas.width=img.width*scale;canvas.height=img.height*scale;
      const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.drawImage(img,0,0,canvas.width,canvas.height);
      get('Photo').src=canvas.toDataURL('image/jpeg',.92);
      get('Photo').hidden=true;
      call('scan',{photo:get('Photo').src.split(',')[1]});
    }catch{if(token===serial){busy('');status('Could not open this image.');}}
    finally{URL.revokeObjectURL(url);}
  };
  function readImage(glyphs){
    const center=g=>g.spot.x+g.spot.width/2;
    let column,beat=-.5;
    return glyphs.sort((a,b)=>a.system-b.system||center(a)-center(b)).map(g=>{
      if(!column||g.system!==column.system||center(g)-center(column)>.01){column=g;beat+=.5;}
      return {...g,beat,length:.5};
    });
  }
  function receive(data){
    if(!box.open||data.ticket!==serial)return;
    busy('');
    if(data.error)return status(data.error);
    if(data.saved){stop();box.close();saved(data.saved);return;}
    scan=data.scan||null;dirty=false;rewrite=!!scan;part.textBased=!scan;
    part.notes=scan?readImage(data.glyphs):data.notes;
    if(scan){get('Tab').value='';get('Photo').hidden=false;}
    else get('Photo').hidden=true;
    part.tabText=get('Tab').value;
    reference=structuredClone(part.notes);previewSource=!!scan;part.pages=1;
    position=value('Start');select(0);fit();sheet(1);panel('');
    status(part.notes.length+' notes. Review pitches and timing before saving.');
  }
  get('Save').onclick=()=>{
    stop();
    const range=timing();if(!range)return;
    const meter=value('Meter'),bpm=value('Tempo'),name=get('Name').value.trim();
    if(!name)return status('Enter a riff name.');
    if(!(bpm>=20&&bpm<=300&&Number.isInteger(meter)&&meter>=1&&meter<=12))return status('Use 20–300 BPM and 1–12 beats per bar.');
    if(dirty){panel('tab');return status('Tap Read tab to review the new notes before saving.');}
    if(!part.notes.length&&part.textBased)return status('Paste a tab, select an image or add notes.');
    const seen=new Set();
    for(const [i,n] of part.notes.entries()){
      const key=n.beat+'/'+n.string;
      if(seen.has(key)||!(Number.isInteger(n.string)&&n.string>=1&&n.string<=6&&Number.isInteger(n.fret)&&n.fret>=0&&n.fret<=24&&n.beat>=0&&n.beat<=10000&&n.length>0&&n.length<=64)){
        panel("notes");select(i);return status('Check note '+(i+1)+' for invalid values or duplicate string and beat.');
      }
      seen.add(key);
    }
    part.pdfTiming=reference;
    Object.assign(part,{name,start:range.a,end:range.b,bpm,beatsPerBar:meter});
    const notes=part.notes.slice().sort((a,b)=>a.beat-b.beat||a.string-b.string);
    call('save',{part:{...part,notes},scan,rewrite});
  };
  return {open,receive,attachment,clock};
}
