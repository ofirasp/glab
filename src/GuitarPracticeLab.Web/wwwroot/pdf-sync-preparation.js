((root)=>{
'use strict';
function prepare(input){
 const a=root.PdfChordAlignment,song=input.song,analysis=song.chordAnalysis;
 if(!analysis?.changes?.length)throw Error('Analyze chords before preparing PDF sync.');
 const rules=song.extractionRules||{},playback=name=>{const seen=new Set();while(name&&rules[name]&&!seen.has(name)){seen.add(name);name=rules[name];}return name;};
 const key=a.storageKey(song.id,a.identity(song,analysis,{},rules));
 const hits=a.positions(input.pages,'auto',/[\u0590-\u05ff]/.test(song.title||''));
 if(!hits.length)throw Error('No selectable chord text found. Use Manual Follow for a scanned PDF.');
 const mapped=hits.map(h=>({...h,writtenName:h.name,name:playback(h.name)}));
 const changes=analysis.changes.map((c,i)=>({...c,name:playback(c.name),id:String(i),source:i}));
 const entries=a.continueFromAnchors(a.resolveHeldBars(a.align(changes,mapped),changes,mapped),changes,mapped);
 if(!entries.some(e=>e.hit))throw Error('No analyzed chords matched this PDF. Open Sync PDF to review it.');
 const aligned=entries.filter(e=>e.confident).length;
 return {key,state:{anchors:{},skips:{},repeats:[],mode:'auto'},total:entries.length,aligned,toCheck:entries.length-aligned};
}
root.PdfSyncPreparation={prepare};if(typeof module!=='undefined')module.exports=root.PdfSyncPreparation;
})(typeof window==='undefined'?globalThis:window);
