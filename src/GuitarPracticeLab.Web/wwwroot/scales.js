/* Standard-tuning patterns. String index 0 is low E; MIDI preserves octaves. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.GuitarScales=api;})(globalThis,()=>{
'use strict';
const names=['C','C♯','D','E♭','E','F','F♯','G','A♭','A','B♭','B'];
const tuning=[40,45,50,55,59,64],roots=[8,9,10,11,12,1,2,3,4,5,6,7];
const patterns={minorPentatonic:{name:'Minor pentatonic',intervals:[0,3,5,7,10],frets:[[0,3],[0,2],[0,2],[0,2],[0,3],[0,3]]},major:{name:'Major',intervals:[0,2,4,5,7,9,11],frets:[[0,2],[-1,0,2],[-1,1,2],[-1,1,2],[0,2],[-1,0,2]]}};
function spelling(root,type,interval){
 const letters=['C','D','E','F','G','A','B'],natural=[0,2,4,5,7,9,11],degree=patterns[type].intervals.indexOf(interval),steps=type==='major'?[0,1,2,3,4,5,6]:[0,2,3,4,6],letter=(letters.indexOf(names[root][0])+steps[degree])%7;
 let accidental=((root+interval)%12-natural[letter]+12)%12;if(accidental>6)accidental-=12;
 return {name:letters[letter]+(accidental<0?'♭'.repeat(-accidental):'♯'.repeat(accidental)),accidental};
}
function build(root,type,position){
 root=Number(root);if(!Number.isInteger(root)||root<0||root>11||!patterns[type])throw Error('Choose a valid key and scale.');
 const open=position==='open'&&type==='major';
 const shape=patterns[type],start=open?0:roots[root],notes=[];
 // Use the lowest frets, switching strings before doubling the next open pitch.
 const fretsByString=open?tuning.map((pitch,string)=>
  [0,1,2,3,4].filter(fret=>pitch+fret<(tuning[string+1]??Infinity)
   &&shape.intervals.includes((pitch+fret-root)%12))):shape.frets;
 fretsByString.forEach((frets,string)=>frets.forEach(offset=>{const fret=start+offset,midi=tuning[string]+fret,pc=midi%12,interval=(pc-root+12)%12,spelled=spelling(root,type,interval);notes.push({string,fret,midi,pc,name:spelled.name,octave:Math.floor((midi-spelled.accidental)/12)-1,root:pc===root});}));
 return {root,type,open,name:names[root]+' '+shape.name.toLowerCase(),notes,ascending:notes,minFret:Math.min(...notes.map(n=>n.fret)),maxFret:Math.max(...notes.map(n=>n.fret)),bassMidi:36+root};
}
function sequence(scale,direction){
 const up=scale.ascending;
 if(scale.open&&direction==='both'){
  // Keep the open pattern starting on the tonic while traversing the entire position.
  const start=up.findIndex(note=>note.root);
  return [...up.slice(start),...up.slice(1,-1).reverse(),...up.slice(0,start)];
 }
 if(direction==='down')return [...up].reverse();
 if(direction==='both')return [...up,...up.slice(1,-1).reverse()];
 return [...up];
}
function backingProgression(scale){
 const minor=scale.type==='minorPentatonic';
 const degrees=minor?[[0,'m',[0,3,7]],[3,'',[0,4,7]],[10,'sus2',[0,2,7]],[0,'m',[0,3,7]]]
                    :[[0,'',[0,4,7]],[5,'',[0,4,7]],[7,'',[0,4,7]],[0,'',[0,4,7]]];
 return degrees.map(([interval,suffix,triad])=>{
  const root=(scale.root+interval)%12;
  const name=spelling(scale.root,scale.type,interval).name+suffix;
  return {name,bass:36+root,notes:triad.map(offset=>48+root+offset)};
 });
}
return {names,patterns,build,sequence,backingProgression};
});
