const assert = require('node:assert/strict');
require('../src/GuitarPracticeLab.Web/wwwroot/chord-shapes.js');
const roots=['C','C#','Db','D','D#','Eb','E','F','F#','Gb','G','G#','Ab','A','A#','Bb','B'];
const qualities=['','m','7','maj7','m7','sus2','sus4','dim','dim7','aug','6','m6','add9','9','m7b5','6add9','m11','add11','madd11'];
let voicings=0;
for(const r of roots)for(const q of qualities){const n=r+q,c=GuitarChords.parse(n),shapes=GuitarChords.shapes(n);assert.ok(shapes.length,n);for(const s of shapes){assert.ok(GuitarChords.valid(s.frets,c),n);assert.ok(s.labels.every(f=>f===null||(f>=1&&f<=4)),n);voicings++;}}
for(const n of ['C/G','D/F#','Am/G','Bb/D'])assert.ok(GuitarChords.shapes(n).length,n);
for(const n of ['<script>','Hm','Cunknown'])assert.equal(GuitarChords.shapes(n).length,0,n);
assert.deepEqual(GuitarChords.shapes('C')[0].frets,[-1,3,2,0,1,0]);
assert.equal(GuitarChords.parse('F♯min7').root,6);
assert.deepEqual(GuitarChords.parse('Db').notes,GuitarChords.parse('C#').notes);
console.log(`${roots.length*qualities.length} chord names, ${voicings} pitch-checked voicings passed.`);

const twoFingerG=GuitarChords.shapes('G').find(shape=>shape.frets.join(',')==='3,-1,0,0,0,3');
assert.deepEqual(twoFingerG?.labels,[2,null,null,null,null,3]);

assert.deepEqual(GuitarChords.shapes('Bm11')[0].frets,[-1,2,0,2,2,0]);
assert.deepEqual(GuitarChords.parse('Bm11').notes.slice().sort((a,b)=>a-b),[1,2,4,6,9,11]);
assert.ok(!GuitarChords.valid([-1,2,0,2,0,0],GuitarChords.parse('Bm11')), 'Minor eleventh must include its ninth');

assert.ok(GuitarChords.shapes("Dadd11").some(s=>s.frets.join(",")==="-1,-1,0,0,3,2"));

const songChords=require('./fixtures/riffs/give-a-little-bit-chords.json');
for(const name of songChords){const chord=GuitarChords.parse(name),shapes=GuitarChords.shapes(name);assert.ok(shapes.length,name+' has a guitar shape');for(const shape of shapes)assert.ok(GuitarChords.valid(shape.frets,chord),name);}
const em9a=GuitarChords.parse('Em9/A');
assert.deepEqual(GuitarChords.shapes('Em9/A')[0].frets,[-1,0,2,0,3,2]);
assert.deepEqual(em9a.requiredNotes.slice().sort((a,b)=>a-b),[2,4,6,7,9]);
assert.equal(GuitarChords.valid([-1,0,2,0,0,2],em9a),false,'Emadd9/A lacks the D required for Em9/A');
assert.equal(GuitarChords.valid([-1,0,2,0,3,0],em9a),false,'Em9/A must include its ninth F#');
assert.equal(GuitarChords.valid([0,-1,2,0,3,2],em9a),false,'Em9/A must have A in the bass');
for(const name of ['E9/A','Emaj9/A','Em9/A','Em9/B']){const chord=GuitarChords.parse(name);assert.ok(GuitarChords.shapes(name).length,name);for(const shape of GuitarChords.shapes(name))assert.ok(GuitarChords.valid(shape.frets,chord),name);}
assert.ok(GuitarChords.parse('Em9/B').requiredNotes.includes(11),'A fifth used as the named bass remains required');
console.log('PASS every chord in Give A Little Bit, extended slash ninth voicing and required bass/third/seventh/ninth protection');

const openFmaj7=GuitarChords.shapes('Fmaj7')[0];
assert.deepEqual(openFmaj7.frets,[-1,-1,3,2,1,0]);
assert.deepEqual(openFmaj7.labels,[null,null,3,2,1,null]);
assert.equal(openFmaj7.barre,null);
console.log('PASS preferred open Fmaj7 xx3210, fingers 3/2/1 and open high E');

for (const name of ['G#','Ab','G♯','A♭']) {
 const shape=GuitarChords.shapes(name)[0];
 assert.deepEqual(shape.frets,[4,6,6,5,4,4],name);
 assert.deepEqual(shape.labels,[1,3,4,2,1,1],name);
 assert.deepEqual(shape.barre,{fret:4,from:0,to:5},name);
}
console.log('PASS preferred G-sharp/A-flat major 466544, full fourth-fret barre and fingers 1/3/4/2/1/1');

