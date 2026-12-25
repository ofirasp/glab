const assert=require('node:assert/strict'),S=require('../src/GuitarPracticeLab.Web/wwwroot/scales.js');
for(let root=0;root<12;root++)for(const type of Object.keys(S.patterns)){
 const scale=S.build(root,type),allowed=S.patterns[type].intervals;
 assert.ok(scale.notes.every(n=>allowed.includes((n.pc-root+12)%12)),'Every fret is in the selected scale');
 assert.ok(scale.notes.every(n=>n.fret>=0&&n.fret<=24),'Frets are playable');
 const up=S.sequence(scale,'up');
 assert.deepEqual(up,scale.notes);
 assert.equal(up[0].pc,root);
 assert.equal(up.at(-2).midi-up[0].midi,24);
 assert.equal(up.at(-1).midi-up[0].midi,24+allowed[1]);
 assert.ok(up.every((n,i)=>!i||n.midi>up[i-1].midi),'Ascending pitches');
 const both=S.sequence(scale,'both');assert.deepEqual(both,[...up,...up.slice(1,-1).reverse()]);
 assert.ok(both.every((n,i)=>n.midi!==both[(i+1)%both.length].midi),'No repeated turnaround or loop endpoint');
 assert.deepEqual(S.sequence(scale,'down'),[...up].reverse());
}
assert.ok(S.build(4,'major').notes.some(n=>n.name==='G♯'));assert.ok(!S.build(4,'major').notes.some(n=>n.name==='A♭'));
assert.ok(S.build(1,'major').notes.some(n=>n.name==='E♯'));assert.ok(S.build(5,'major').notes.some(n=>n.name==='B♭'));
assert.throws(()=>S.build(12,'major'));assert.throws(()=>S.build(0,'other'));
console.log('PASS 24 key/scale combinations, interval membership, frets, full fretboard patterns and loop turnarounds');

const aMinor=S.sequence(S.build(9,'minorPentatonic'),'both');
assert.deepEqual(aMinor.slice(9,14).map(n=>[n.name,6-n.string,n.fret]),
 [['G',2,8],['A',1,5],['C',1,8],['A',1,5],['G',2,8]]);

const open=S.build(0,'major','open');
assert.deepEqual(open.notes.map(n=>n.midi),[40,41,43,45,47,48,50,52,53,55,57,59,60,62,64,65,67]);
assert.deepEqual(S.sequence(open,'up'),open.notes);
const loop=S.sequence(open,'both');
assert.deepEqual(loop.map(n=>n.midi),[48,50,52,53,55,57,59,60,62,64,65,67,65,64,62,60,59,57,55,53,52,50,48,47,45,43,41,40,41,43,45,47]);
assert.deepEqual(S.sequence(open,'down'),[...open.notes].reverse());
for(let key=0;key<12;key++){
 const first=S.build(key,'major','open'),notes=first.notes;
 assert(first.open && first.maxFret<=4);
 assert.deepEqual(notes.map(n=>n.midi),Array.from({length:29},(_,i)=>40+i)
   .filter(m=>S.patterns.major.intervals.includes((m-key)%12)));
 const pass=S.sequence(first,'both');
 assert(pass[0].root && pass.length===2*notes.length-2);
 assert(pass.every((n,i)=>n.midi!==pass[(i+1)%pass.length].midi));
 assert.deepEqual(S.backingProgression(first),S.backingProgression(S.build(key,'major')));
 assert.equal(S.build(key,'minorPentatonic','open').open,false);
}
console.log('PASS all 12 open major positions and practice sequences');

assert.deepEqual(S.backingProgression(S.build(0,'major')).map(c=>c.name),['C','F','G','C']);
assert.deepEqual(S.backingProgression(S.build(9,'minorPentatonic')).map(c=>c.name),['Am','C','Gsus2','Am']);
for(let root=0;root<12;root++)for(const type of Object.keys(S.patterns)){
 const scale=S.build(root,type);
 for(const chord of S.backingProgression(scale)){
  assert.ok([chord.bass,chord.bass+7,...chord.notes].every(note=>S.patterns[type].intervals.includes((note-root+12)%12)));
 }
}
console.log('PASS backing chords stay inside all 24 scales');
