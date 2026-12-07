const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../src/GuitarPracticeLab.Web/wwwroot');
const main={id:'11111111-1111-1111-1111-111111111111',title:'Shape and scroll practice',pdfStem:'Shape and scroll practice',pages:1,hasAudio:true,hasBacking:false,audioVersion:'audio',duration:20,cues:[],notes:'',images:[],riffs:[],updated:'v1',pdfVersion:'v1',chordAnalysis:{changes:[{time:0,name:'B'},{time:8,name:'Em'},{time:12,name:'G'}]},rhythm:{bpm:120,meter:'4/4',firstDownbeat:0}};
const auto={...main,id:'22222222-2222-2222-2222-222222222222',pdfStem:main.pdfStem+'-auto',pdfKind:'auto'},songs=[main,auto];
const sheet='<svg xmlns="http://www.w3.org/2000/svg" width="800" height="3200"><rect width="800" height="3200" fill="white"/><g font-family="sans-serif" fill="#123" font-size="24"><text x="160" y="340">B</text><text x="400" y="1300">Em</text><text x="160" y="2580">G</text></g></svg>';
const wav=Buffer.alloc(44+16000*20*2);wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(16000,24);wav.writeUInt32LE(32000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(wav.length-44,40);
const states=new Map();
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://local'),p=url.pathname,json=x=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify(x));};
 if(p==='/api/song-library')return json(songs);
 if(p.endsWith('/simple')){res.statusCode=404;return json({});}
 if(p.endsWith('/pdf-sync')){const key=p+url.search;if(req.method==='PUT'){let body='';req.on('data',c=>body+=c);req.on('end',()=>{states.set(key,JSON.parse(body).state);json({saved:true});});return;}return json(states.get(key)||null);}
 if(p.endsWith('/chords'))return json([{number:1,chords:[{name:'B',x:.2,y:.1,width:.05,height:.015},{name:'Em',x:.5,y:.4,width:.06,height:.015},{name:'G',x:.2,y:.8,width:.05,height:.015}]}]);
 if(p.endsWith('/focus-lyrics')||p.endsWith('/pdf-lyrics'))return json([]);
 if(p.includes('/page/')){res.setHeader('Content-Type','image/svg+xml');return res.end(sheet);}
 if(p.endsWith('/audio')){res.setHeader('Content-Type','audio/wav');return res.end(wav);}
 if(p.startsWith('/api/'))return json({});
 const file=path.resolve(root,'.'+p);if(!file.startsWith(root+path.sep)||!fs.existsSync(file)){res.statusCode=404;return res.end();}
 res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':file.endsWith('.webp')?'image/webp':'text/html');fs.createReadStream(file).pipe(res);
});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch({headless:true,ignoreDefaultArgs:['--hide-scrollbars'],executablePath:process.env.GPL_TEST_CHROME});
 try{
  const page=await browser.newPage({viewport:{width:800,height:480},hasTouch:true}),errors=[];page.on('pageerror',e=>errors.push(e.message));const url=`http://127.0.0.1:${server.address().port}/song-library.html`;
  await page.goto(url);await page.waitForFunction(()=>typeof selectSong==='function'&&songs.length);
  await page.evaluate(()=>{
   localStorage.setItem('guitar-chords-'+songs[0].id,JSON.stringify({tuning:'standard',preferred:{B7:'-1,2,4,2,4,2'}}));
   localStorage.setItem('guitar-chords-'+songs[1].id,JSON.stringify({tuning:'standard',alternates:{B:'B7'},preferred:{B7:'-1,2,1,2,0,2'}}));
   selectSong(songs[0]);
  });
  await page.waitForFunction(()=>pageReady);await page.locator('#readerControlsToggle').tap();await page.locator('#simpleVersion').selectOption({label:'Auto PDF'});await page.waitForFunction(()=>pageReady&&document.querySelector('#stageCurrent').textContent==='B7');
  await page.locator('#chordFocusToggle').tap();
  async function neckFrets(){return page.locator('#stageDiagram [data-focus-role=current] circle').evaluateAll(es=>es.map(e=>[+e.dataset.string,+e.dataset.fret]).sort((a,b)=>b[0]-a[0]));}
  const openB7=[[6,-1],[5,2],[4,1],[3,2],[1,2]];
  assert.deepEqual(await neckFrets(),openB7,'Auto PDF must use its chosen open B7, not the Main PDF barre preference');
  async function lookup(){await page.locator('#chordListButton').tap();await page.locator('#songChordList button').filter({hasText:/^B$/}).tap();}
  await lookup();assert.match(await page.locator('#chordDiagram svg').getAttribute('aria-label'),/muted, fret 2, fret 1, fret 2, open, fret 2/);
  await page.locator('#chooseAlternateChord').tap();const savedPreview=await page.locator('#alternatePreview svg').getAttribute('aria-label');assert.match(savedPreview,/muted, fret 2, fret 1, fret 2, open, fret 2/);
  assert.equal(await page.locator('#previousAlternateShape').isEnabled(),true);assert.match(await page.locator('#alternateShapeCount').textContent(),/^3 \/ 12$/);
  await page.locator('#nextAlternateShape').tap();assert.notEqual(await page.locator('#alternatePreview svg').getAttribute('aria-label'),savedPreview);
  await page.locator('#alternateChordDialog [data-close]').tap();await page.locator('#chooseAlternateChord').tap();assert.equal(await page.locator('#alternatePreview svg').getAttribute('aria-label'),savedPreview,'Cancel must not save a browsed shape');
  await page.locator('#previousAlternateShape').tap();const appliedLabel=await page.locator('#alternatePreview svg').getAttribute('aria-label');await page.locator('#applyAlternateChord').tap();assert.equal(await page.locator('#chordDiagram svg').getAttribute('aria-label'),appliedLabel,'Applied diagram must be exactly the previewed shape');
  const savedFrets=await page.evaluate(()=>JSON.parse(localStorage.getItem('guitar-chords-'+songs[1].id)).preferred.B7.split(',').map(Number));
  const expectedFrets=savedFrets.map((f,i)=>[6-i,f]).filter(([,f])=>f!==0);
  assert.deepEqual(await neckFrets(),expectedFrets,'Paused Chord Focus must update immediately to the selected alternate voicing');
  // Main popup's Previous/Next uses the same persisted preference.
  await page.locator('#nextChordShape').tap();assert.deepEqual(await neckFrets(),openB7);await page.locator('#chooseAlternateChord').tap();assert.equal(await page.locator('#alternatePreview svg').getAttribute('aria-label'),savedPreview);
  for(const viewport of [{width:1280,height:720},{width:800,height:480}]){await page.setViewportSize(viewport);assert.equal(await page.locator('#alternateChordDialog').evaluate(e=>e.scrollHeight<=e.clientHeight),true);assert.equal(await page.locator('#alternateChordDialog .dialogbody').evaluate(e=>e.scrollHeight<=e.clientHeight),true,'Entire preview and chord settings should fit');for(const id of ['previousAlternateShape','nextAlternateShape','applyAlternateChord'])assert.equal(await page.locator('#'+id).isVisible(),true);}
  await page.screenshot({path:'/tmp/glab-alternate-shape-selector.png'});
  await page.locator('#alternateChordDialog [data-close]').tap();await page.locator('#chordDialog [data-close]').tap();await page.locator('#chordsDialog [data-close]').tap();await page.locator('#chordFocusToggle').tap();
  if(await page.locator('#toolsButton').isHidden())await page.locator('#readerControlsToggle').tap();await page.locator('#toolsButton').tap();await page.locator('#toolsTabAnalyze').tap();await page.locator('#syncPdfButton').tap();await page.waitForSelector('#pdfSyncTargets .pdf-sync-hit');
  const view=page.locator('#pdfSyncViewport');
  const bars=await view.evaluate(e=>({bar:getComputedStyle(e,'::-webkit-scrollbar').display,vertical:e.offsetWidth-e.clientWidth,horizontal:e.offsetHeight-e.clientHeight,touch:getComputedStyle(e).touchAction}));assert.equal(bars.bar,'block');assert.equal(bars.touch,'none');assert.ok(bars.vertical>=12&&bars.horizontal>=12,'Both visible scrollbar tracks need usable width');
  async function drag(x,y,dx,dy){await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+dx,y+dy,{steps:8});await page.mouse.up();}
  const hit=page.locator('#pdfSyncTargets [data-key="1:0"]'),before=await view.evaluate(e=>e.scrollTop),box=await hit.boundingBox(),savedCount=await page.locator('#pdfSyncTargets .saved').count();
  await drag(box.x+box.width/2,box.y+box.height/2,0,-85);assert.ok(await view.evaluate(e=>e.scrollTop)>before+70,'Mouse-style touchscreen must drag-scroll starting on a printed chord');assert.equal(await page.locator('#pdfSyncTargets .saved').count(),savedCount,'Panning across a chord must not save a correction');
  await page.locator('#pdfSyncCorrect').tap();await page.waitForSelector('#pdfSyncTargets [data-key="1:0"]');await hit.tap();assert.equal(await page.locator('#pdfSyncTargets .saved').count(),1,'A deliberate tap after dragging still saves');
  const rect=await view.boundingBox(),cdp=await page.context().newCDPSession(page);let top=await view.evaluate(e=>e.scrollTop);
  for(const [type,y] of [['touchStart',rect.y+rect.height*.7],['touchMove',rect.y+rect.height*.4],['touchEnd',0]])await cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x:rect.x+rect.width*.8,y}]});
  assert.ok(await view.evaluate(e=>e.scrollTop)>top+30,'Native touch must pan too');
  top=await view.evaluate(e=>e.scrollTop);await page.mouse.click(rect.x+rect.width-7,rect.y+rect.height-28);assert.ok(await view.evaluate(e=>e.scrollTop)>top,'Native vertical scrollbar must still work');
  await page.locator('#pdfSyncZoomIn').tap();await page.waitForFunction(()=>$('pdfSyncPaper').style.width==='125%'&&$('pdfSyncImage').complete);const wide=await view.boundingBox();await drag(wide.x+wide.width*.75,wide.y+wide.height*.7,-70,0);assert.ok(await view.evaluate(e=>e.scrollLeft)>50,'Zoomed PDF must pan horizontally');
  top=await view.evaluate(e=>e.scrollTop);await view.hover();await page.mouse.wheel(0,200);await page.waitForTimeout(150);assert.ok(await view.evaluate(e=>e.scrollTop)>top,'Wheel scrolling must still work');
  await page.screenshot({path:'/tmp/glab-sync-pdf-scrollbars.png'});
  await page.locator('#pdfSyncClose').tap();await page.locator('#toolsDialog [data-close]').tap();await page.reload();await page.waitForFunction(()=>pageReady&&alternatePdf?.id===songs[1].id);await page.locator('#chordFocusToggle').tap();assert.deepEqual(await neckFrets(),openB7,'Chosen Auto PDF shape survives reload');
  assert.deepEqual(errors,[]);console.log('PASS Sync PDF visible scrollbars, native scrollbar/wheel scrolling, mouse/touch panning, pan versus chord-tap distinction, horizontal zoom pan, alternate Previous/count/Next, cancel, exact preview/apply, live paused focus, Main/Auto preference identity and reload persistence at landscape sizes');
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
