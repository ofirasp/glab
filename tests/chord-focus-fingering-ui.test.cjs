const {chromium}=require('playwright'),path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../src/GuitarPracticeLab.Web/wwwroot');
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.GPL_TEST_CHROME});
 try{
  const page=await browser.newPage({viewport:{width:800,height:480}});
  await page.route('http://fingering.test/',route=>route.fulfill({contentType:'text/html',body:'<body style="margin:8px;background:#17283b"><div id="neck" style="width:760px;height:240px"></div><div id="diagram" style="width:220px;height:220px"></div></body>'}));
  await page.route('http://fingering.test/guitar-art/**',route=>route.fulfill({contentType:'image/webp',body:fs.readFileSync(path.join(root,new URL(route.request().url()).pathname))}));
  await page.goto('http://fingering.test/');
  for(const name of ['chord-shapes.js','chord-diagram.js','guitar-neck-surface.js','chord-focus-neck.js'])await page.addScriptTag({path:path.join(root,name)});
  const checks=await page.evaluate(()=>{
   const target=document.getElementById('neck'),diagram=document.getElementById('diagram');let count=0;
   function draw(name,shape,capo=0){
    localStorage.setItem('guitar-chords-fingers',JSON.stringify({preferred:{[name]:shape.frets.join(',')},capo}));
    ChordFocusNeck.render(target,{current:name,songId:'fingers',time:0});
    diagram.replaceChildren(GuitarChordDiagram(shape,name));
    const actual=[...target.querySelectorAll('[data-focus-label]')].filter(e=>+e.dataset.fret>0).sort((a,b)=>+b.dataset.string-+a.dataset.string).map(e=>e.textContent);
    const expected=[...diagram.querySelectorAll('text[fill="white"]')].map(e=>e.textContent);
    if(JSON.stringify(actual)!==JSON.stringify(expected))throw new Error(name+' fingering differs: '+actual+' versus '+expected);
    const positions=[...target.querySelectorAll('circle[data-fret]')].filter(e=>+e.dataset.fret>0).sort((a,b)=>+b.dataset.string-+a.dataset.string).map(e=>+e.dataset.fret);
    if(JSON.stringify(positions)!==JSON.stringify(shape.frets.filter(f=>f>0)))throw new Error(name+' fret positions changed');
    if([...target.querySelectorAll('[data-focus-label]')].filter(e=>+e.dataset.fret<0).some(e=>e.textContent!=='×'))throw new Error('Muted string label changed');
    if(target.querySelector('circle[data-fret="0"]'))throw new Error('Open string marker unexpectedly added');
    count++;
    return actual;
   }
   const first=draw('F',GuitarChords.shapes('F')[0]);
   if(first.join(',')!=='1,3,4,2,1,1')throw new Error('F must show fingers 1,3,4,2,1,1: '+first);
   for(const name of ['F','C','G','D','A','E','Am','Bm','B7','Esus4','G/D','A/D','Emadd11/A'])for(const shape of GuitarChords.shapes(name))draw(name,shape);
   const high=GuitarChords.shapes('B7').find(s=>Math.max(...s.frets)>5);if(!high)throw new Error('Missing high-fret fixture');draw('B7',high,2);
   // Changing finger assignments on identical frets must invalidate the cached drawing.
   const shapes=GuitarChords.shapes,original=shapes('F')[0],relabelled={...original,labels:[1,4,3,2,1,1]};
   GuitarChords.shapes=name=>name==='F'?[original]:shapes(name);draw('F',original);
   GuitarChords.shapes=name=>name==='F'?[relabelled]:shapes(name);draw('F',relabelled);
   GuitarChords.shapes=shapes;draw('F',original);
   return count;
  });
  await page.evaluate(async()=>{for(const name of ['rosewood','maple','tuner']){const image=new Image();image.src='/guitar-art/'+name+'.webp';await image.decode();}});
  await page.waitForFunction(()=>document.querySelector('#neck svg').dataset.neckPanning==='false');
  await page.screenshot({path:'/tmp/glab-chord-fingers-fixed.png'});
  console.log(`PASS ${checks} chord shapes match diagram finger numbers, including F ring/pinky, preferred/high-fret/capo shapes, muted/open strings, preserved fret positions and cached fingering refresh`);
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
