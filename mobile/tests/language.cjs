// Offline checks for shared mobile language selection and generated labels.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = f => fs.readFileSync(path.join(__dirname,'../App/Resources/Raw/wwwroot',f),'utf8');

function start(device, stored) {
 const saved = new Map([['guitar.uiLanguage',stored]]);
 let reloads = 0;
 const picker = {addEventListener(type,fn){this[type]=fn;}};
 const context = vm.createContext({
  document:{
   documentElement:{}, getElementById:()=>picker, querySelectorAll:()=>[],
   createElement:()=>({}), head:{append(script){
    assert.match(script.src,/^locale-(es|he|fr|de|pt|ar|it|ru|ja|ko|pl|tr)\.js$/);
    vm.runInContext(read(script.src),context);
    script.onload();
   }}
  },
  navigator:{languages:[device]}, window:{},
  location:{reload(){reloads++;}},
  localStorage:{getItem:k=>saved.get(k),setItem:(k,v)=>saved.set(k,v),removeItem:k=>saved.delete(k)}
 });
 vm.runInContext(read('language.js'),context);
 return {...context.window.GuitarI18n,root:context.document.documentElement,
  select(value){picker.value=value;picker.change();assert.equal(reloads,1);return saved.get('guitar.uiLanguage');}};
}
for(const lang of ['es','pt','fr','he','de','ar','it','ru','ja','ko','pl','tr']){
 const app=start(lang==='pt'?'pt-PT':lang);
 assert.equal(app.root.lang,lang==='pt'?'pt-BR':lang);
 assert.equal(app.root.dir,['ar','he'].includes(lang)?'rtl':'ltr');
 for(const label of ['No scores yet. This starter plan will help you get your first scores.','Use headphones','Skill scores','Practice history','Full history','Charts & trends','Personalized practice plans','Settings','My Progress','Chord Clean Check','Start 7-day free trial','Level 1 · Beginner','3 of 5 assessed','2 measured attempts','Subscribe · ₪119.90 / year']){
  assert.notEqual(app.text(label),label,lang+' '+label);
 }
 assert.ok(app.text('Subscribe · ₪119.90 / year').includes('₪119.90'));
 for(const note of ['Am','Bm','Eb','Ab','Bb','G','Em7','Am G','C/E','F#','DADGAD'])assert.equal(app.text(note),note);
 if(lang!=='he'){
  const expected={ar:['أحد','دستان','وتر','سلّم'],it:['Dom','Tasto','Corda','Scala'],ru:['Вс','Лад','Струна','Гамма'],ja:['日','フレット','弦','音階'],ko:['일','프렛','줄','음계'],pl:['Niedz.','Próg','Struna','Gama'],tr:['Paz','Perde','Tel','Gam'],es:['Dom','Traste','Cuerda','Escala'],pt:['Dom','Casa','Corda','Escala'],de:['So','Bund','Saite','Tonleiter'],fr:['Dim','Case','Corde','Gamme']}[lang];
  assert.deepEqual(['Sun','Fret','String','Scale'].map(k=>app.text(k)),expected);
  for(const phrase of ['Exercise 1 / 16','Block 1 of 5','1 Minute Changes · round 2','String 6 · fret 5','Shape 1 / 12','Pluck string 6 (E2)','Tap any F# in this fret range. Any octave counts.','2 notes. Review pitches and timing before saving.','Position updated for note 4.','0 correct / 0 taps','8 changes','Check note 5 for invalid values or duplicate string and beat.']){
   assert.notEqual(app.text(phrase),phrase,lang+' '+phrase);
   assert.deepEqual(app.text(phrase).match(/\d+/g),phrase.match(/\d+/g));
  }
  assert.ok(app.text('Tap any F# in this fret range. Any octave counts.').includes('F#'));
  assert.doesNotMatch(read('locale-'+lang+'.js'),/&amp;/);
 }
 const safety=JSON.parse(read('safety-'+lang+'.json'));
 assert.equal(Object.keys(safety).length,16);
 for(const [key,value] of Object.entries(safety)){
  assert.ok(value);
  if(key.includes('bna.co.il'))assert.ok(value.includes('bna.co.il')&&value.includes('90'));
 }
}
// Keep the audited catalogs aligned across both mobile clients.
const catalog=lang=>{
 const context={window:{}};
 vm.runInNewContext(read('locale-'+lang+'.js'),context);
 return context.window.guitarStrings;
};
const labels=Object.keys(catalog('he')).sort();
const androidPrivacy=labels.find(k=>k.startsWith('Guitar Lab uses the microphone with your permission'));
assert.ok(androidPrivacy && androidPrivacy.length>750);
for(const lang of ['he','ar','ru','it','pl','tr','ja','ko']){
 const app=start(lang), strings=catalog(lang);
 assert.deepEqual(Object.keys(strings).sort(),labels,lang);
 for(const key of labels){
  assert.ok(strings[key].trim(),lang+' '+key);
  assert.deepEqual(strings[key].match(/{\w+}/g),key.match(/{\w+}/g),lang+' '+key);
 }
 for(const label of ['Guitar tuning','Show Chord Focus.','Add note','Choose image','Refresh PDF timing',
   'Use this chord','Pluck each string, then strum. The next chord appears automatically.',
   'Next → G','Then Am','A minor · Guitar, bass & drums · 60 BPM','Open exercise ↗']){
  assert.notEqual(app.text(label),label,lang+' '+label);
 }
 assert.equal(app.text(androidPrivacy.replace(' Google Play','\nGoogle Play')),strings[androidPrivacy]);
 assert.ok(app.text('Next → C#m').endsWith('C#m'));
 assert.ok(app.text('Then Am').endsWith('Am'));
 assert.equal(app.text('Am G C/E'), 'Am G C/E');
 assert.doesNotMatch(app.text('A minor · Guitar, bass & drums · 60 BPM'),/minor|drums/);
 assert.equal(app.text('A minor · Guitar, bass & drums · 60 BPM').endsWith('60 BPM'),true);
}
const he=start('he-IL');
assert.equal(he.text('Saved routine'),'אימון שמור');
assert.doesNotMatch(read('locale-he.js'),/להציל|שגרת הצלה/);
for(const label of ['Backing track','Backing Track'])assert.equal(he.text(label),'ליווי מוזיקלי');
assert.equal(he.text('Vocals Only'),'שירה בלבד');
assert.equal(he.text('Chord match ready'),'תרגול התאמת אקורדים מוכן');
assert.equal(he.text('Starting chord match…'),'מכין תרגול התאמת אקורדים…');
assert.equal(he.text('Shoulder rolls'),'סיבובי כתפיים');
assert.equal(he.text('Exercise 1 / 16'),'תרגיל 1 מתוך 16');
assert.equal(he.text('1 Minute Changes · round 2'),'מעברים בדקה · סבב 2');
assert.equal(he.text('Block 1 of 5'),'חלק 1 מתוך 5');
assert.equal(he.text('More ↓'),'עוד ↓');
assert.equal(he.text('Train your chord hearing'),'זיהוי אקורדים משמיעה');
for(const label of ['Adv','Advanced'])assert.equal(he.text(label),'מתקדם');
assert.equal(he.text('String 6 · fret 5'),'מיתר 6 · סריג 5');
assert.equal(he.text('Achievements · 0 / 6'),'הישגים · 0 מתוך 6');
assert.equal(he.text('Pluck string 6 (E2)'),'פרטו על מיתר 6 (E2)');
assert.equal(he.text('Note faded · pluck again'),'הצליל דעך · פרטו שוב');
assert.equal(he.text('Back'),'חזרה');
for(const label of ['Note','note'])assert.equal(he.text(label),'תו');
for(const label of ['Notes','notes'])assert.equal(he.text(label),'תווים');
assert.equal(he.text('Song notes'),'הערות לשיר');
assert.equal(he.text('1 notes · drag arrows to adjust'),'תו אחד · גררו את החצים להתאמה');
assert.equal(he.text('5 of 6 notes matched'),'5 מתוך 6 תווים נכונים');
assert.doesNotMatch(read('locale-he.js'),/פתק/);
assert.equal(he.text('‹ Back'),'‹ חזרה');
assert.doesNotMatch(read('songs.css'),/#songBack::after/);
assert.doesNotMatch(read('index.html'),/>‹ Back</);
assert.match(read('navigation.css'),/:dir\(rtl\)::before/);
assert.equal(start('iw-IL').lang,'he');
assert.equal(start('zh-CN','invalid').lang,'en');
assert.equal(start('fr-FR','en').lang,'en');
assert.equal(start('en-US').select('he'),'he');
assert.equal(start('en-US','fr').select(''),undefined);
console.log('Language settings, fallback, chord names, pricing, progress and safety labels passed.');
