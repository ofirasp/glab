const assert=require('assert/strict'),{generate,goals}=require('../src/GuitarPracticeLab.Web/wwwroot/routine-plan.js');
for(const goal of Object.keys(goals))for(let minutes=5;minutes<=60;minutes++){
 const plan=generate(minutes,goal),steps=plan.steps;
 assert.equal(steps.reduce((sum,s)=>sum+s.seconds,0),minutes*60,`${goal} ${minutes}: exact total`);
 assert.equal(steps[0].kind,'warmup');assert.equal(steps.at(-1).kind,'song');
 assert.ok(steps.every(s=>s.seconds>0&&s.note&&s.title));
 assert.ok(steps.filter(s=>s.kind==='changes').every(s=>s.seconds===60),'Chord changes stay one-minute rounds');
 assert.ok(steps.filter(s=>!['song','warmup','rest','changes'].includes(s.kind)).every(s=>s.seconds<=180));
 if(minutes>=20){assert.ok(steps.some(s=>s.kind==='rest'));assert.ok(steps.filter(s=>s.kind==='changes').length<=6);}
 if(minutes<8)assert.equal(new Set(steps.filter(s=>!['song','warmup','rest'].includes(s.kind)).map(s=>s.kind)).size,1);
 assert.ok(steps.every((s,i)=>s.kind!=='rest'||(i>0&&i<steps.length-1&&steps[i-1].kind!=='rest')),'No adjacent or edge breaks');
}
assert.notDeepEqual(generate(10,'balanced').steps.map(s=>s.kind),generate(10,'rhythm').steps.map(s=>s.kind));
assert.ok(generate(20,'songs').steps.filter(s=>s.kind==='song').reduce((n,s)=>n+s.seconds,0)>generate(20,'changes').steps.filter(s=>s.kind==='song').reduce((n,s)=>n+s.seconds,0));
assert.equal(generate('bad','bad').minutes,10);assert.equal(generate(100).minutes,60);assert.equal(generate(-1).minutes,5);
console.log('PASS 280 routine plans: exact duration, goal-specific activities, bounded drills, one-minute changes, warm-up, recovery and song application');
