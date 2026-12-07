(()=>{'use strict';
 function startAtZero(notes){
  if(!notes.length)return [];const first=Math.min(...notes.map(n=>n.beat));
  return notes.map(n=>({...n,beat:n.beat-first}));
 }
 function refresh(part,extracted){
  const notes=part?.notes;
  if(!Array.isArray(notes)||!notes.length||!Array.isArray(extracted)||extracted.length!==notes.length)throw Error('The PDF note sequence differs from your edited notes. Your edits were kept; review the notes before refreshing timing.');
  if(notes.some((n,i)=>n.string!==extracted[i].string||n.fret!==extracted[i].fret)||extracted.some(n=>!Number.isFinite(n.beat)||n.beat<0||!Number.isFinite(n.length)||n.length<=0))throw Error('The PDF note sequence differs from your edited notes. Your edits were kept; review the notes before refreshing timing.');
  // This explicit operation updates timing only. Keep user-selected tempo,
  // boundaries, pitches, techniques and manually positioned PDF highlights.
  return {...part,notes:startAtZero(notes.map((n,i)=>({...n,beat:extracted[i].beat,length:extracted[i].length,spot:n.spot||extracted[i].spot})))};
 }
 const api={refresh,startAtZero};if(typeof module!=='undefined'&&module.exports)module.exports=api;else window.RiffNoteTiming=api;
})();
