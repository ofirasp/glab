const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const file=require.resolve('../App/Resources/Raw/wwwroot/progress.js');
const {day,blank}=require(file);
const book={},today=day(new Date());
for(let i=0;i<365;i++)book['a'.repeat(32)+':'+(today-i)]={...blank(),seconds:300};
let pro=false;
class Element{
 children=[];style={};
 append(node){this.children.push(node)}
 before(node){this.nav=node}
 setAttribute(k,v){this[k]=v}
 replaceChildren(){this.children=[]}
 showModal(){this.open=true}
}
const nodes={},get=id=>nodes[id]??=new Element();
const document={getElementById:get,createElement:()=>new Element(),createElementNS:()=>new Element(),addEventListener(){}};
vm.runInNewContext(fs.readFileSync(file,'utf8'),{document,crypto:require('node:crypto').webcrypto,performance,
 window:{hasPro:()=>pro,addEventListener(){}},localStorage:{getItem:key=>key==='guitar.progress.days.v2'?JSON.stringify(book):null,setItem(){}},
 MutationObserver:class{observe(){}},setInterval(){}});
get('progressEntry').onclick();
// 365 five-minute days give 3650 base XP plus the two streak bonuses.
const shield=id=>get(id).children[1].children[0].children[0];
for(const id of ['progressEntry','progressHero']){
 assert.equal(shield(id).textContent,'5');
 assert.equal(shield(id)['aria-hidden'],'true');
}
const tabs=get('progressHero').nav.children,body=get('progressDetails');
const rows=cls=>body.children.filter(n=>n.className===cls);
assert.equal(rows('pg-badges')[0].children.length,6);
tabs[1].onclick();assert.equal(rows('pg-upgrade').length,1);
tabs[2].onclick();assert.equal(rows('pg-line pg-day').length,7);
pro=true;
tabs[2].onclick();assert.equal(rows('pg-line pg-day').length,14);
rows('pg-more')[0].onclick();assert.equal(rows('pg-line pg-day').length,28);
tabs[3].onclick();assert.equal(rows('pg-rewards').flatMap(n=>n.children).length,9);
tabs[0].onclick();assert.equal(get('progressHero').hidden,false);
console.log('All views, awards, Free limits and Pro paging passed with a year of history.');
