const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { pathToFileURL } = require('node:url');

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glab-'));
  let browser;
  try {
    fs.cpSync(path.join(__dirname, 'App/Resources/Raw/wwwroot'), dir, {recursive:true});
    require('node:child_process').execFileSync('python3',[path.join(__dirname,'pack-practice.py'),path.join(dir,'practice-pack.js')]);
    const project = fs.readFileSync(path.join(__dirname,'App/GuitarLab.Mobile.csproj'),'utf8');
    for (const [,file] of project.matchAll(/\$\(WebRoot\)\/([\w./-]+)/g)) {
      fs.mkdirSync(path.dirname(path.join(dir,file)),{recursive:true});
      fs.copyFileSync(path.join(__dirname,'../src/GuitarPracticeLab.Web/wwwroot',file),path.join(dir,file));
    }
    browser = await chromium.launch({channel:'chrome'});
    await require("./tests/first-minute.cjs")(browser,pathToFileURL(path.join(dir,"index.html")).href);
    await require("./tests/scale-wake.cjs")(browser,pathToFileURL(path.join(dir,"index.html")).href);
    await require('./tests/song-practice.cjs')(browser,pathToFileURL(path.join(dir,'index.html')).href);
    await require("./tests/create-routine.cjs")(browser,pathToFileURL(path.join(dir,"index.html")).href);
    await require('./tests/capo-match.cjs')(browser,pathToFileURL(path.join(dir,'index.html')).href);
    await require("./tests/import-notes.cjs")(browser,pathToFileURL(path.join(dir,"index.html")).href);
    await require("./tests/blank-sheet.cjs")(browser,pathToFileURL(path.join(dir,"index.html")).href);
    await require("./tests/plans.cjs")(browser,pathToFileURL(path.join(dir,"index.html")).href);
    await require("./tests/add-song.cjs")(browser,pathToFileURL(path.join(dir,"index.html")).href);
    await require("./tests/cloud-folder.cjs")(browser,pathToFileURL(path.join(dir,"index.html")).href);
    for(const [width,height] of [[430,839],[814,410],[667,320],[814,430],[390,844],[1024,768]]){
      const page=await browser.newPage({viewport:{width,height},offline:true});
      const errors=[];
      page.on('pageerror',e=>{console.log(e.stack.slice(0,220));errors.push(e.message)});
      await page.addInitScript(()=>{window.webkit={messageHandlers:{songs:{postMessage(s){if(JSON.parse(s).action==="practice")window.command=JSON.parse(s)}},guitarMic:{postMessage(){}}}}});
      await page.addInitScript(()=>localStorage.setItem('guitar.firstMinute','done'));
      await page.goto(pathToFileURL(path.join(dir,'index.html')).href);
      page.setDefaultTimeout(4000);
      await page.click('#practiceTab');
      async function walk(title){
        for(let i=1;i<=3;i++){
          await page.waitForSelector('#featureTour[open]');
          assert.equal(await page.textContent('#tourStep'),title+'  ·  '+i+' / 3');
          assert(await page.evaluate(()=>{
            const rect=id=>document.getElementById(id).getBoundingClientRect();
            const spot=rect('tourSpot'),card=rect('tourCard');
            return spot.width>8&&spot.height>8&&spot.top>=0&&spot.bottom<=innerHeight+1&&
              card.top>=0&&card.bottom<=innerHeight&&rect('tourNext').bottom<=card.bottom+1&&
              (card.bottom<spot.top||card.top>spot.bottom);
          }),title+' step '+i+' at '+width);
          if(title==='MY ROUTINES'&&width===430&&i===2){
            const score=await page.frameLocator('#exerciseHost iframe').locator('.mr-score').boundingBox();
            const spot=await page.locator('#tourSpot').boundingBox();
            assert(Math.abs(spot.y+3-score.y)<1);
          }
          if(title==='MY ROUTINES'&&i===3){
            const frame=page.frameLocator('#exerciseHost iframe');
            assert.equal(await frame.locator('[title="Import"]').count(),0);
            assert.equal(await page.textContent('#tourTitle'),'Share a routine');
            const target=await frame.locator(width===430||width===667?'[title="Share"]':'.mr-card h2').boundingBox();
            const spot=await page.locator('#tourSpot').boundingBox();
            assert(Math.abs(spot.y+3-target.y)<1&&Math.abs(spot.x+3-target.x)<1);
          }
          await page.click('#tourNext');
        }
        assert(!await page.isVisible('#featureTour'));
      }
      await walk('PRACTICE');
      await page.click('#practiceGuide');
      await page.click('#tourSkip');
      await page.click('#menuBack');
      await page.click('#practiceTab');
      assert(!await page.isVisible('#featureTour'));
      assert.equal(await page.locator('#practiceTiles nav button[aria-selected=true]').textContent(),'Warm-up & fitness');
      for(const tab of await page.locator('#practiceTiles nav button:not(:last-child)').all()){
        await tab.click();
        assert(await page.evaluate(()=>document.body.scrollHeight<=innerHeight+1),await tab.textContent()+' overflow '+width);
      }
      assert.equal(await page.locator('#practiceTiles nav button').count(),5);
      assert.equal(await page.locator('#freeSession').count(),0);
      assert.equal(await page.locator('#practiceTiles nav button:last-child').textContent(),'Routines');
      assert.equal(await page.locator('#practiceExercises button').count(),2);
      if(width===430||width===667)await page.evaluate(()=>{
        const plan={id:'practice-test',name:'Morning',steps:[{kind:'warmup',title:'Warm up',seconds:60}]};
        if(innerWidth===667)plan.steps=Array(40).fill(plan.steps[0]);
        localStorage.setItem('guitar.saved-routines.v1',JSON.stringify([plan]));
        const key=JSON.stringify([plan.id,[['warmup',60,null,null,null]]]);
        localStorage.setItem('guitar.practice-scores.v1',JSON.stringify([{key,id:Date.now(),score:90,items:[]}]));
      });
      await page.click('#practiceCategory4');
      await walk('MY ROUTINES');
      const list=page.frameLocator('#exerciseHost iframe');
      await page.evaluate(()=>songEvent({type:'plan',data:{active:'monthly'}}));
      await page.evaluate(()=>receiveRoutine(JSON.stringify({
        format:'GuitarLabRoutine',version:1,id:'incoming',name:'Shared warm-up',steps:[{kind:'warmup',seconds:60}]
      })));
      await list.locator('.mr-preview').getByText('Shared warm-up').waitFor();
      await list.locator('.mr-preview').getByRole('button',{name:'Cancel'}).click();
      await list.locator('[title="Routines tour"]').click();
      await page.click('#tourSkip');
      await list.locator('[aria-label="Back"]').click();
      await page.click('#practiceCategory4');
      await list.locator('[title="New routine"]').waitFor();
      assert(!await page.isVisible('#featureTour'));
      await list.locator('[aria-label="Back"]').click();
      await page.getByRole('tab',{name:'Chords',exact:true}).click();
      for(const name of ['warmup-fitness?group=warmup','routines','guess-chord','scale-practice','mic-practice?mode=timing','mic-practice?mode=chord','bar-changes','changes']){
        await page.evaluate(n=>practiceGo('/'+n.replace(/^([^?]+)/,'$1.html')),name);
        await page.waitForTimeout(240);
        const f=page.frames()[1];
        assert(await f.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),name);
        assert(await f.evaluate(()=>!document.body.innerText.includes('Turn your screen')),name);
        const mobile=['changes','bar-changes','mic-practice?mode=timing'].includes(name);
        if(mobile){
          assert.equal(await page.locator('#exerciseHost iframe').evaluate(e=>e.style.transform),'scale(1)');
          assert.equal(await f.locator('.mx-choice select:visible').count(),1);
          await f.getByRole('button',{name:'Exercise guidance'}).click();
          const guidance=await f.locator('[data-page=help]').innerText();
          await f.getByRole('button',{name:'Back',exact:true}).click();
          if(name!=='mic-practice?mode=timing'){
            assert.match(guidance,/Chord dots/);
            assert.equal(await f.locator('.mx-chord .mx-diagram svg:visible').count(),2);
            await f.getByRole('button',{name:/First chord.*Change chord/}).click();
            assert.equal(await f.locator('.mx-shell select:visible').count(),2);
            assert.equal(await f.getByRole('button',{name:/Use this chord|Recent pairs/}).count(),0);
            await f.selectOption('#changesFirst','D');
            await f.getByRole('button',{name:'Back',exact:true}).click();
            assert.equal(await f.locator('.mx-chord .mx-name').first().textContent(),'D');
            assert(await f.isVisible('#changesRecent'));
            if(name==='bar-changes'){
              const pattern=f.locator('.mx-pattern-preview');
              const before=await pattern.textContent();
              await f.getByRole('button',{name:/Rhythm/}).click();
              await f.selectOption('[data-page=timing] .mx-choice select','');
              assert(await f.isVisible('.mx-strokes.editing'));
              const stroke=f.locator('.mx-strokes button').first();
              await stroke.click();
              await f.getByRole('button',{name:'Back',exact:true}).click();
              assert.notEqual(await pattern.textContent(),before);
              await f.getByRole('button',{name:/Results.*View past rounds/}).click();
              assert(await f.isVisible('#changesResults'));
              await f.click('#changesCloseResults');
            }
          }else{
            assert.doesNotMatch(guidance,/chord/i);
            assert.match(guidance,/tempo.*strumming pattern.*mute/s);
            assert(await f.locator('.mx-choice option').count()>=4);
            await f.selectOption('.mx-choice select','DUDUDUDU');
            await f.selectOption('.mx-choice select','');
            assert(await f.isVisible('.mx-strokes.editing'));
            assert.equal(await f.locator('.mx-strokes button').count(),8);
            await f.locator('.mx-strokes button').first().click();
            assert.equal(await f.evaluate(()=>window.strumSlots[0]),'U');
            assert(await f.isVisible('.mx-speed'));
          }
          assert.equal(await f.locator('[data-page="audio"]').count(),0);
        }
        if(width===814 && height===410 && process.env.TUNER_SHOTS && ['changes','bar-changes'].includes(name))
          await page.screenshot({path:path.join(process.env.TUNER_SHOTS,'landscape-'+name+'.png')});
        if(process.env.TUNER_SHOTS)await page.screenshot({path:path.join(process.env.TUNER_SHOTS,width+name+'.png')});
        if(name==='scale-practice'){
          await f.locator('[data-guitar-surface]').waitFor();
          if(await f.isVisible('#scaleToggle')){
            assert(!await f.isVisible('#scaleKey'));
            await f.click('#scaleToggle');
          }
          assert(!await f.isVisible('#scalePosition'));
          await f.selectOption('#scaleType','major');
          assert(await f.isVisible('#scaleControls #scalePosition'));
          assert.equal(await f.inputValue('#scalePosition'),'movable');
          await f.selectOption('#scalePosition','open');
          await f.selectOption('#scaleKey','7');
          assert.equal(await f.textContent('#detail'),'String 6 · fret 3');
          await f.selectOption('#scaleKey','0');
          assert.equal(await f.textContent('#detail'),'String 5 · fret 3');
          assert.equal(await f.locator('#fretboard [data-note]').count(),17);
          await f.click('#alongMode');
          assert(await f.isVisible('#scalePosition'));
          assert(await f.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
          await f.selectOption('#scalePosition','movable');
          assert.equal(await f.locator('#fretboard [aria-label*="open string"]').count(),0);
          await f.selectOption('#scaleType','minorPentatonic');
          await f.selectOption('#scaleKey','9');
          assert(!await f.isVisible('#scalePosition'));
          await f.click('#followMode');
          assert(await f.isVisible('#scaleKey'));
          assert(!await f.isVisible('#hear'));
          assert(!await f.isVisible('#next'));
          await f.click('#alongMode');
          assert(await f.isVisible('#backingMenu'));
          await f.click('#backingMenu');
          assert(await f.isVisible('#audioFile'));
          await f.click('#backingMenu');
          assert(!await f.isVisible('#backingChoices'));
          assert.equal(await f.inputValue('#backing'),'band');
          assert.equal(await f.inputValue('#bpm'),'96');
          assert(!await f.isVisible('#bpm'));
          await f.click('#editScale');
          await f.click('#slower');
          await f.click('.scale-panel-head button');
          await f.click('#followMode');
          assert(!await f.isVisible('#scaleMic'));
          await f.click('#editScale');
          assert(await f.isVisible('#scaleMic'));
          assert(await f.isVisible('#followLoop'));
          assert(!await f.isChecked('#followLoop'));
          if(width===814&&height===410){
            await f.evaluate(()=>{
              const get=id=>document.getElementById(id);
              const original=GuitarScales.sequence;
              GuitarScales.sequence=(...a)=>window.testNotes=original(...a).slice(0,3);
              get('direction').dispatchEvent(new Event('change'));
              PiMicrophone.listen=async (device,signal,receive)=>{window.feedScale=()=>{
                for(const {midi} of testNotes){
                  const hz=440*2**((midi-69)/12);
                  receive(hz);receive(hz);receive(null);
                }
              }};
              get('bpm').max=600;get('bpm').value=600;
            });
            await f.click('.scale-panel-head button');
            for(const mic of [false,true]){
              for(const loop of [false,true]){
                await f.evaluate(([mic,loop])=>{
                  document.querySelector('#scaleMic').checked=mic;
                  document.querySelector('#followLoop').checked=loop;
                  document.querySelector('#play').click();
                },[mic,loop]);
                await f.waitForFunction(()=>document.getElementById('play').textContent==='Pause');
                if(mic)await f.evaluate(()=>feedScale());else await page.waitForTimeout(1100);
                if(loop){
                  assert.equal(await f.locator('#play').textContent(),'Pause');
                  if(mic)await f.evaluate(()=>{document.getElementById('followLoop').checked=false;feedScale()});
                  else await f.evaluate(()=>document.getElementById('followLoop').checked=false);
                }
                await f.waitForFunction(()=>document.getElementById('play').textContent==='Start');
                assert.match(await f.locator('#progress').textContent(),/^1 \/ 3/);
              }
            }
            await f.click('#editScale');
            await f.uncheck('#scaleMic');
            await f.evaluate(()=>document.getElementById('bpm').value=60);
          }
          await f.click('.scale-panel-head button');
          assert.equal(await f.inputValue('#bpm'),'60');
          await f.click('#alongMode');
          assert.equal(await f.inputValue('#bpm'),'91');
          await f.click('#followMode');
        }
        if(name.startsWith('warmup-fitness')){
          assert.equal(await f.locator('.list-arrow').count(),0);
          const rows=f.locator('#exerciseList button');
          assert.equal(await rows.count(),16);
          if(width===814){
            const box=await f.locator('#exerciseList').boundingBox();
            const cdp=await page.context().newCDPSession(page);
            const swipe=(type,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:y?[{x:box.x+40,y:box.y+y}]:[]});
            await swipe('touchStart',box.height-15);
            for(let y=box.height-25;y>15;y-=12)await swipe('touchMove',y);
            await swipe('touchEnd');
            await f.waitForFunction(()=>document.getElementById('exerciseList').scrollTop>0);
          }
          await rows.last().click();
          assert.equal(await rows.last().getAttribute('aria-current'),'true');
        }
        if(name==='routines'){
          await f.click('#openExercise');
          await page.frameLocator('iframe').locator('#exerciseImage').waitFor();
          assert(await page.frames()[1].evaluate(()=>practiceSearch.includes('from=routine')));
        }
        if(width===814&&(name==='changes'||name==='bar-changes'||name.includes('timing'))){
          if(name==='bar-changes'||name.includes('timing'))await f.evaluate(()=>{
            AudioContext.prototype.resume=()=>new Promise(()=>{});
            Object.defineProperty(AudioContext.prototype,'currentTime',{get:()=>0});
          });
          await page.evaluate(()=>window.command=null);
          await f.getByRole('button',{name:'Start practice',exact:true}).click();
          await page.waitForFunction(()=>window.command?.action==='practice'&&window.command.value);
          await page.evaluate(()=>{
            const {names,id}=command.value;
            for(const sample of ['ready','pcm:'+btoa('\0'.repeat(2048)),...names.flatMap(x=>[x,x])])
              songEvent({type:'practice',data:{id,sample}});
          });
          if(name.includes('timing')){
            await f.waitForFunction(()=>document.querySelector('.mx-live-meta strong').textContent==='Count-in');
            await f.getByRole('button',{name:'Pause',exact:true}).click();
            const beat=await f.locator('#strumBeatNumber').textContent();
            await page.waitForTimeout(1100);
            assert.equal(await f.locator('#strumBeatNumber').textContent(),beat);
            await f.getByRole('button',{name:'Resume',exact:true}).click();
            await f.waitForFunction(()=>document.querySelector('.mx-live-meta strong').textContent==='Bar 1 of 8',null,{timeout:6000});
            await f.getByRole('button',{name:'Stop',exact:true}).click();
          }
          if(name==='bar-changes'){
            await page.evaluate(()=>{
              const id=command.value.id,sample='pcm:'+btoa('\0'.repeat(2048));
              window.pump=setInterval(()=>songEvent({type:'practice',data:{id,sample}}),64);
            });
            for(const n of [4,3,2,1])await f.waitForFunction(n=>document.querySelector('#changesCountIn').open&&Number(document.querySelector('#changesCountInNumber').textContent)===n,n);
            await f.waitForFunction(()=>!document.querySelector('#changesCountIn').open&&document.querySelector('#changesTime').textContent==='Starting bar');
            assert.deepEqual(await f.locator('.mx-transport button').allTextContents(),['Stop']);
            await f.waitForFunction(()=>document.querySelector('#changesTime').textContent.startsWith('Change 1 /'),null,{timeout:5500});
            await page.evaluate(()=>clearInterval(window.pump));
            await f.getByRole('button',{name:'Stop',exact:true}).click();
            await f.getByRole('button',{name:'Start practice',exact:true}).waitFor();

          }
          if(name==='changes'){
            await f.waitForFunction(()=>document.querySelector('#changesCount').textContent==='1 change');
            await f.getByRole('button',{name:'Pause',exact:true}).click();
            const remaining=await f.evaluate(async()=>(await (await fetch('/api/chord-practice/active')).json()).remaining);
            await page.waitForTimeout(1200);
            assert.equal(await f.evaluate(async()=>(await (await fetch('/api/chord-practice/active')).json()).remaining),remaining);
            await f.getByRole('button',{name:'Resume',exact:true}).click();
          }
        }
        await page.evaluate(()=>practiceGo('/practice.html'));
        if(name==='routines')await page.evaluate(()=>practiceGo('/practice.html'));
        if(width===814&&name==='changes')assert.equal(await page.evaluate(()=>command.value),null);
        console.log('OK',width,name);
      }
      await page.close();
      assert.deepEqual(errors,[]);
    }
  }finally{await browser?.close();fs.rmSync(dir,{recursive:true,force:true});}
})();
