const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const root=__dirname+'/../App/Resources/Raw/wwwroot/';
class Element{
 children=[];style={};
 append(n){this.children.push(n)}
 before(){} addEventListener(){}
 setAttribute(k,v){this[k]=v}
 replaceChildren(){this.children=[]}
 showModal(){this.open=true}
 close(){this.open=false}
}
const {combine,fresh}=require(root+'progress.js');
const key='guitar.progress.days.v2';
function device(store=new Map()){
 const nodes={},get=id=>nodes[id]??=new Element(),events={},packets=[];
 const document={getElementById:get,createElement:()=>new Element(),createElementNS:()=>new Element(),
  querySelector:()=>null,querySelectorAll:()=>[],addEventListener(){}};
 const window={addEventListener:(k,f)=>events[k]=f,dispatchEvent:e=>events[e.type]?.(e),
  webkit:{messageHandlers:{songs:{postMessage:s=>packets.push(JSON.parse(s).value.rows)}}}};
 const localStorage={getItem:k=>store.get(k)??null,setItem(k,v){if(this.full)throw Error();store.set(k,v)}};
 const ctx=vm.createContext({document,window,localStorage,performance,crypto:require('node:crypto').webcrypto,
  CustomEvent:class{constructor(type,{detail}){Object.assign(this,{type,detail})}},
  MutationObserver:class{observe(){}},setInterval(){},setTimeout(){return 1},clearTimeout(){}});
 for(const file of ['progress.js','cloud-practice.js'])vm.runInContext(fs.readFileSync(root+file,'utf8'),ctx);
 const sync=window.cloudPractice;
 return {get,store,localStorage,log:()=>window.GuitarProgress.log({kind:'clean',score:90,seconds:180}),
  send(){sync.connect('test');sync.sync(true);return packets.shift()},
  receive(...files){sync.receive({library:'test',files})},
  read:()=>JSON.parse(store.get(key)),click:id=>get(id).onclick()};
}
const a=device(),b=device();
a.store.set('guitar.saved-routines.v1','[]');
a.log();b.log();
const old=a.send(),remote=b.send(),original=a.read();
a.click('openProgressReset');a.click('cancelProgressReset');
assert.deepEqual(a.read(),original);
a.click('openProgressReset');a.localStorage.full=true;a.click('confirmProgressReset');
assert.deepEqual(a.read(),original);
assert.equal(a.get('progressReset').open,true);
a.localStorage.full=false;a.click('confirmProgressReset');
assert.equal(a.get('progressReset').open,false);
assert.equal(a.get('progressEntry').children[1].children[0].children[0].textContent,'1');
a.receive(old,remote);
assert.deepEqual(Object.keys(a.read()),['reset']);
assert.deepEqual(combine(a.read()),fresh());
assert.equal(a.store.get('guitar.saved-routines.v1'),'[]');
const reset=a.send();
b.receive(old,reset,remote);
assert.deepEqual(b.read(),a.read());
a.receive(remote);
b.log();
const newer=b.send();
for(const pair of Object.values(remote))pair[0]+=5000;
a.send();a.receive(newer,remote,old);
assert.deepEqual(a.read(),b.read());
assert.equal(combine(a.read()).seconds,180);
const reloaded=device(a.store);
reloaded.log();
assert.equal(Object.keys(reloaded.read()).length,3);
console.log('Reset cancellation, failed write, in-flight sync, stale copies, restart and new practice passed.');
