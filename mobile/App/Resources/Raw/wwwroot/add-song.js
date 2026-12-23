// Keep the words that are sung. Chord rows, tabs and section names would each
// be matched to the vocals as if they were a lyric line.
const LyricText=(()=>{
  const chord=/^\(?[A-G][#b♯♭]?(?:maj|min|dim|aug|sus|add|m|M|°|ø|\+|-|[#b♯♭]?\d+|\([#b♯♭]?\d+\))*(?:\/[A-G][#b♯♭]?)?\)?$/;
  const filler=/^(?:[|/\\\-–—.:%*()]+|x\d+|\d+x|\(x?\d+x?\)|N\.?C\.?)$/i;
  const tab=/^\s*[eEBGDAb]?\s*[|:]?[-\d|hpbrx~/\\()\s]*-{3,}[-\d|hpbrx~/\\()\s]*$/;
  const named=/^\(?(?:intro|verse|(?:pre|post)[- ]?chorus|chorus|bridge|outro|solo|interlude|instrumental|refrain|hook|coda|ending|break|פזמון|אינטרו|אאוטרו|מעבר|סולו|פתיחה|סיום|גשר|קודה)(?:\s*(?:\d+|x\s*\d+|\d+\s*x|[א-ת]['׳]?))?\)?\s*:?$/i;
  const verse=/^\(?בית\s*(?:\d+|[א-ת]['׳]?|ראשון|שני|שלישי|רביעי)\)?\s*:?$/;
  function chords(line){
    const parts=line.trim().split(/\s+/);
    return parts.some(p=>chord.test(p))&&parts.every(p=>chord.test(p)||filler.test(p));
  }
  function clean(text){
    let removed=0;
    const rows=[];
    for(const raw of String(text||'').normalize('NFC').split(/\r\n?|[\n\u2028\u2029\f]/)){
      const line=raw.replace(/[\u200b\ufeff]/g,'').replace(/\u00a0/g,' ').trim();
      if(!line){if(rows.length&&rows.at(-1)!=='')rows.push('');continue;}
      if(/^\[[^\]]*\]:?$/.test(line)||named.test(line)||verse.test(line)||chords(line)||tab.test(line)||/^\d+\s*\/\s*\d+$/.test(line)){removed++;continue;}
      // ChordPro places chords inside the words.
      const words=line.replace(/\[([^\]\s]+)\]/g,(all,name)=>chord.test(name)?'':all).replace(/ {2,}/g,' ').trim();
      if(words)rows.push(words);else removed++;
    }
    while(rows.at(-1)==='')rows.pop();
    return {text:rows.join('\n'),lines:rows.filter(Boolean).length,removed};
  }
  // File names and document titles that say nothing about the song.
  const generic=/^(?:(?:song|audio|track|untitled|download|file|recording|document|chords?|lyrics|sheet)[\s\-_(]*\d*\)?|microsoft word\b.*)$/i;
  // Converted files often carry the video title instead of a song name.
  function title(file,name='',artist=''){
    const tidy=s=>s.normalize('NFC').replace(/_/g,' ').replace(/\s*[([][^)\]]*\b(?:official|video|audio|lyrics?|HD|HQ|4K|remaster(?:ed)?|קליפ)\b[^)\]]*[)\]]/gi,'').replace(/\s+/g,' ').trim();
    const stem=tidy(String(file||'').replace(/\.mp3$/i,''));
    const song=tidy(name);
    if(!song)return generic.test(stem)?'':stem;
    return artist&&!song.toLowerCase().includes(artist.trim().toLowerCase())?tidy(artist)+' - '+song:song;
  }
  return {clean,title,chords};
})();

// The two ways to add a song. The computer path continues in the import dialog.
function AddSong({send,exists,copyTitle,open,computer,create,closed,time}){
  const el=id=>document.getElementById(id);
  const box=el('addSong'),words=el('addWords'),name=el('addTitle');
  // The lyrics box appears once there is something to put in it.
  let showingDuplicate=false;
  let audio=null,pdf=null,folderSong='',editing=false,waiting=false,saving=false;
  function busy(value){
    waiting=value;
    for(const id of ['addAudio','addPaste','addText','addPdf','addWordsRemove','addPdfRemove'])el(id).disabled=value;
    update();
  }
  function note(id,text,warn=false){
    el(id).textContent=text;el(id).hidden=!text;el(id).classList.toggle('warn',warn);
  }
  function fail(text){note('addError',text,true);el('addError').scrollIntoView({block:'nearest'});}
  const lines=()=>words.value.split('\n').filter(x=>x.trim()).length;
  function update(){
    const title=name.value.trim(),count=lines(),found=!folderSong&&title?exists(title):null;
    words.hidden=el('addWordsRemove').hidden=!editing;
    if(!count)note('addCleaned','');
    el('addPdfName').textContent=pdf?pdf.file:'Choose PDF';
    el('addPdfRemove').hidden=!pdf;
    note('addPdfNote',pdf&&!pdf.readable?'This PDF is a picture. You can read it in the app, but it can’t help find the chords.':'',true);
    showingDuplicate=Boolean(found);
    el('addExisting').hidden=!found;
    el('addExisting').disabled=waiting;
    el('addCreate').textContent=found?'Add as new':'Create song';
    note('addCopyName',found?(audio?'New copy: “'+copyTitle(title)+'”':'Choose an MP3 to add a new copy.'):'');
    el('addCreate').disabled=waiting||!title||(!audio&&!folderSong);
    note('addTitleNote',found?'This title is already in your library. Opening it won’t save your changes.':'');
    const seconds=audio?.duration||0;
    // Most songs have a line every few seconds. Far fewer usually means missing repeats.
    if(count&&seconds>90&&count<seconds/14)
      note('addWordsNote',`Only ${count} ${count===1?'line':'lines'} for a ${time(seconds)} song. Add every repeated chorus, in the order it’s sung.`,true);
    else note('addWordsNote',count?`${count} ${count===1?'line':'lines'}. Delete anything that isn’t sung.`:'');
    // One tip, for whatever would improve the song most.
    const sheet=!!pdf?.readable;
    note('addAdvice',found||(count&&(sheet||folderSong))?'':
      folderSong?'If this song has singing, add its lyrics for better sync.':
      sheet?'Add lyrics too if you want the words to follow the music.':
      count?'Add a chord sheet for more accurate chords.':
      'For the best result, add a chord sheet, or at least the lyrics.',!sheet&&!count);
  }
  function show(step){
    el('addStart').hidden=step!=='start';
    el('addForm').hidden=step!=='form';
    if(!box.open)box.showModal();
    el('addFields').scrollTop=0;
  }
  let folderCopy=false;
  function clear(){
    folderCopy=false;
    audio=pdf=null;folderSong='';waiting=saving=false;
    name.value=words.value='';editing=false;
    el('addAudioName').textContent='Choose MP3';
    note('addError','');note('addCleaned','');example();
    send('addReset');
  }
  function form(){
    el('addHeading').textContent=folderSong?'Add the words':'On this '+AddSong.device;
    el('addAudio').hidden=el('addChordsStep').hidden=!!folderSong;
    name.disabled=!!folderSong;
    busy(false);
    show('form');
  }
  function fill(text){
    const result=LyricText.clean(text);
    if(result.text){words.value=result.text;editing=true;}
    note('addCleaned',result.text&&result.removed?`Left out ${result.removed} chord ${result.removed===1?'or heading line':'and heading lines'}.`:'');
    return result.lines;
  }
  // The same two examples as the folder import guide. One is open at a time.
  const examples=document.querySelectorAll('#addForm .fileExample');
  function example(chosen){
    for(const button of examples){
      const on=button===chosen&&button.getAttribute('aria-expanded')!=='true';
      button.setAttribute('aria-expanded',String(on));
      el(button.getAttribute('aria-controls')).hidden=!on;
    }
  }
  for(const button of examples)button.onclick=()=>example(button);
  el('addPhone').onclick=form;
  el('addComputer').onclick=()=>{box.close('computer');computer();};
  el('addAudio').onclick=()=>{note('addError','');busy(true);send('addPick','audio');};
  el('addText').onclick=()=>{note('addError','');busy(true);send('addPick','text');};
  el('addPdf').onclick=()=>{note('addError','');busy(true);send('addPick','pdf');};
  el('addPaste').onclick=()=>{note('addError','');busy(true);send('addPaste');};
  el('addPdfRemove').onclick=()=>{pdf=null;update();};
  el('addWordsRemove').onclick=()=>{words.value='';editing=false;note('addError','');update();};
  el('addBack').onclick=()=>{
    if(waiting)return;
    if(folderSong){box.close('computer');computer(folderSong);}
    else show('start');
  };
  el('addClose').onclick=()=>box.close();
  name.oninput=words.oninput=()=>{note('addError','');update();};
  el('addExisting').onclick=()=>{
    const id=exists(name.value.trim());
    if(id){box.close('open');open(id);}
    else update();
  };
  el('addCreate').onclick=()=>{
    const title=name.value.trim();
    const duplicate=!folderSong&&exists(title);
    // Recheck after a library refresh before changing the action the user chose.
    if(Boolean(duplicate)!==showingDuplicate){update();return;}
    const lyrics=words.value.trim();
    saving=true;
    box.close('create');
    if(folderSong)create('import',{name:folderSong,lyrics,...(folderCopy?{title}:{})});
    else create('addSong',{title:duplicate?copyTitle(title):title,lyrics,pdf:!!pdf});
  };
  box.addEventListener('close',()=>{if(!['create','computer','open'].includes(box.returnValue))closed();box.returnValue='';});
  // A picker is above this dialog. Ignore Escape until it answers.
  box.oncancel=e=>{if(waiting)e.preventDefault();};
  return {
    get open(){return box.open;},
    start(){clear();show('start');},
    words(source,title,copy=false){
      if(source!==folderSong)clear();
      folderSong=source;folderCopy=copy;name.value=title;form();
    },
    receive(data){
      if(!box.open)return;
      busy(false);
      if(data.kind==='error')fail(data.text);
      else if(data.kind==='audio'){
        audio=data;
        el('addAudioName').textContent=data.file+' · '+time(data.duration);
        name.value=LyricText.title(data.file,data.title,data.artist)||(pdf?LyricText.title(pdf.title):'');
      }else if(data.kind==='paste'){
        const rows=String(data.text||'').split(/[\r\n]+/).filter(x=>x.trim());
        // Copying files in a file browser also copies their names as text.
        if(rows.length&&rows.every(x=>/\.(?:mp3|m4a|wav|pdf|txt|docx?|rtf)\s*$/i.test(x)))
          fail('You copied files, not lyrics. Use the Choose buttons to add files.');
        // Leave an empty box, so the words can also be typed.
        else if(!fill(data.text)){editing=true;update();fail('Nothing to paste. Copy the lyrics first, then tap Paste lyrics.');}
      }else if(data.kind==='text'){
        if(!fill(data.text))fail('This file has no lyrics in it.');
      }else if(data.kind==='pdf'){
        pdf={file:data.file,readable:!!data.readable,title:data.title};
        if(!name.value.trim())name.value=LyricText.title(data.title);
      }
      update();
    },
    // Keep everything the person entered when a song could not be created.
    result(type,text){
      if(!saving)return false;
      if(type==='error'){
        saving=false;busy(false);show('form');fail(String(text));
        return true;
      }
      if(type==='done')saving=false;
      return false;
    }
  };
}
AddSong.device='iPhone';
