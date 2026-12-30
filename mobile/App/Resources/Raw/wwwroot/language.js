// Shared by the two mobile clients and their same-origin exercise frames.
(() => {
 const locales = {en:'en',es:'es',pt:'pt-BR',de:'de',fr:'fr',he:'he',ar:'ar',it:'it',ru:'ru',ja:'ja',ko:'ko',pl:'pl',tr:'tr'};
 const key = 'guitar.uiLanguage';
 const base = id => String(id).toLowerCase().split(/[-_]/)[0].replace(/^iw$/,'he');
 const supported = id => Object.hasOwn(locales,id);
 let choice = '';
 try { choice = localStorage.getItem(key)||''; } catch {}
 if(!supported(choice)) choice='';
 const lang = choice || (navigator.languages || [navigator.language]).map(base).find(supported) || 'en';
 if(typeof GuitarLab!=='undefined')GuitarLab.send(JSON.stringify({action:'uiLanguage',value:lang}));
 const root = document.documentElement;
 root.lang = locales[lang];
 root.dir = (lang==='he'||lang==='ar')?'rtl':'ltr';
 let dict = {};
 const lookup = s => Object.prototype.hasOwnProperty.call(dict,s)?dict[s]:s;
 function hebrewStatus(k){
  let m;
  if((m=k.match(/^Exercise (\d+) \/ (\d+)$/)))return 'תרגיל '+m[1]+' מתוך '+m[2];
  if((m=k.match(/^Block (\d+) of (\d+)$/)))return 'חלק '+m[1]+' מתוך '+m[2];
  if((m=k.match(/^round (\d+)$/)))return 'סבב '+m[1];
  if((m=k.match(/^Question (\d+)\/10$/)))return 'שאלה '+m[1]+' מתוך 10';
  if((m=k.match(/^(\d+)\/10 answered$/)))return 'עניתם על '+m[1]+' מתוך 10';
  if((m=k.match(/^(Score|Streak|Best streak|Longest streak|Best|Last) (\d+(?:\/10)?)$/))){
   const label={Score:'ניקוד',Streak:'רצף','Best streak':'שיא רצף','Longest streak':'הרצף הארוך ביותר',Best:'שיא',Last:'סבב אחרון'};
   return label[m[1]]+' '+m[2];
  }
  if((m=k.match(/^You chose (.+)\. Compare the sounds before continuing\.$/)))return 'בחרתם ב־'+m[1]+'. השוו בין הצלילים לפני שתמשיכו.';
  if((m=k.match(/^(Playing|Hear|The chord was|✓ Correct) (.+)$/)) && /^[A-G][a-z0-9#♯♭/]*$/.test(m[2]))
   return ({Playing:'מתנגן',Hear:'השמעת','The chord was':'האקורד היה','✓ Correct':'✓ נכון'})[m[1]]+' '+m[2];
  if((m=k.match(/^Achievements · (\d+) \/ (\d+)$/)))return 'הישגים · '+m[1]+' מתוך '+m[2];
  if((m=k.match(/^(String|Pluck string|[Ff]ret|Beat|Bar|Capo) (\d+)$/)))
   return ({String:'מיתר','Pluck string':'פרטו על מיתר',Fret:'סריג',fret:'סריג',Beat:'פעימה',Bar:'תיבה',Capo:'קאפו'})[m[1]]+' '+m[2];
  if((m=k.match(/^Shape (\d+) \/ (\d+)$/)))return 'אצבוע '+m[1]+' מתוך '+m[2];
  if((m=k.match(/^(\d+) \/ (\d+) clean$/)))return m[1]+' מתוך '+m[2]+' נקיים';
  if((m=k.match(/^(\d+) of (\d+) sequences correct$/)))return 'רצפים נכונים · '+m[1]+' מתוך '+m[2];
  if((m=k.match(/^(\d+) correct \/ (\d+) taps$/)))return m[1]+' תשובות נכונות מתוך '+m[2]+' הקשות';
  if((m=k.match(/^Find ([A-G][#b♯♭]?)$/)))return 'מצאו את התו '+m[1];
  if((m=k.match(/^Tap any ([A-G][#b♯♭]?) in this fret range\. Any octave counts\.$/)))return 'הקישו על התו '+m[1]+' בטווח הסריגים הזה. כל אוקטבה מתאימה.';
  if((m=k.match(/^(\d+) volume$/)))return 'עוצמת שמע '+m[1];
  if((m=k.match(/^(\d+) changes$/)))return m[1]+' מעברים';
  if(k==='✓ Correct')return '✓ נכון';
 }
 const noteRules = ['ru','pl','ar'].includes(lang) ? new Intl.PluralRules(lang) : null;
 function noteCount(n){
  if(!noteRules)return n+' '+lookup(n==='1'?'note':'notes');
  const form=noteRules.select(Number(n.split('/').pop()));
  const forms={
   ru:{one:'нота',few:'ноты',many:'нот'},
   pl:{one:'nuta',few:'nuty',many:'nut'},
   ar:{one:'نغمة',two:'نغمتان',few:'نغمات',many:'نغمة',other:'نغمة'}
  };
  return n+' '+(forms[lang][form]||lookup('notes'));
 }
 function practiceStatus(k){
  let m;
  if((m=k.match(/^(Exercise|Shape) (\d+) \/ (\d+)$/)))return lookup(m[1])+' '+m[2]+' / '+m[3];
  if((m=k.match(/^Block (\d+) of (\d+)$/)))return lookup('Block')+' '+m[1]+' / '+m[2];
  if((m=k.match(/^(round|Fret|fret|String|Bar|Beat|Capo|Question|Score|Streak|Best streak|Longest streak|Best|Last) (\d+(?:\/10)?)$/)))
   return lookup(m[1]==='fret'?'Fret':m[1])+' '+m[2];
  if((m=k.match(/^(\d+) correct \/ (\d+) taps$/)))return m[1]+' '+lookup('correct')+' / '+m[2]+' '+lookup('taps');
  if((m=k.match(/^(\d+) (notes(?: · drag arrows to adjust|\. Review pitches and timing before saving\.))$/)))
   return noteCount(m[1])+lookup(m[2]).slice(lookup('notes').length);
  if((m=k.match(/^Position updated for note (\d+)\.$/)))return lookup('Position updated for note')+' '+m[1]+'.';
  if((m=k.match(/^Check note (\d+) for invalid values or duplicate string and beat\.$/)))
   return lookup('Check note')+' '+m[1]+' '+lookup('for invalid values or duplicate string and beat.');
  if((m=k.match(/^(\d+) of (\d+) (notes matched|sequences correct)$/)))return m[1]+' / '+m[2]+' · '+lookup(m[3]);
  if((m=k.match(/^([\d /]+) (clean|changes|answered|notes)$/)))return m[2]==='notes' ? noteCount(m[1]) : m[1]+' '+lookup(m[2]);
  if((m=k.match(/^(\d+) volume$/)))return lookup('Volume')+' '+m[1];
  if((m=k.match(/^(Playing|Hear|The chord was|✓ Correct|Find) ([A-G][a-z0-9#♯♭/]*)$/)))return lookup(m[1])+' '+m[2];
  if((m=k.match(/^Tap any ([A-G][#b♯♭]?) in this fret range\. Any octave counts\.$/)))
   return lookup(k.replace(m[1]+' in','{note} in')).replace('{note}',m[1]);
  if((m=k.match(/^You chose (.+)\. Compare the sounds before continuing\.$/)))
   return lookup('You chose {chord}. Compare the sounds before continuing.').replace('{chord}',()=>m[1]);
 }
 function text(s){
  const k=s.trim().replace(/\s+/g,' ');
  if(lang==='en' || !k || !/[a-z]/i.test(k))return s;
  // Long privacy paragraphs have exact translations. Don't parse them as status messages.
  if(k.length>750)return Object.hasOwn(dict,k)?s.replace(s.trim(),()=>dict[k]):s;
  let v=(lang==='he' ? hebrewStatus(k) : practiceStatus(k)) || lookup(k), m;
  if(v===k){
   if((m=k.match(/^Pluck string ([1-6])(?: (\([A-G][#♯b♭]?\d\)))?$/)))v=(lang==='de'?'Saite '+m[1]+' anschlagen':lookup('Pluck string')+' '+m[1])+(m[2]?' '+m[2]:'');
   else if(lang==='he' && (m=k.match(/^(\d+) of (\d+) notes matched$/)))v=m[1]+' מתוך '+m[2]+' תווים נכונים';
   else if(lang==='he' && (m=k.match(/^(\d+) (notes(?: · drag arrows to adjust|\. Review pitches and timing before saving\.)?)$/)))v=(m[1]==='1'?'תו אחד':m[1]+' תווים')+lookup(m[2]).slice(lookup('notes').length);
   else if(lang==='he' && (m=k.match(/^Position updated for note (\d+)\.$/)))v=lookup('Position updated for note')+' '+m[1]+'.';
   else if(lang==='he' && (m=k.match(/^Check note (\d+) for invalid values or duplicate string and beat\.$/)))v='בדקו את תו '+m[1]+'. ייתכן שערך אינו תקין או שכבר יש תו באותו מיתר ובאותה פעימה.';
   else if((m=k.match(/^(Next →|Then) ([A-G][#♯♭b]?[a-z0-9#♯♭/]*(?:\([^)]+\))?)$/)))
    v=(m[1]==='Then'?lookup('Then'):lookup('Next')+(root.dir==='rtl'?' ←':' →'))+' '+m[2];
   else if((m=k.match(/^([A-G][#♯♭b]?) (major|minor)$/)))v=m[1]+' '+lookup(m[2]==='major'?'Major':'Minor');
   else if(k.includes(' › '))v=k.split(' › ').map(text).join(' › ');
   else if((m=k.match(/^(Chord accuracy|Chord changes|Rhythm & timing|Scale accuracy|Song performance) (\d+)$/)))v=lookup(m[1])+' '+m[2];
   else if((m=k.match(/^Level (\d+)(?: · (.+))?$/)))v=lookup('Level')+' '+m[1]+(m[2]?' · '+lookup(m[2]):'');
   else if((m=k.match(/^(\d+)-day streak$/)))v=lookup('Streak')+' · '+m[1]+' '+lookup(m[1]==='1'?'day':'days');
   else if((m=k.match(/^(\d+) of (\d+) assessed$/)))v=lookup('Assessed')+' '+m[1]+' / '+m[2];
   else if((m=k.match(/^([\d /]+) (measured attempts?|days?|min|sec|exercises|chords|bars|minutes|blocks|beats)$/)))v=m[1]+' '+lookup(m[2]);
   else if((m=k.match(/^Save (\d+%)$/)))v=lookup('Discount')+' '+m[1];
   else if((m=k.match(/^(Then )?(.+?)( *\/ *)(month|year)$/)))v=(m[1]?lookup('Then')+' ':'')+text(m[2])+m[3]+lookup(m[4]);
   else if((m=k.match(/^Work on (.+) with (.+)\. Try to beat (\d+) \/ 100\.$/)))v=lookup('Work on')+' '+lookup(m[1][0].toUpperCase()+m[1].slice(1))+' · '+lookup(m[2])+'. '+lookup('Try to beat')+' '+m[3]+' / 100.';
   else if(k.includes(' · '))v=k.split(' · ').map(text).join(' · ');
   else if((m=k.match(/^(\d+[.)] |[+✓✦▶‹] )(.+)$/)))v=m[1]+lookup(m[2]);
   else if((m=k.match(/^(.+?): (.+)$/)))v=lookup(m[1])+': '+lookup(m[2]);
  }
  return v===k?s:s.replace(s.trim(),()=>v);
 }
 // Never translate musical material, song metadata, or editable and stored content.
 const ignore='script,style,svg,canvas,pre,[contenteditable],[translate=no],bdi,[dir=auto]:not(input,textarea,#addAudioName,#addPdfName,#songTitle),.song-name,#manageTitle,#importDoneSong,#practiceSongName,#lineNow,#lineNext,#moreLyrics,#chordNow,#chordNext,#freePicker label,#riffChoice,#notePreview,#originalNotes,#lyrics,#songNeck';
 const translated = new WeakMap();
 function update(node){
  const el=node.nodeType===3?node.parentElement:node;
  if(!el?.closest || el.closest(ignore))return;
  // Song annotations share the English label with musical notes.
  const localize=value=>value==='Notes' && (el.id==='notesButton'||el.matches('#noteReading .noteTools small'))
   ?lookup('Notes for song'):text(value);
  if(node.nodeType===3){
   if(translated.get(node)===node.data)return;
   const value=localize(node.data);
   if(value!==node.data){
    if(el.tagName==='OPTION'&&!el.hasAttribute('value'))el.value=el.value;
    translated.set(node,value);
    node.data=value;
   }
  }else{
   // Limit title translation to navigation, song notes and chord bar captions. The practice tour uses other titles as selectors.
   if((el.id==='notesButton'||el.matches('.clean-chord-line small')||/^Back(?: to |$)/.test(el.title)) && el.title && localize(el.title)!==el.title)el.title=localize(el.title);
   for(const attr of ['aria-label','placeholder','alt','data-label']){
    const value=el.getAttribute(attr);
    if(value && value!==localize(value))el.setAttribute(attr,localize(value));
   }
  }
 }
 const attached=new WeakSet();
 function attach(doc){
  if(!doc?.body || attached.has(doc) || lang==='en')return;
  attached.add(doc);
  doc.documentElement.lang=root.lang;
  doc.documentElement.dir=root.dir;
  if(doc!==document){
   const style=doc.createElement('style');
   style.textContent='[dir=rtl] :is(canvas,svg,.fretboard,.neck,.strings,.chord-diagram,input[type=range],.timeline){direction:ltr}';
   doc.head.append(style);
  }
  function visit(node){
   if(node.nodeType===3){update(node);return;}
   // Translate only the fixed chord diagram legend, preserving musical notation.
   if(node.localName==='svg' && !node.closest('[translate=no]')){
    for(const label of node.querySelectorAll('text')){
     const t=label.textContent;
     if(t==='× muted · ○ open · bar = barre'){
      label.textContent=lang==='he'?'× מושתק · ○ פתוח · קו = בארה':lookup(t);
      if(root.dir==='rtl')label.setAttribute('direction','rtl');
     }else if(t.endsWith(' · fingers 1–4'))label.textContent=t.replace('fingers 1–4',lang==='he'?'אצבעות 1–4':lookup('fingers 1–4'));
    }
   }
   if(node.nodeType!==1||node.matches(ignore))return;
   update(node);
   for(let child=node.firstChild;child;child=child.nextSibling)visit(child);
  }
  visit(doc.body);
  const observer=new MutationObserver(records=>{
   for(const r of records){
    if(r.type==='childList')r.addedNodes.forEach(visit);
    else update(r.target);
   }
  });
  observer.observe(doc.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['aria-label','placeholder','alt','title','data-label']});
 }
 function ready(){
  const picker=document.getElementById('appLanguage');
  picker.value=choice;
  picker.addEventListener('change',()=>{
   try {
    if(picker.value)localStorage.setItem(key,picker.value);else localStorage.removeItem(key);
    location.reload();
   }catch{picker.value=choice;}
  });
  window.firstMinute?.init();
  attach(document);
  for(const frame of document.querySelectorAll('iframe'))attach(frame.contentDocument);
 }
 window.GuitarI18n={attach,text,lang};
 if(lang!=='en'){
  const script=document.createElement('script');
  script.src='locale-'+lang+'.js';
  script.onload=()=>{dict=window.guitarStrings;ready();};
  script.onerror=()=>{root.lang='en';root.dir='ltr';ready();};
  document.head.append(script);
 }else ready();
})();
