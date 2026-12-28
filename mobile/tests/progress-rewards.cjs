const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const file=require.resolve('../App/Resources/Raw/wwwroot/progress.js');
const {day,blank}=require(file);
const book={['a'.repeat(32)+':'+day(new Date())]:{...blank(),points:240}};
const jobs=[],nodes={},listeners={};
let busy=false;
class Element{
 children=[];style={};
 append(el){this.children.push(el)}
 before(){}
 setAttribute(k,v){this[k]=v}
 replaceChildren(){this.children=[]}
 showModal(){this.open=true}
 close(){this.open=false;this.onclose()}
 remove(){this.removed=true}
}
const get=id=>nodes[id]??=new Element();
const document={body:new Element(),getElementById:get,createElement:()=>new Element(),createElementNS:()=>new Element(),
 addEventListener(){},querySelector:()=>busy?{}:null};
const window={addEventListener:(e,fn)=>listeners[e]=fn};
vm.runInNewContext(fs.readFileSync(file,'utf8'),{document,crypto:require('node:crypto').webcrypto,performance,
 window,localStorage:{getItem:key=>key==='guitar.progress.days.v2'?JSON.stringify(book):null,setItem(){}},
 MutationObserver:class{observe(){}},setInterval(){},setTimeout(fn){jobs.push(fn);return 1}});
const progress=window.GuitarProgress,els=document.body.children,step=()=>jobs.shift()();
assert.equal(jobs.length,0);
progress.activity(true);
progress.log({kind:'clean',score:100});
step();assert.equal(els.length,0);
progress.activity(false);
busy=true;step();assert.equal(els.length,0);
busy=false;step();assert.equal(els[0].className,'pg-win');
const card=els[0].children[0];
assert.equal(card.children[3].textContent,'Level 2 · Guitar Explorer');
assert.equal(card.children[4].textContent,'You’ve earned 250 XP.');
card.children.at(-1).onclick();step();
assert.equal(els[1].className,'pg-earned');
assert.equal(els[1].role,'status');
assert.equal(els[1].children[0].className,'pg-ribbon');
assert.equal(els[1].children[0]['aria-hidden'],'true');
assert.equal(els[1].children[1].children[1].textContent,'Perfect chord');
step();assert(els[1].removed);
progress.log({kind:'clean',score:100});
assert.equal(jobs.length,0);
listeners['practice-restored']({detail:new Set([progress.storage])});
assert.equal(jobs.length,0);
console.log('Activity and dialog deferral, level up, achievement queue, deduplication and silent restore passed.');
