const assert=require('node:assert/strict');
const {fresh,day,record,streak,rating,songTracker}=require('../App/Resources/Raw/wwwroot/progress.js');
const d=fresh(),today=day(new Date(2026,11,31));
assert.equal(day(new Date(2027,0,1)),today+1);
assert.equal(rating(d).overall,null);
record(d,today,{seconds:299});
assert.equal(d.xp,0);
record(d,today,{seconds:1});
assert.equal(d.xp,10);
for(let i=1;i<7;i++) record(d,today+i,{kind:'clean',score:100});
assert.equal(d.xp,10+60+30+100);
assert.equal(streak(d,today+7),7);
assert.equal(streak(d,today+8),0);
assert(d.badges.week&&d.badges.clean);
const a=fresh();
record(a,today,{kind:'changes',score:0});
record(a,today,{kind:'clean',score:100});
assert.equal(rating(a).overall,56);
record(a,today,{kind:'changes',score:100});
assert.equal(a.xp,45);
assert.equal(rating(a).rows[1].value,67);
for(let i=0;i<10;i++)record(a,today,{kind:'changes',score:0});
assert.equal(rating(a).rows[1].value,0);
assert(a.badges.speed);
for(let i=0;i<12;i++)record(a,today,{kind:'scales',setting:String(i)});
assert(a.badges.keys);
assert.equal(rating(a).rows[3].value,null);
const events=[],song=songTracker(e=>events.push(e));
const play=(from,to)=>{for(let t=from;t<to;t++)song.clock(t,true,100);song.clock(to,false,100);};
play(0,10);play(95,100);
assert.equal(events.length,0);
song.reset();
for(let i=0;i<15;i++)play(0,10);
assert.equal(events.length,0);
song.reset();
song.match(0,false);song.match(0,true);song.match(1,false);
play(0,40);play(40,100);song.clock(100,false,100);
assert.deepEqual(events,[{kind:'match',score:50},{kind:'song'}]);
console.log('Progress ledger, streaks, ratings, achievements and song playback passed.');

const {blank,append,combine,migrate,valid}=require('../App/Resources/Raw/wwwroot/progress.js');
const left='a'.repeat(32),right='b'.repeat(32);
const book={};
function add(device,date,event,time){
 append(book[device+':'+date]??=blank(),event,time);
}
add(left,today,{seconds:180,kind:'clean',score:50},100);
add(right,today,{seconds:120,kind:'clean',score:100},200);
for(let i=1;i<7;i++){
 add(left,today+i,{seconds:30},100+i);
 add(right,today+i,{seconds:30},200+i);
}
const combined=combine(book);
assert.equal(combined.xp,20+15+20+30+100);
assert.equal(combined.seconds,660);
assert.equal(combined.badges.week,true);
assert.deepEqual(combined.scores.clean,[100,50]);
assert.deepEqual(combine(Object.fromEntries(Object.entries(book).reverse())),combined);
assert.deepEqual(combine({...book,...structuredClone(book)}),combined);
assert(!valid(left+':'+today,{...blank(),samples:[[234,'__proto__',90]]}));
assert(!valid(left+':'+today,{...blank(),seconds:-1}));
const long={},baseline=fresh();
for(let i=0;i<300;i++){
 const event={kind:i%2?'strum':'bar',score:(i*13)%101,seconds:3};
 append(long[left+':'+today]??=blank(),event,i+1);
 record(baseline,today,event);
}
assert.deepEqual(combine(long),baseline);
for(const legacy of [baseline,d,a]){
 const restored=combine(migrate(legacy,left));
 assert.equal(restored.xp,legacy.xp);
 assert.deepEqual(restored.scores,legacy.scores);
 assert.deepEqual(restored.badges,legacy.badges);
}
console.log('Progress merge, compact history, shared milestones and preview migration passed.');
