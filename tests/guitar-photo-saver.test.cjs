const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../src/GuitarPracticeLab.Web/wwwroot');
class Element{
 constructor(){this.hidden=true;this.dataset={};this.style={};this.children=[];this.events={};this.classes=new Set();this.classList={add:v=>this.classes.add(v),remove:v=>this.classes.delete(v)};}
 prepend(v){this.children.unshift(v);}setAttribute(){}addEventListener(t,fn){this.events[t]=fn;}setPointerCapture(){}
}
(async()=>{
 const shield=new Element(),clock=new Element(),frame={contentWindow:{}},events={},documentEvents={},intervals=new Map();let intervalId=0,poll,now=0,active=false,style='black',deferred=null,failImage='';
 const document={hidden:false,createElement:()=>new Element(),getElementById:id=>({screenWakeShield:shield,saverClock:clock,practiceFrame:frame})[id],addEventListener:(t,fn)=>documentEvents[t]=fn};
 const window={addEventListener:(t,fn)=>events[t]=fn};const fetches=[];
 const context=vm.createContext({window,document,Intl,Date,Set,performance:{now:()=>now},location:{origin:'http://local'},AbortSignal:{timeout:()=>null},Image:class{decode(){return deferred?new Promise(resolve=>deferred.resolve=resolve):this.src.includes(failImage)&&failImage?Promise.reject(Error('missing')):Promise.resolve();}},fetch:async(url)=>{fetches.push(url);return {ok:true,json:async()=>({active,style})};},setTimeout:fn=>{poll=fn;},setInterval:(fn,ms)=>{assert.equal(ms,25000);intervals.set(++intervalId,fn);return intervalId;},clearInterval:id=>intervals.delete(id)});
 vm.runInContext(fs.readFileSync(path.join(root,'guitar-photo-saver.js'),'utf8'),context);vm.runInContext(fs.readFileSync(path.join(root,'screen-wake-shield.js'),'utf8'),context);
 const settle=()=>new Promise(resolve=>setImmediate(resolve));await settle();
 const state=async()=>{await poll();await settle();};const next=async()=>{now+=25000;[...intervals.values()][0]();await settle();};
 assert.equal(shield.hidden,true);assert.equal(intervals.size,0);
 active=true;style='guitar';await state();assert.equal(shield.hidden,false);assert.match(shield.dataset.photo,/acoustic-amber/);assert.equal(intervals.size,1);assert.equal(shield.children.length,2);
 const firstTimer=[...intervals.keys()][0];for(let i=0;i<30;i++)await state();assert.equal([...intervals.keys()][0],firstTimer,'Polling must not restart the photo clock');
 for(const name of ['electric-seafoam','hollow-cherry','electric-blue','acoustic-amber']){await next();assert.ok(shield.dataset.photo.includes(name));assert.equal(shield.children.filter(l=>l.classes.has('visible')).length,1);}
 style='clock';await state();assert.equal(intervals.size,0);assert.equal(clock.hidden,false);assert.ok(clock.textContent);style='black';await state();assert.equal(intervals.size,0);assert.equal(clock.hidden,true);
 style='guitar';await state();document.hidden=true;documentEvents.visibilitychange();await state();assert.equal(intervals.size,0,'Background polling cannot restart a hidden slideshow');document.hidden=false;documentEvents.visibilitychange();await settle();assert.equal(intervals.size,1);
 deferred={};const last=shield.dataset.photo;now+=25000;[...intervals.values()][0]();await settle();style='black';await state();deferred.resolve();deferred=null;await settle();assert.equal(shield.dataset.photo,last,'A late image decode cannot change the stopped saver');
 style='guitar';await state();active=false;now+=1000;await state();assert.equal(shield.hidden,true);assert.equal(intervals.size,0);
 // The existing safe wake shield still consumes the first touch.
 let prevented=0;events.message({origin:'http://local',source:frame.contentWindow,data:{type:'preview-screen-saver',style:'guitar'}});await settle();assert.equal(shield.hidden,false);shield.events.pointerdown({pointerId:1,preventDefault:()=>prevented++,stopPropagation:()=>prevented++});shield.events.pointerup({pointerId:1,stopPropagation(){}});now+=300;await state();assert.equal(shield.hidden,true);assert.equal(intervals.size,0);assert.equal(prevented,2);assert.ok(!fetches.includes('/api/desktop/screen-wake'),'Preview wakes do not call desktop sleep APIs');
 for(const url of window.GuitarPhotoSaver.photos)assert.ok(fs.statSync(path.join(root,url)).size<350000,url);
 console.log('PASS 25-second ordered rotation, single timer across polling, fade layers, all four local assets, stop on wake/Black/Clock/hidden document, canceled late decodes and safe preview touch');
})().catch(e=>{console.error(e);process.exitCode=1;});
