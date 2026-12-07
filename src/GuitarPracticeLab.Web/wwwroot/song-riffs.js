(()=>{'use strict';
const $=id=>document.getElementById(id),ns='http://www.w3.org/2000/svg';let selected='',draft=null,baseline='',owner=null,page=1,listenOnly=false,playing=false,playRun=0,frame=0,lastDraw='',savedLoop=false,saving=false,saveFlight=null,segmentTimer=0,segmentPending=false,editorOpen=false,playerFromEditor=false,noteIndex=0,reviewPage=1,addingNote=false,targets=[],targetKey="",textPart=null;
$('notesDialog').querySelector('.dialoghead').append($('closeNotes'));
const clone=value=>JSON.parse(JSON.stringify(value));const dirty=()=>!!draft&&JSON.stringify(draft)!==baseline;
const message=text=>$('riffStatus').textContent=text;
const clock=time=>`${Math.floor(Math.max(0,time)/60)}:${(Math.max(0,time)%60).toFixed(3).padStart(6,'0')}`;
const pdfView=(prefix,onPick)=>RiffPdfView({view:$(prefix+'Viewport'),canvas:$(prefix+'Canvas'),page:$(prefix+'Page'),image:$(prefix==='riffPdf'?'riffPdf':'riffReviewPdf'),highlight:$(prefix==='riffPdf'?'riffPdfHighlight':'riffReviewHighlight'),zoomOut:$(prefix==='riffPdf'?'riffPdfOut':'riffReviewOut'),zoomIn:$(prefix==='riffPdf'?'riffPdfIn':'riffReviewIn'),fit:$(prefix==='riffPdf'?'riffPdfFit':'riffReviewFit'),onPick});
const mainPdf=pdfView('riffPdf'),reviewPdf=pdfView('riffReview',pickPdfNote);
const playerPdf=RiffPdfView({view:$('riffPlayerPdfViewport'),canvas:$('riffPlayerPdfCanvas'),page:$('riffPlayerPdfPage'),image:$('riffPlayerPdfImage'),highlight:$('riffPlayerPdfHighlight'),zoomOut:$('riffPlayerPdfOut'),zoomIn:$('riffPlayerPdfIn'),fit:$('riffPlayerPdfFit')});
let playerPage=1,referenceTime=NaN,availablePlayerViews=[];const playerViews=new Map();
function pdfUrl(number){return `${api}/${owner}/riffs/${draft.id}/page/${number}?v=crop-v3-${draft.revision}`;}
function current(){return (song?.riffs||[]).find(p=>p.id===selected);}
function timingHint(){if(!draft?.notes.length)return '';const last=draft.start+Math.max(...draft.notes.map(n=>n.beat+n.length))*60/draft.bpm;return last>draft.end+.05?`Some notes fall after B; the final note ends at ${clock(last)}.`:'';}

function setDraft(part){draft=part?{...clone(part),reviewed:true}:null;baseline=JSON.stringify(draft);page=1;fill();}
function fill(){
 const list=$('riffList');list.replaceChildren();for(const part of song?.riffs||[]){const row=document.createElement('div');row.className='riff-list-row';const title=document.createElement('strong');title.textContent=part.name;row.append(title);
  for(const [action,label,icon]of [['play','Play','play'],['edit','Edit','edit']]){const button=document.createElement('button');button.dataset.riffId=part.id;button.dataset.riffAction=action;button.setAttribute('aria-label',`${label} ${part.name}`);button.title=label;button.innerHTML=playerIcon(icon,label);button.disabled=action==='play'&&(!song.hasAudio||!part.notes?.length);button.onclick=()=>choose(part.id,action==='play');row.append(button);}list.append(row);
 }
 const has=!!draft;$('riffEmpty').hidden=!!song?.riffs?.length;$('riffList').hidden=editorOpen;$('riffListHeader').hidden=editorOpen;$('riffEditor').hidden=!editorOpen||!has;$('riffDetail').hidden=!has;
 if(has)$('riffEditorTitle').textContent=draft.name;
 if(!has)return;
 $('riffName').value=draft.name;$('riffBpm').value=draft.bpm;$('riffMeter').value=draft.beatsPerBar;renderPage();renderTimes();renderEvents();
 if(!editorOpen){message('');return;}
 message(draft.notes.length?`${draft.notes.length} notes · ${timingHint()||'drag the arrows to adjust the segment.'}`:draft.extractionMessage||'No readable tab notes found. Add notes in Review notes.');
}
async function open(force=false){editorOpen=false;if(owner===song?.id&&draft&&!force){fill();return;}if(force&&dirty()){message('Save or discard your edits before refreshing.');return;}owner=song?.id;
 try{const items=await request('',{cache:'no-store'});if(song?.id!==owner)return;const fresh=items.find(s=>s.id===owner);if(fresh)song.riffs=fresh.riffs||[];}catch(error){message(error.message);}
 if(!current())selected=song?.riffs?.[0]?.id||'';setDraft(current());
}
function renderPage(){if(!draft)return;mainPdf.setSource(pdfUrl(page));$('riffPage').textContent=`${page} / ${draft.pages}`;$('riffPagePrev').disabled=page<=1;$('riffPageNext').disabled=page>=draft.pages;}
function renderTimes(){if(!draft)return;$('riffRefreshTiming').hidden=!draft.notes.length;$('riffRefreshTiming').disabled=saving;$('riffExtract').hidden=draft.notes.length>0;$('riffExtract').disabled=saving||draft.notes.length>0;$('riffStartLabel').textContent=clock(draft.start);$('riffEndLabel').textContent=clock(draft.end);$('riffTrack').max=song.duration||1;$('riffTrack').value=audio.currentTime;$('riffTrackTime').textContent=clock(audio.currentTime);$('riffPlayOpen').disabled=!song.hasAudio||!draft.notes.length;$('riffListen').disabled=!song.hasAudio;
 const duration=song.duration||1,width=Math.max(1,$('riffSegment').clientWidth-44),start=width*draft.start/duration,end=width*draft.end/duration;
 $('riffClipBand').style.left=`${100*draft.start/duration}%`;$('riffClipBand').style.width=`${100*(draft.end-draft.start)/duration}%`;$('riffSegmentPosition').style.left=`${100*audio.currentTime/duration}%`;
 for(const [key,id]of [['start','riffStartHandle'],['end','riffEndHandle']]){const handle=$(id);handle.style.left=`${key==='start'?start:end}px`;handle.setAttribute('aria-valuenow',draft[key]);handle.setAttribute('aria-valuemin',key==='start'?0:(draft.start+.01).toFixed(2));handle.setAttribute('aria-valuemax',key==='start'?(draft.end-.01).toFixed(2):duration);handle.setAttribute('aria-valuetext',clock(draft[key]));}
}
$('riffPasteTab').onclick=()=>{textPart=null;$('riffTextTitle').textContent='Add text tab';$('riffTextSubmit').textContent='Add tab';$('riffTextName').value='';$('riffTextInput').value='';$('riffTextStatus').textContent='';openDialog('riffTextDialog');};
$('riffEditTab').onclick=async()=>{if(!draft||!await flushSegment()||dirty()&&!await save())return;textPart=clone(draft);$('riffTextTitle').textContent='Edit text tab';$('riffTextSubmit').textContent='Save tab';$('riffTextName').value=draft.name;$('riffTextInput').value=draft.tabText||'';$('riffTextStatus').textContent=draft.tabText?'PDF note and timing edits are included. Changing this text estimates new timing; A–B and tempo stay saved.':'No readable tab was found. Paste six-string tab to add the notes.';openDialog('riffTextDialog');};
$('riffTextCancel').onclick=()=>closeDialog('riffTextDialog');
$('riffTextSubmit').onclick=async()=>{
 const name=$('riffTextName').value.trim(),text=$('riffTextInput').value,id=song?.id;
 if(!id||!name||!text.trim()){$('riffTextStatus').textContent='Enter a riff name and six lines of tab.';return;}
 $('riffTextSubmit').disabled=true;$('riffTextStatus').textContent=textPart?'Saving tab…':'Adding tab…';
 try{const value=await request(textPart?`/${id}/riffs/${textPart.id}/text`:`/${id}/riffs/text`,{method:textPart?'PUT':'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,text,...(textPart?{revision:textPart.revision}:{})})});
  if(song?.id!==id)return;song.riffs=value.riffs;song.updated=value.updated;songs=songs.map(s=>s.id===id?{...s,riffs:value.riffs,updated:value.updated}:s);
  owner=id;selected=textPart?.id||value.riffs.find(r=>r.name===name)?.id||value.riffs.at(-1)?.id;editorOpen=true;setDraft(current());$('riffTextName').value='';$('riffTextInput').value='';closeDialog('riffTextDialog');message(`${draft.notes.length} notes · tab saved; review estimated timing on the PDF.`);textPart=null;
 }catch(error){$('riffTextStatus').textContent=error.message;}finally{$('riffTextSubmit').disabled=false;}
};
$('riffRefresh').onclick=async()=>{if(await flushSegment())await open(true);};
async function choose(id,playNow){if(!await flushSegment())return;if(dirty()&&!await save())return;stopSettingsAudio();selected=id;editorOpen=!playNow;setDraft(current());
 if(!playNow&&draft&&!draft.notes.length&&(draft.draftVersion||0)<4)await extract();
 if(playNow){await openPlayer(false);if($('riffPlayerDialog').open)await play();}
}
$('riffEditorBack').onclick=async()=>{if(!await flushSegment())return;if(dirty()&&!await save())return;stopSettingsAudio();editorOpen=false;fill();message('');};
$('riffPagePrev').onclick=()=>{if(page>1){page--;renderPage();}};$('riffPageNext').onclick=()=>{if(page<draft.pages){page++;renderPage();}};
for(const [id,key]of [['riffName','name'],['riffBpm','bpm'],['riffMeter','beatsPerBar']])$(id).onchange=()=>{if(draft)draft[key]=key==='name'?$(id).value:Number($(id).value);renderTimes();};
$('riffExtract').onclick=()=>extract();
$('riffRefreshTiming').onclick=async()=>{
 if(!draft||saving||!draft.notes.length)return;if(dirty()&&!await save())return;
 stopSettingsAudio();const id=owner,partId=draft.id,before=JSON.stringify(draft);$('riffRefreshTiming').disabled=true;message('Reading note timing from the PDF…');
 try{
  const fresh=await request(`/${id}/riffs/${partId}/note-targets`,{cache:'no-store'});
  if(owner!==id||draft?.id!==partId)return;
  if(JSON.stringify(draft)!==before){message('This riff changed while reading its PDF. Your edits were kept; try refreshing timing again.');return;}
  draft=RiffNoteTiming.refresh(draft,fresh);
  if(await save()){fill();message('PDF timing refreshed. Tempo and A–B were kept. '+timingHint());}
 }catch(error){message(error.message);}finally{if(owner===id&&draft?.id===partId)$('riffRefreshTiming').disabled=false;}
};

$('riffTrack').oninput=()=>{cancelSongStart();audio.currentTime=+$('riffTrack').value;renderTimes();};
async function extract(){if(!draft||saving)return;if(dirty()){message('Save or discard your edits before extracting notes.');return;}saving=true;$('riffExtract').disabled=true;message('Extracting notes automatically from the cropped PDF…');
 try{const value=await request(`/${owner}/riffs/${draft.id}/extract`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:draft.revision})});if(song?.id!==owner)return;song.riffs=value.riffs;setDraft(current());message(draft.notes.length?`${draft.notes.length} notes extracted automatically. Timing is estimated; review before playing.`:draft.extractionMessage||'No readable note numbers found. The PDF may be an image-only scan.');}catch(error){message(error.message);}finally{saving=false;$('riffExtract').disabled=!!draft?.notes.length;}}
let audition=null,auditionTimer=0,auditionLoop=false;
function stopSettingsAudio(){if(!audition)return;audition=null;clearInterval(auditionTimer);audio.pause();looping=auditionLoop;setSegmentIcon(false);update();tick();}
async function settingsPlay(mode,start,end){if(audition?.mode===mode){stopSettingsAudio();return;}stopSettingsAudio();cancelSongStart();audio.pause();auditionLoop=looping;looping=false;audio.currentTime=Math.max(0,Math.min(song.duration,start));const session={mode,end};audition=session;
 window.ChordFocusNeck?.pause($('stageDiagram'));
 try{await audio.play();if(audition!==session)return;if(mode==='segment')setSegmentIcon(true);auditionTimer=setInterval(()=>{if(song?.id!==owner||!$('notesDialog').open||$('notesPanelRiffs').hidden||audio.currentTime>=(session.mode==='segment'?draft.end:session.end)||audio.ended){const end=session.mode==='segment'?draft.end:session.end;if(audio.currentTime>=end)audio.currentTime=end;stopSettingsAudio();}renderTimes();},40);message(mode==='song'?'Playing song · mark A and B as you hear the riff.':mode==='segment'?'Playing the selected A–B segment.':'Playing around the selected boundary.');}catch(error){stopSettingsAudio();message(error.message);}}
function changeBoundary(key,value){if(!draft)return;draft[key]=+Math.max(key==='start'?0:draft.start+.01,Math.min(key==='start'?draft.end-.01:song.duration,value)).toFixed(2);if(audition&&audio.currentTime<draft.start)audio.currentTime=draft.start;renderTimes();segmentPending=true;clearTimeout(segmentTimer);segmentTimer=setTimeout(()=>void flushSegment(),400);message('Saving segment…');}
async function flushSegment(){clearTimeout(segmentTimer);if(!segmentPending)return true;return save();}
const segmentTrack=$('riffSegment');let edgeDrag=null;
segmentTrack.onpointerdown=e=>{if(!draft||!e.target.closest('.riff-segment-handle'))return;e.preventDefault();const box=segmentTrack.getBoundingClientRect(),time=(e.clientX-box.left-22)/Math.max(1,box.width-44)*song.duration,key=Math.abs(time-draft.start)<=Math.abs(time-draft.end)?'start':'end';edgeDrag={key,x:e.clientX,value:draft[key]};$(key==='start'?'riffStartHandle':'riffEndHandle').focus();segmentTrack.setPointerCapture(e.pointerId);};
const moveEdge=e=>{if(edgeDrag)changeBoundary(edgeDrag.key,edgeDrag.value+(e.clientX-edgeDrag.x)/Math.max(1,segmentTrack.clientWidth-44)*song.duration);};
segmentTrack.onpointermove=moveEdge;segmentTrack.onpointerup=e=>{if(!edgeDrag)return;moveEdge(e);edgeDrag=null;segmentTrack.releasePointerCapture(e.pointerId);void flushSegment();};segmentTrack.onpointercancel=segmentTrack.onlostpointercapture=()=>{if(edgeDrag){edgeDrag=null;void flushSegment();}};
for(const [id,key]of [['riffStartHandle','start'],['riffEndHandle','end']])$(id).onkeydown=e=>{const step=e.shiftKey?1:.1;if(['ArrowLeft','ArrowDown','ArrowRight','ArrowUp','Home','End'].includes(e.key)){e.preventDefault();changeBoundary(key,e.key==='Home'?0:e.key==='End'?song.duration:draft[key]+(['ArrowLeft','ArrowDown'].includes(e.key)?-step:step));}};
new ResizeObserver(renderTimes).observe($('riffSegment'));
function showReviewPage(center=false){if(!draft)return;reviewPage=Math.max(1,Math.min(draft.pages,reviewPage));reviewPdf.setSource(pdfUrl(reviewPage));$('riffReviewPageLabel').textContent=`${reviewPage} / ${draft.pages}`;$('riffReviewPagePrev').disabled=reviewPage<=1;$('riffReviewPageNext').disabled=reviewPage>=draft.pages;const note=draft.notes[noteIndex];reviewPdf.mark(note?.spot?.page===reviewPage?note.spot:null,center);}
function renderEvents(center=false){if(!draft)return;noteIndex=Math.max(0,Math.min(draft.notes.length-1,noteIndex));const note=draft.notes[noteIndex];$('riffNoteDetails').hidden=!note;$('riffNotePrev').disabled=!note||noteIndex===0;$('riffNoteNext').disabled=!note||noteIndex===draft.notes.length-1;$('riffNoteCount').textContent=note?`Note ${noteIndex+1} / ${draft.notes.length}`:'No notes';
 for(const [id,key]of [['riffNoteBeat','beat'],['riffNoteString','string'],['riffNoteFret','fret'],['riffNoteLength','length'],['riffNoteTechnique','technique']])$(id).value=note?.[key]??'';
 $('riffNoteMessage').textContent=addingNote?'Tap the note on the PDF':note&&!note.spot?'Tap the PDF to locate this note':'';$('riffAddNote').setAttribute('aria-pressed',String(addingNote));if(center&&note?.spot)reviewPage=note.spot.page;showReviewPage(center);
}
async function loadTargets(){const key=owner+'/'+draft.id;if(targetKey===key)return;targetKey=key;targets=[];
 try{const value=await request(`/${owner}/riffs/${draft.id}/note-targets`);if(targetKey!==key||!draft)return;targets=Array.isArray(value)?value:[];
  if(targets.length===draft.notes.length&&targets.every((n,i)=>n.string===draft.notes[i].string&&n.fret===draft.notes[i].fret))draft.notes.forEach((note,i)=>{if(!note.spot&&targets[i].spot)note.spot=clone(targets[i].spot);});renderEvents(true);
 }catch{if(targetKey===key)$('riffNoteMessage').textContent='Tap the PDF to position notes manually';}
}
function pickPdfNote(point){if(!$('riffReviewDialog').open||!draft)return;const box=$('riffReviewPage').getBoundingClientRect(),candidates=targets.filter(n=>n.spot?.page===reviewPage),distance=n=>Math.hypot((n.spot.x+n.spot.width/2-point.x)*box.width,(n.spot.y+n.spot.height/2-point.y)*box.height);const hit=candidates.sort((a,b)=>distance(a)-distance(b))[0],near=hit&&distance(hit)<26?hit:null,spot=near?.spot||{page:reviewPage,x:Math.max(0,point.x-.012),y:Math.max(0,point.y-.015),width:Math.min(.024,1-point.x+.012),height:Math.min(.03,1-point.y+.015)};
 if(addingNote){const previous=draft.notes[noteIndex],note={beat:near?.beat??(previous?previous.beat+previous.length:0),string:near?.string??6,fret:near?.fret??0,length:near?.length??1,technique:near?.technique||'',spot:clone(spot)};draft.notes.push(note);draft.notes.sort((a,b)=>a.beat-b.beat||a.string-b.string);noteIndex=draft.notes.indexOf(note);addingNote=false;}
 else{const index=draft.notes.findIndex(n=>n.spot?.page===spot.page&&Math.abs(n.spot.x-spot.x)<.003&&Math.abs(n.spot.y-spot.y)<.003);if(index>=0)noteIndex=index;else if(draft.notes[noteIndex])draft.notes[noteIndex].spot=clone(spot);}
 draft.reviewed=true;renderEvents();
}
for(const [id,key]of [['riffNoteBeat','beat'],['riffNoteString','string'],['riffNoteFret','fret'],['riffNoteLength','length'],['riffNoteTechnique','technique']])$(id).onchange=()=>{const note=draft?.notes[noteIndex];if(note){note[key]=key==='technique'?$(id).value:Number($(id).value);draft.reviewed=true;}};
$('riffReview').onclick=()=>{addingNote=false;reviewPage=page;openDialog('riffReviewDialog');renderEvents(true);reviewPdf.layout();void loadTargets();};
$('riffReviewSettings').onclick=()=>{const panel=$('riffReviewMetadata');panel.hidden=!panel.hidden;$('riffReviewSettings').setAttribute('aria-expanded',String(!panel.hidden));};
$('riffReviewDone').onclick=async()=>{if((dirty()||!current()?.reviewed)&&!await save())return;addingNote=false;closeDialog('riffReviewDialog');fill();};
$('riffReviewDialog').addEventListener('cancel',e=>{e.preventDefault();void $('riffReviewDone').onclick();});
$('riffAddNote').onclick=()=>{addingNote=!addingNote;renderEvents();};$('riffNotePrev').onclick=()=>{noteIndex--;addingNote=false;renderEvents(true);};$('riffNoteNext').onclick=()=>{noteIndex++;addingNote=false;renderEvents(true);};
$('riffReviewPagePrev').onclick=()=>{reviewPage--;showReviewPage();};$('riffReviewPageNext').onclick=()=>{reviewPage++;showReviewPage();};
$('riffRemoveNote').onclick=()=>{draft.notes.splice(noteIndex,1);renderEvents(true);};
async function save(){
 if(saveFlight){if(!await saveFlight)return false;return dirty()?save():true;}
 if(!draft||saving)return false;
 if(!Number.isFinite(draft.start)||!Number.isFinite(draft.end)||draft.start<0||draft.end<=draft.start||draft.end>song.duration){message('Choose a start and end within the song.');return false;}
 draft.notes=RiffNoteTiming.startAtZero(draft.notes);
 const id=owner,partId=draft.id,snapshot=clone(draft),sent=JSON.stringify(snapshot);saving=true;
 saveFlight=(async()=>{try{const value=await request(`/${id}/riffs/${partId}`,{method:'PUT',headers:{'Content-Type':'application/json'},body:sent});
 if(song?.id===id&&draft?.id===partId){song.riffs=value.riffs;song.updated=value.updated;songs=songs.map(s=>s.id===id?{...s,riffs:value.riffs,updated:value.updated}:s);const fresh=current();
  if(JSON.stringify(draft)===sent){segmentPending=false;draft=clone(fresh);baseline=JSON.stringify(draft);renderTimes();message('Segment saved automatically.');}
  else{draft.revision=fresh.revision;baseline=JSON.stringify(fresh);renderTimes();}
 }return true;}catch(error){message('Could not save. '+error.message);return false;}finally{saving=false;saveFlight=null;}})();
 const result=await saveFlight;if(result&&segmentPending&&dirty())return save();return result;
}
function stop(){playRun++;cancelSongStart();audio.pause();playing=false;cancelAnimationFrame(frame);clearInterval(window.riffBoundTimer);$('riffPlayerPlay').innerHTML=playerIcon('play','Play selected part');}
function guard(){if(!playing||!draft)return;if(song?.id!==owner||!$('riffPlayerDialog').open){stop();return;}if(audio.currentTime>=draft.end||audio.ended){if($('riffLoop').checked){audio.currentTime=draft.start;void audio.play().catch(error=>{stop();$('riffPlayerStatus').textContent=error.message;});}else{audio.pause();audio.currentTime=draft.end;playing=false;$('riffPlayerPlay').innerHTML=playerIcon('play','Play selected part');clearInterval(window.riffBoundTimer);}}}
function playerIcon(name,label){const paths={play:'<path d="m9 5 11 7-11 7z"/>',pause:'<path d="M8 5v14M16 5v14"/>',restart:'<path d="M6 5v14M19 5 8 12l11 7z"/>',edit:'<path fill="none" d="m15 5 4 4M4 20l4-1L20 7a2.8 2.8 0 0 0-4-4L4 15z"/>'};return `<svg viewBox="0 0 24 24" aria-hidden="true">${paths[name]}</svg>`;}
function setSegmentIcon(paused){const label=paused?'Pause selected part':'Play selected part';$('riffListen').innerHTML=playerIcon(paused?'pause':'play',label);$('riffListen').setAttribute('aria-label',label);$('riffListen').title=label;}
setSegmentIcon(false);
for(const id of ['riffSpeed','riffPlayerSpeed']){const select=$(id);for(const option of $('speed').options)select.add(new Option(option.textContent,option.value));select.value=String(audio.playbackRate);select.onchange=()=>{audio.preservesPitch=true;$('speed').value=select.value;$('speed').dispatchEvent(new Event('change'));syncSpeeds();};}
function syncSpeeds(){for(const id of ['riffSpeed','riffPlayerSpeed'])$(id).value=String(audio.playbackRate);}
audio.addEventListener('ratechange',syncSpeeds);
async function play(){if(playing||!audio.paused){stop();draw();return;}if(audio.currentTime<draft.start||audio.currentTime>=draft.end)audio.currentTime=draft.start;
 const id=owner,run=++playRun;
 try{
  cancelSongStart();playing=true;$('riffPlayerPlay').innerHTML=playerIcon('pause','Pause riff');
  // Audio can start before its play promise resolves. Paint the reset position
  // now and follow its clock during startup so short opening notes are visible.
  draw();window.riffBoundTimer=setInterval(guard,20);frame=requestAnimationFrame(pump);
  await audio.play();if(run!==playRun)return;
  if(!playing||song?.id!==id||!$('riffPlayerDialog').open||audio.paused){stop();draw();}
 }catch(error){if(run!==playRun)return;stop();$('riffPlayerStatus').textContent=error.message;}
}
function pump(){guard();draw();if(playing)frame=requestAnimationFrame(pump);}
function svgEl(tag,attrs,text){const e=document.createElementNS(ns,tag);for(const [key,value]of Object.entries(attrs))e.setAttribute(key,value);if(text!==undefined)e.textContent=text;return e;}
const techniqueNames={bend:'Bend',hammer:'Hammer-on',pull:'Pull-off',slide:'Slide',mute:'Mute'};
function previousNote(note){return draft.notes.filter(n=>n.string===note.string&&n.beat<note.beat&&n.beat+n.length>=note.beat-.25).sort((a,b)=>b.beat-a.beat)[0];}
// Fit all notes in the selected segment once; short high notes never move the neck.
function fittedFrets(width){
 const endBeat=(draft.end-draft.start)*draft.bpm/60;
 const frets=draft.notes.filter(n=>n.beat<endBeat&&n.beat+n.length>0&&n.fret>0).map(n=>n.fret);
 const low=Math.min(1e3,...frets),high=Math.max(0,...frets);
 const first=low>8&&low<1e3?Math.max(1,low-1):1;
 const count=Math.min(25-first,Math.max(width<500?4:8,high-first+1));
 return {first:Math.min(first,25-count),count};
}
function showPlayerPage(){playerPage=Math.max(1,Math.min(draft.pages,playerPage));playerPdf.setSource(pdfUrl(playerPage));$('riffPlayerPageLabel').textContent=`${playerPage} / ${draft.pages}`;$('riffPlayerPagePrev').disabled=playerPage<=1;$('riffPlayerPageNext').disabled=playerPage>=draft.pages;}
function setPlayerView(){updatePlayerViewButton();const mode=$('riffPlayerView').value;playerViews.set(owner+'/'+draft.id,mode);$('riffNeck').toggleAttribute('hidden',mode!=='neck');$('riffPlayerReference').hidden=mode!=='reference';$('riffPlayerText').hidden=mode!=='text';$('riffPlayerFrets').hidden=mode!=='neck';referenceTime=NaN;lastDraw='';if(mode==='reference'){showPlayerPage();requestAnimationFrame(()=>playerPdf.layout());}draw();}
const playerViewLabels={neck:'Fretboard',reference:'PDF / image',text:'Text tab'};
function updatePlayerViewButton(){const button=$('riffPlayerView'),mode=button.value,next=availablePlayerViews[(availablePlayerViews.indexOf(mode)+1)%availablePlayerViews.length],label=playerViewLabels[mode];button.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4h12v12H8zM4 8v12h12"/></svg>';button.disabled=availablePlayerViews.length<2;button.title=label+' · Next: '+playerViewLabels[next];button.setAttribute('aria-label',label+'. Next view: '+playerViewLabels[next]);}
function preparePlayerViews(){availablePlayerViews=['neck'];if(draft.pages>0)availablePlayerViews.push('reference');if(draft.tabText?.trim())availablePlayerViews.push('text');const saved=playerViews.get(owner+'/'+draft.id);$('riffPlayerView').value=availablePlayerViews.includes(saved)?saved:'neck';$('riffPlayerText').textContent=draft.tabText||'';playerPage=1;setPlayerView();}
$('riffPlayerView').onclick=()=>{const button=$('riffPlayerView');button.value=availablePlayerViews[(availablePlayerViews.indexOf(button.value)+1)%availablePlayerViews.length];setPlayerView();};
for(const [id,step]of [['riffPlayerPagePrev',-1],['riffPlayerPageNext',1]])$(id).onclick=()=>{playerPage+=step;referenceTime=audio.currentTime;showPlayerPage();playerPdf.mark(null);};
function playerNoteLabel(notes){return notes.map(n=>`${n.string===6?'Low E':n.string===1?'High E':'String '+n.string} · ${n.technique==='mute'?'mute':'fret '+n.fret}${n.technique&&n.technique!=='mute'?' · '+(techniqueNames[n.technique]||n.technique):''}`).join('   ')||(listenOnly?'Audio preview · notes are shown after review':'Rest');}
function drawPlayerReference(notes,time){
 const spots=notes.map(n=>n.spot).filter(Boolean);if(spots.length&&time!==referenceTime&&spots[0].page!==playerPage){playerPage=spots[0].page;showPlayerPage();}referenceTime=time;
 const visible=spots.filter(s=>s.page===playerPage);if(!visible.length){playerPdf.mark(null);return;}
 const x=Math.min(...visible.map(s=>s.x)),y=Math.min(...visible.map(s=>s.y));playerPdf.mark({x,y,width:Math.max(...visible.map(s=>s.x+s.width))-x,height:Math.max(...visible.map(s=>s.y+s.height))-y});
}
function draw(){if(!draft||!$('riffPlayerDialog').open)return;const time=Math.max(draft.start,Math.min(draft.end,audio.currentTime)),beat=(time-draft.start)*draft.bpm/60,endBeat=(draft.end-draft.start)*draft.bpm/60;
 $('riffPlayerSeek').value=time;$('riffPlayerTime').textContent=clock(time);$('riffPlayerBeat').textContent=`Bar ${1+Math.floor(beat/draft.beatsPerBar)} · Beat ${1+Math.floor(beat%draft.beatsPerBar)}`;
 if($('riffPlayerView').value!=='neck'){const notes=listenOnly?[]:draft.notes.filter(n=>n.beat<endBeat&&beat>=n.beat&&beat<n.beat+n.length);$('riffPlayerStatus').textContent=playerNoteLabel(notes);if($('riffPlayerView').value==='reference')drawPlayerReference(notes,time);return;}
 const visible=listenOnly?[]:draft.notes.filter(n=>n.beat<endBeat&&n.beat+n.length>0),notes=visible.filter(n=>beat>=n.beat&&beat<n.beat+n.length),nextAt=visible.find(n=>n.beat>beat)?.beat,next=visible.filter(n=>n.beat===nextAt),svg=$('riffNeck'),width=Math.max(280,svg.clientWidth),{first,count}=fittedFrets(width),cues=visible.filter(n=>['hammer','pull','slide','bend'].includes(n.technique)&&beat>=n.beat&&(beat-n.beat)*60/draft.bpm<=Math.max(.35,n.length*60/draft.bpm)&&!visible.some(later=>later.string===n.string&&later.beat>n.beat&&later.beat<=beat&&later.technique)),bentStrings=notes.filter(n=>n.technique==='bend'&&n.fret>0).map(n=>n.string),signature=JSON.stringify([notes,next,cues,width,first,count,cues.length||notes.some(n=>['bend','hammer','pull','slide'].includes(n.technique))?Math.floor(time*30):0]);
 $('riffPlayerFrets').textContent=`Frets ${first}–${first+count-1} · Fit whole riff`;
 if(signature===lastDraw)return;lastDraw=signature;
 const head=width<500?62:104,nut=head+20,step=(width-nut-12)/count,surfaceKey=JSON.stringify([owner,draft.id,width,first,count,bentStrings]);
 let notesLayer=svg.querySelector('[data-guitar-notes]');
 if(svg.dataset.riffSurface!==surfaceKey||!notesLayer){
  svg.replaceChildren();svg.setAttribute('viewBox',`0 0 ${width} 255`);
  GuitarNeckSurface.draw(svg,{width,top:51,gap:32,head,nut,count,first,bentStrings,animate:false});
  notesLayer=svgEl('g',{'data-guitar-notes':''});svg.append(notesLayer);svg.dataset.riffSurface=surfaceKey;
 }else notesLayer.replaceChildren();
 const fretX=f=>f===0?nut-13:nut+(f-first+.5)*step,postX=first>1?10:head*.35;
 const radius=Math.min(15,step*.39),nextRadius=Math.min(17,step*.44),font=Math.min(16,step*.64),ghostRadius=Math.min(11,step*.29);
 for(const active of [false,true])for(const n of active?notes:next){let x=fretX(n.fret),y=51+(n.string-1)*32;if(x<nut-20||x>width-8)continue;const color=active?'#8ae0af':'#ffcf76',baseY=y,phase=Math.max(0,Math.min(1,(beat-n.beat)/n.length)),land=1-Math.pow(1-Math.min(1,phase/.9),3),prior=active?previousNote(n):null,priorX=prior?fretX(prior.fret):null;
  if(active&&n.technique==='bend'&&n.fret>0){y+=14*(n.string<=3?1:-1)*land;notesLayer.append(svgEl('path',{class:'riff-bent-string','data-string':n.string,d:`M${postX} ${baseY} Q${(postX+x)/2} ${baseY} ${x} ${y} Q${(x+width-8)/2} ${y} ${width-8} ${baseY}`,fill:'none',stroke:color,'stroke-width':2.5}));}
  else if(active){notesLayer.append(svgEl('line',{x1:nut+2,y1:baseY,x2:width-8,y2:baseY,stroke:color,'stroke-width':4,opacity:.7}));
   if(priorX>=nut-20&&priorX<=width-8&&n.technique==='slide')x=priorX+(x-priorX)*land;
   if(n.technique==='hammer')y-=18*(1-land);
   if(prior&&priorX>=nut-20&&priorX<=width-8&&((n.technique==='hammer'&&prior.fret<n.fret)||(n.technique==='pull'&&prior.fret>n.fret))){const ghostY=baseY-(n.technique==='pull'?20*land:0),opacity=n.technique==='pull'?1-land:.4;notesLayer.append(svgEl('circle',{class:'riff-technique-finger',cx:priorX,cy:ghostY,r:ghostRadius,fill:color,opacity}),svgEl('text',{x:priorX,y:ghostY+font*.25,fill:'#14271d','font-size':font*.8,'text-anchor':'middle',opacity},prior.fret));}
  }
  notesLayer.append(svgEl('circle',{cx:x,cy:y,r:active?radius:nextRadius,class:active?'riff-current-note':'riff-next-note','data-string':n.string,'data-fret':n.fret,'data-technique':n.technique||'',fill:color,stroke:color,'stroke-width':2}));notesLayer.append(svgEl('text',{x,y:y+font*.32,class:active?'riff-current-fret':'riff-next-fret',fill:'#14271d','font-size':font,'font-weight':600,'text-anchor':'middle'},n.technique==='mute'?'×':n.fret));
 }
 // A brief technique leaves a readable gesture cue, while the next note keeps its real timing.
 for(const n of cues){
  const x=fretX(n.fret),y=51+(n.string-1)*32,prior=previousNote(n),from=prior?fretX(prior.fret):x-18,elapsed=(beat-n.beat)*60/draft.bpm,gesture=Math.min(1,elapsed/.25),color='#b6a5ff',cue=svgEl('g',{'data-technique-cue':n.technique,'data-string':n.string,'data-fret':n.fret});
  const side=n.technique==='pull'?-1:1,badgeX=Math.max(nut+8,Math.min(width-23,(from+x)/2)),badgeY=y-18;
  cue.append(svgEl('path',{d:`M${from} ${y-4} Q${(from+x)/2} ${y-32} ${x} ${y-4}`,fill:'none',stroke:color,'stroke-width':2,'stroke-dasharray':'3 2'}),svgEl('rect',{x:badgeX-10,y:badgeY-9,width:20,height:17,rx:5,fill:'#372e58',stroke:color}),svgEl('text',{x:badgeX,y:badgeY,'dominant-baseline':'central','text-anchor':'middle','font-size':12,'font-weight':700,fill:'#f3edff'},({hammer:'H',pull:'P',slide:'S',bend:'B'})[n.technique]));
  if(n.technique==='hammer'||n.technique==='pull')cue.append(svgEl('path',{class:'riff-technique-motion',d:`M${x+radius+5} ${y-18+side*gesture*12} l-4 ${-side*5} m4 ${side*5} l4 ${-side*5}`,fill:'none',stroke:color,'stroke-width':2}));
  notesLayer.append(cue);
 }
 $('riffPlayerStatus').textContent=playerNoteLabel(notes);
}
async function openPlayer(preview){stopSettingsAudio();listenOnly=preview;if(!draft.notes.length)return;playerFromEditor=editorOpen;if(dirty()&&!await save())return;cancelSongStart();audio.pause();window.SongChordMatch?.stop();savedLoop=looping;looping=false;closeDialog('notesDialog');$('riffPlayerTitle').textContent=draft.name;$('riffPlayerRange').textContent=clock(draft.start)+' → '+clock(draft.end);$('riffPlayerSeek').min=draft.start;$('riffPlayerSeek').max=draft.end;audio.currentTime=draft.start;openDialog('riffPlayerDialog');window.ChordFocusNeck?.pause($('stageDiagram'));preparePlayerViews();lastDraw='';draw();}
$('riffPlayOpen').onclick=()=>openPlayer(false);$('riffListen').onclick=()=>settingsPlay('segment',draft.start,draft.end);
$('riffPlayerPlay').onclick=play;$('riffPlayerRestart').onclick=()=>{cancelSongStart();audio.currentTime=draft.start;draw();};$('riffPlayerSeek').oninput=()=>{cancelSongStart();audio.currentTime=+$('riffPlayerSeek').value;draw();};
function closePlayer(){stop();closeDialog('riffPlayerDialog');looping=savedLoop;openDialog('notesDialog');showNotesTab('Riffs');editorOpen=playerFromEditor;fill();}
$('riffPlayerClose').onclick=closePlayer;$('riffPlayerDialog').addEventListener('cancel',e=>{e.preventDefault();closePlayer();});
$('riffPlayerDialog').addEventListener('close',()=>{if(playing)stop();update();tick();});document.addEventListener('visibilitychange',()=>{if(document.hidden){if(playing)stop();stopSettingsAudio();}});audio.addEventListener('ended',guard);
$('riffKeep').onclick=()=>closeDialog('riffUnsavedDialog');$('riffDiscardClose').onclick=()=>{setDraft(current());closeDialog('riffUnsavedDialog');requestNotesClose();};$('riffSaveClose').onclick=async()=>{if(await save()){closeDialog('riffUnsavedDialog');requestNotesClose();}};
new ResizeObserver(()=>{lastDraw='';draw();}).observe($('riffNeck'));
window.SongRiffs={open,dirty,save,flushSegment,stop,stopSettingsAudio,ownsPlayback:()=>Boolean(audition)||$('riffPlayerDialog').open};
})();
