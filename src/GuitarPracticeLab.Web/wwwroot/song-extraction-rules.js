(()=>{
'use strict';
const el=id=>document.getElementById(id);let draft={},automatic={},expected=null,owner=null;
const roots=['C','C#','D','Eb','E','F','F#','G','Ab','A','Bb','B'];
const types=[['','Major'],['m','Minor'],['5','Power'],['6','6'],['m6','Minor 6'],['7','7'],['maj7','Major 7'],['m7','Minor 7'],['sus2','Sus 2'],['sus4','Sus 4'],['add9','Add 9'],['add11','Add 11'],['madd11','Minor add 11'],['9','9'],['maj9','Major 9'],['m9','Minor 9'],['m11','Minor 11'],['dim','Diminished'],['dim7','Diminished 7'],['m7b5','Minor 7 flat 5'],['aug','Augmented']];
el('extractionRuleRoot').replaceChildren(...roots.map(root=>new Option(root,root)));el('extractionRuleType').replaceChildren(...types.map(([value,label])=>new Option(label,value)));
function summary(){if(!song)return;const manual=Object.keys(song.extractionRules||{}).length,auto=analysisTarget().variant==='simple'?Object.keys(song.simpleExtractionRules||{}).length:0;el('extractionRuleSummary').textContent=manual||auto?`${manual} manual · ${auto} automatic`:'';}
function render(){
 const list=el('extractionRuleList');list.replaceChildren();
 for(const [from,to]of Object.entries(automatic)){
  const row=document.createElement('div');row.className='extraction-rule-row';const name=document.createElement('strong');name.textContent=from+' → '+to;const label=document.createElement('small');label.textContent='Simple · automatic';row.append(name,label);list.append(row);
 }
 for(const [from,to]of Object.entries(draft)){
  const row=document.createElement('div');row.className='extraction-rule-row';const name=document.createElement('strong');name.textContent=from+' → '+to;const remove=document.createElement('button');remove.type='button';remove.title='Remove '+from+' rule';remove.setAttribute('aria-label',remove.title);remove.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7"/></svg>';remove.onclick=()=>{if(busy)return;delete draft[from];render();};row.append(name,remove);list.append(row);
 }
 if(!list.children.length){const empty=document.createElement('p');empty.className='hint';empty.textContent='No rules yet. Choose a chord and its replacement below.';list.append(empty);}
 el('addExtractionRule').disabled=!el('extractionRuleFrom').value;
}
function pickSource(){const from=el('extractionRuleFrom').value,parts=/^([A-G][#b]?)/.exec(from);if(parts){if(!roots.includes(parts[1]))el('extractionRuleRoot').add(new Option(parts[1],parts[1]));el('extractionRuleRoot').value=parts[1];}el('extractionRuleType').value='';}
function close(){closeDialog('extractionRulesDialog');openDialog('analyzeChordsDialog');summary();}
el('cancelExtractionRules').onclick=()=>{if(!busy)close();};el('extractionRulesDialog').addEventListener('cancel',event=>{event.preventDefault();if(!busy)close();});
el('openExtractionRules').onclick=()=>operation(async()=>{
 const id=song.id,variant=analysisTarget().variant;audio.pause();
 const [library,pages]=await Promise.all([request('',{cache:'no-store'}),request('/'+id+'/chords?'+new URLSearchParams({variant,v:analysisTarget().pdf.updated}))]);
 if(song?.id!==id)return;const latest=library.find(s=>s.id===id);if(!latest)throw Error('Song no longer exists.');
 owner=id;expected=latest.updated;draft={...(latest.extractionRules||{})};automatic=variant==='simple'?{...(latest.simpleExtractionRules||{})}:{};
 const names=[...new Set([...pages.flatMap(p=>p.chords.map(c=>c.name)),...(activeChordAnalysis()?.changes||[]).map(c=>c.name),...Object.keys(draft),...Object.keys(automatic)].filter(name=>name&&GuitarChords.parse(name)))];
 el('extractionRuleFrom').replaceChildren(...names.map(name=>new Option(name,name)));pickSource();render();el('extractionRuleStatus').textContent='Manual rules apply to both PDFs. Simple-only rules are inferred when its analysis runs.';
 closeDialog('analyzeChordsDialog');openDialog('extractionRulesDialog');
});
el('extractionRuleFrom').onchange=pickSource;
el('addExtractionRule').onclick=()=>{
 if(busy)return;const from=el('extractionRuleFrom').value,to=el('extractionRuleRoot').value+el('extractionRuleType').value;if(!from||!GuitarChords.parse(to))return;
 if(from===to){el('extractionRuleStatus').textContent='Choose a different replacement chord.';return;}
 const next={...draft,[from]:to};for(const key of Object.keys(next)){let name=key;const seen=new Set();while(next[name]){if(seen.has(name)){el('extractionRuleStatus').textContent='These rules would form a loop. Choose another replacement.';return;}seen.add(name);name=next[name];}}
 draft=next;render();el('extractionRuleStatus').textContent='Ready. Save & apply updates every occurrence.';
};
el('saveExtractionRules').onclick=()=>operation(async()=>{
 if(song?.id!==owner)throw Error('Select this song again.');
 await window.AutoPdfFollow?.ready?.();const previous=activeChordAnalysis();
 const result=await request('/'+owner+'/extraction-rules',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({expectedUpdated:expected,rules:draft})});
 if(song?.id!==owner)return;window.SongChordMatch?.stop();song=result;songs=songs.map(s=>s.id===owner?result:s);
 if(alternatePdf&&alternatePdf.id===owner&&!alternatePdf.variant)alternatePdf.chordAnalysis=result.chordAnalysis;
 window.AutoPdfFollow?.extractionRulesChanged(previous,activeChordAnalysis());stageDiagramName='';showPlayingChord(audio.currentTime);update();close();status('Extraction rules saved on the Pi and applied. Chord times and PDF text are unchanged.');
});
new MutationObserver(()=>{if(el('analyzeChordsDialog').open)summary();}).observe(el('analyzeChordsDialog'),{attributes:true,attributeFilter:['open']});
})();
