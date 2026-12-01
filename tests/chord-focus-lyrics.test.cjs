const vm=require('vm'),fs=require('fs'),assert=require('assert/strict');
const elements=Object.fromEntries(['stageFocusLyrics','stageNextLyrics'].map(id=>[id,{textContent:'',title:'',dataset:{}}]));
const pending=[];const context={window:{},document:{getElementById:id=>elements[id]},request:url=>new Promise(resolve=>pending.push({url,resolve}))};vm.runInNewContext(fs.readFileSync(require('path').join(__dirname,'../src/GuitarPracticeLab.Web/wwwroot/chord-focus-lyrics.js'),'utf8'),context);
const song={id:'one',chordAnalysis:{changes:[]}},show=(t,options)=>context.window.ChordFocusLyrics.show(t,song,options),read=()=>Object.values(elements).map(e=>e.textContent);
const resolve=(suffix,value)=>{const i=pending.findIndex(p=>p.url.endsWith(suffix));assert.ok(i>=0,suffix);pending.splice(i,1)[0].resolve(value);};
(async()=>{
 show(0);resolve('/focus-lyrics',[
 {start:3,end:5,text:'Next line'},
 {start:1,end:3,text:'Current line',wordAligned:true},
 {start:1.2,end:3.2,text:'Current line'},
 {start:8,end:10,text:'Current line'},
 ]);resolve('/pdf-lyrics',[]);await Promise.resolve();assert.deepEqual(read(),['','Current line']);show(1.5);assert.deepEqual(read(),['Current line','Next line']);show(3.5);assert.deepEqual(read(),['Next line','Current line']);show(6);assert.deepEqual(read(),['','Current line']);show(8.5);assert.deepEqual(read(),['Current line','']);show(1.5);assert.deepEqual(read(),['Current line','Next line']);
 const two={id:'two',chordAnalysis:{changes:[]}};context.window.ChordFocusLyrics.show(0,two);assert.deepEqual(read(),['','']);resolve('/focus-lyrics',[{start:0,end:3,text:'שלום עולם',wordAligned:true},{start:4,end:6,text:'עוד מילים'}]);resolve('/pdf-lyrics',[]);await Promise.resolve();assert.deepEqual(read(),['שלום עולם','עוד מילים']);assert.equal(elements.stageFocusLyrics.dir,'rtl');
 // A song with no timing hints follows actual reader positions, including a later manual anchor.
 const noHints={id:'no-hints',chordAnalysis:{changes:[]}},pdf=key=>({autoActive:true,position:{key}});
 context.window.ChordFocusLyrics.show(0,noHints,pdf('1:0'));resolve('/focus-lyrics',[]);resolve('/pdf-lyrics',[
 {key:'1:0',page:1,x:.1,y:.1,text:null,nextText:'First verse'},
 {key:'1:1',page:1,x:.1,y:.3,text:'First verse',nextText:'Next printed line'},
 {key:'1:2',page:1,x:.1,y:.4,text:'Next printed line',nextText:'Later verse'},
 {key:'2:0',page:2,x:.8,y:.2,text:'שלום עולם',nextText:'עוד מילים'},
 ]);await Promise.resolve();assert.deepEqual(read(),['','First verse']);
 context.window.ChordFocusLyrics.show(1,noHints,pdf('1:1'));assert.deepEqual(read(),['First verse','Next printed line']);assert.equal(elements.stageFocusLyrics.dataset.lyricSource,'pdf-position');
 context.window.ChordFocusLyrics.show(1,noHints,pdf('2:0'));assert.deepEqual(read(),['שלום עולם','עוד מילים']);assert.equal(elements.stageNextLyrics.dir,'rtl');
 context.window.ChordFocusLyrics.show(2,noHints,pdf('missing'));assert.deepEqual(read(),['','']);
 context.window.ChordFocusLyrics.show(0,noHints,pdf('1:0'));assert.deepEqual(read(),['','First verse']);
 context.window.ChordFocusLyrics.show(4,noHints,{point:{page:1,y:.29}});assert.deepEqual(read(),['First verse','Next printed line']);
 const preferred={id:'supplied',chordAnalysis:{changes:[]}};context.window.ChordFocusLyrics.show(1,preferred,pdf('1:0'));resolve('/focus-lyrics',[{start:0,end:3,text:'Recognized spelling',wordAligned:true}]);resolve('/pdf-lyrics',[{key:'1:0',page:1,x:.1,y:.1,text:'Exact supplied wording!',nextText:'Supplied next line',source:'supplied'}]);await Promise.resolve();assert.deepEqual(read(),['Exact supplied wording!','Supplied next line']);
 // Pending requests for an old PDF must not fill a different song's view.
 context.window.ChordFocusLyrics.show(0,{id:'old',chordAnalysis:{changes:[]}});const old=pending.splice(0);
 context.window.ChordFocusLyrics.show(0,{id:'new',chordAnalysis:{changes:[]}});old.forEach(p=>p.resolve([{start:0,end:99,text:'Stale line',key:'1:0',page:1,y:.1}]));await Promise.resolve();assert.deepEqual(read(),['','']);
 console.log('PASS timed lyrics, PDF-position fallback with no hints, current/next lines, manual corrections, Hebrew, instrumental gaps, seek, variant/song changes and stale request exclusion');
})().catch(e=>{console.error(e);process.exitCode=1;});
