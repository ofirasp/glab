const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../src/GuitarPracticeLab.Web/wwwroot');
const base={pages:1,hasAudio:false,hasBacking:false,duration:0,cues:[],notes:'',images:[],riffs:[],updated:'v1',pdfVersion:'v1'};
let songs=[{...base,id:'11111111-1111-1111-1111-111111111111',title:'First song',pdfStem:'First song'},{...base,id:'22222222-2222-2222-2222-222222222222',title:'Second song'}];
const auto={...base,id:'33333333-3333-3333-3333-333333333333',title:'First song',pdfStem:'First song-auto',pdfKind:'auto'};songs.push(auto);
let simpleDelay=0;
const sheet='<svg xmlns="http://www.w3.org/2000/svg" width="800" height="900"><rect width="800" height="900" fill="white"/></svg>';
const server=http.createServer((req,res)=>{
 const p=new URL(req.url,'http://local').pathname,json=x=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify(x));};
 if(p==='/api/song-library')return json(songs);
 if(p.endsWith('/simple'))return setTimeout(()=>json({pages:1,pdfVersion:'simple-v1'}),simpleDelay);
 if(p.includes('/page/')){res.setHeader('Content-Type','image/svg+xml');return res.end(sheet);}
 if(p.endsWith('/chords')||p.endsWith('/focus-lyrics')||p.endsWith('/pdf-lyrics'))return json([]);
 if(p.endsWith('/pdf-sync'))return json(null);
 if(p.startsWith('/api/'))return json({});
 const file=path.resolve(root,'.'+p);if(!file.startsWith(root+path.sep)||!fs.existsSync(file)){res.statusCode=404;return res.end();}
 res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html');fs.createReadStream(file).pipe(res);
});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch({headless:true,executablePath:process.env.GPL_TEST_CHROME});
 try{
  const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));const url=`http://127.0.0.1:${server.address().port}/song-library.html`;
  await page.goto(url);await page.waitForFunction(()=>typeof selectSong==='function'&&songs.length);
  async function open(index){await page.evaluate(i=>selectSong(songs[i]),index);await page.waitForFunction(()=>pageReady);}
  async function choose(label){if(!await page.locator('#readerTopBar').isVisible())await page.locator('#readerControlsToggle').click();await page.waitForFunction(label=>[...$('simpleVersion').options].some(o=>o.textContent===label),label);await page.locator('#simpleVersion').selectOption({label});await page.waitForFunction(()=>pageReady);}
  async function selected(label){await page.waitForFunction(label=>$('simpleVersion').selectedOptions[0]?.textContent===label&&pageReady,label);}
  await open(0);await selected('Main');await choose('Auto PDF');
  await open(1);await selected('Main');await choose('Simple');
  await open(0);await selected('Auto PDF');await open(1);await selected('Simple');
  simpleDelay=300;await page.reload();await selected('Simple');
  await open(0);await selected('Auto PDF');await choose('Main');await open(1);await selected('Simple');await open(0);await selected('Main');
  await page.reload();await selected('Main');
  // A late Simple response must respect a more recent explicit Main choice.
  await choose('Simple');await open(1);await selected('Simple');await open(0);await choose('Main');await page.waitForTimeout(400);await selected('Main');
  // Grouped versions share the main song's preference, even if opened directly.
  await page.evaluate(()=>selectSong(songs[2]));await selected('Main');await choose('Auto PDF');await open(0);await selected('Auto PDF');
  // Renaming the song preserves its identity and preference.
  songs[0].title='Renamed song';await page.reload();await selected('Auto PDF');
  // Removed versions fall back to an available sheet without breaking the reader.
  songs=songs.filter(item=>item.id!==auto.id);await page.reload();await selected('Main');
  assert.deepEqual(errors,[]);
  const restricted=await browser.newPage();await restricted.addInitScript(()=>Object.defineProperty(window,'localStorage',{get(){throw new Error('Storage unavailable');}}));await restricted.goto(url);await restricted.waitForFunction(()=>typeof selectSong==='function'&&songs.length);await restricted.evaluate(()=>selectSong(songs[0]));await restricted.waitForFunction(()=>pageReady);await restricted.waitForFunction(()=>$('simpleVersion').options.length===2);await restricted.locator('#readerControlsToggle').click();await restricted.locator('#simpleVersion').selectOption({label:'Simple'});await restricted.waitForFunction(()=>pageReady&&alternatePdf?.variant==='simple');await restricted.close();
  console.log('PASS independent Main/Simple/Auto choices, reload persistence, delayed Simple restoration, late-response manual-choice protection, grouped identity, rename retention, removed-version fallback and unavailable storage');
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