const barreQualities=['','m','7','maj7','m7','sus2','sus4','7sus4','7sus2','dim7','m7b5','9','m9'];
for (const root of roots) for(const quality of barreQualities) {
 const name=root+quality,shapes=GuitarChords.shapes(name);
 assert.ok(shapes.some(shape=>shape.barre),name+' has a selectable barre form');
}
assert.deepEqual(GuitarChords.shapes('A')[0].frets,[-1,0,2,2,2,0]);
const aBarre=GuitarChords.shapes('A')[1];
assert.deepEqual(aBarre.frets,[5,7,7,6,5,5]);
assert.deepEqual(aBarre.labels,[1,3,4,2,1,1]);
assert.deepEqual(aBarre.barre,{fret:5,from:0,to:5});
for(const root of roots) for(const quality of ['','m','7','maj7','m7','sus4','7sus4']) {
 const chord=GuitarChords.parse(root+quality),shapes=GuitarChords.shapes(root+quality);
 for (const [pitch,form] of [[4,quality==='m'?[0,2,2,0,0,0]:quality===''?[0,2,2,1,0,0]:null],[9,quality==='m'?[-1,0,2,2,1,0]:quality===''?[-1,0,2,2,2,0]:null]]) {
  if(!form)continue;const fret=(chord.root-pitch+12)%12||12;
  const expected=form.map(f=>f<0?-1:f+fret);
  assert.ok(shapes.some(s=>s.frets.join(',')===expected.join(',')),root+quality+' movable root '+pitch);
 }
}
console.log('PASS selectable barre families in every key, both major/minor root forms, A 577655 and unchanged open-A default');

const openEsus4=GuitarChords.shapes('Esus4')[0];
assert.deepEqual(openEsus4.frets,[0,2,2,2,0,0]);
assert.deepEqual(openEsus4.labels,[null,2,3,4,null,null]);
assert.equal(openEsus4.barre,null);
assert.ok(GuitarChords.valid(openEsus4.frets,GuitarChords.parse('Esus4')));
console.log('PASS preferred open Esus4 022200, separate fingers 2/3/4 and open low E/B/high E');

const slashDExamples=[
 ['G/D',[-1,-1,0,4,3,3],[null,null,null,2,1,1],{fret:3,from:4,to:5}],
 ['G/D',[-1,-1,0,7,8,7],[null,null,null,1,3,2],null],
 ['A/D',[-1,-1,0,6,5,5],[null,null,null,2,1,1],{fret:5,from:4,to:5}]
];
for(const [name,frets,labels,barre] of slashDExamples){
 const choices=GuitarChords.shapes(name),shape=choices.find(s=>s.frets.join(',')===frets.join(','));
 assert.ok(shape,name+' supplied shape remains within the selectable choices');
 assert.deepEqual(shape.labels,labels);assert.deepEqual(shape.barre,barre);
 assert.ok(GuitarChords.valid(shape.frets,GuitarChords.parse(name)));
 assert.equal(choices.filter(s=>s.frets.join(',')===frets.join(',')).length,1,'No duplicate voicing');
}
assert.deepEqual(GuitarChords.shapes('G/D').slice(0,2).map(s=>s.frets),[[-1,-1,0,4,3,3],[-1,-1,0,7,8,7]]);
assert.deepEqual(GuitarChords.shapes('A/D')[0].frets,[-1,-1,0,6,5,5]);
console.log('PASS both supplied G/D forms xx0433/xx0787 and A/D xx0655 with open D bass, muted low strings and matching small barres');

for(const name of ['Emadd11/A','EmAdd11/A','EmADD11/A']){
 const shape=GuitarChords.shapes(name)[0];
 assert.deepEqual(shape.frets,[-1,0,2,0,0,0],name);
 assert.deepEqual(shape.labels,[null,null,1,null,null,null]);assert.equal(shape.barre,null);
 assert.ok(GuitarChords.valid(shape.frets,GuitarChords.parse(name)));
 assert.deepEqual(GuitarChords.parse(name).notes.slice().sort((a,b)=>a-b),[4,7,9,11]);
 assert.equal(GuitarChords.valid([-1,0,2,2,0,0],GuitarChords.parse(name)),false,'Minor chord needs G');
 assert.equal(GuitarChords.valid([0,0,2,0,0,0],GuitarChords.parse(name)),false,'Slash A must be the lowest sounding note');
 assert.equal(GuitarChords.valid([-1,0,0,0,0,0],GuitarChords.parse(name)),false,'Added eleventh does not imply a seventh D');
}
for(const root of roots)for(const [alias,canonical]of [['Add9','add9'],['ADD11','add11'],['mAdd11','madd11']]){
 assert.deepEqual(GuitarChords.parse(root+alias),GuitarChords.parse(root+canonical));
 assert.deepEqual(GuitarChords.shapes(root+alias).map(s=>s.frets),GuitarChords.shapes(root+canonical).map(s=>s.frets));
}
console.log('PASS preferred Emadd11/A x02000, uppercase Add aliases in every key, minor-third/open-A bass and no implied seventh');
