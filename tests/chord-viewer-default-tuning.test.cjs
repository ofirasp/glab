const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../src/GuitarPracticeLab.Web/wwwroot');
const html=fs.readFileSync(path.join(root,'song-library.html'),'utf8').replace(/<script\b[\s\S]*?<\/script>/gi,'').replace(/<link\b[^>]*>/gi,'');
const server=http.createServer((req,res)=>{res.setHeader('Content-Type','text/html');res.end(html);});
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const browser=await chromium.launch({headless:true,executablePath:process.env.GPL_TEST_CHROME||undefined});
 try{
  const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  for(const name of ['chord-shapes.js','chord-viewer.js'])await page.addScriptTag({path:path.join(root,name)});
  async function show(id,saved){
   await page.evaluate(({id,saved})=>{document.getElementById('chordDialog').close();if(saved!==undefined)localStorage.setItem('guitar-chords-'+id,saved);GuitarChordViewer.reset(id);document.getElementById('chordLookup').value='Fmaj7';document.getElementById('chordLookupForm').requestSubmit();},{id,saved});
  }
  await show('fresh');
  assert.equal(await page.locator('#chordTuning').inputValue(),'standard');
  assert.equal(await page.locator('#chordDiagram svg').count(),1);
  assert.match(await page.locator('#chordDiagram svg').getAttribute('aria-label'),/muted, muted, fret 3, fret 2, fret 1, open/);
  await page.evaluate(()=>{document.getElementById('chordDialog').close();document.getElementById('chordLookup').value='G#';document.getElementById('chordLookupForm').requestSubmit();});
  assert.match(await page.locator('#chordDiagram svg').getAttribute('aria-label'),/fret 4, fret 6, fret 6, fret 5, fret 4, fret 4/);
  await page.screenshot({path:'/tmp/glab-g-sharp-major-shape.png'});
  await page.evaluate(()=>{document.getElementById('chordDialog').close();document.getElementById('chordLookup').value='A';document.getElementById('chordLookupForm').requestSubmit();});
  assert.match(await page.locator('#chordDiagram svg').getAttribute('aria-label'),/muted, open, fret 2, fret 2, fret 2, open/);
  await page.locator('#nextChordShape').click();
  assert.match(await page.locator('#chordDiagram svg').getAttribute('aria-label'),/fret 5, fret 7, fret 7, fret 6, fret 5, fret 5/);
  await page.evaluate(()=>{document.getElementById('chordDialog').close();document.getElementById('chordLookupForm').requestSubmit();});
  assert.match(await page.locator('#chordDiagram svg').getAttribute('aria-label'),/fret 5, fret 7, fret 7, fret 6, fret 5, fret 5/,'Chosen barre shape is retained');
  await show('legacy',JSON.stringify({tuning:'unknown',capo:3}));
  assert.equal(await page.locator('#chordTuning').inputValue(),'standard');assert.equal(await page.locator('#chordCapo').inputValue(),'3');
  assert.equal(await page.locator('#chordDiagram svg').count(),1);
  await show('broken','{bad JSON');assert.equal(await page.locator('#chordTuning').inputValue(),'standard');
  await page.locator('#chordTuning').selectOption('other');
  assert.equal(await page.locator('#chordDiagram svg').count(),0);
  await show('broken');assert.equal(await page.locator('#chordTuning').inputValue(),'other');
  assert.deepEqual(errors,[]);
  console.log('PASS immediate Standard default and Fmaj7 xx3210 diagram, G-sharp barre and saved A-major fifth-fret barre selection, legacy/malformed settings, preserved capo and explicit alternate tuning choice');
 }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);server.close();process.exitCode=1;});
