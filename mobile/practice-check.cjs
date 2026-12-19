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
    for(const [width,height] of [[430,839],[814,410],[667,320],[814,430],[390,844],[1024,768]]){
      const page=await browser.newPage({viewport:{width,height},offline:true});
      const errors=[];
      page.on('pageerror',e=>{console.log(e.stack.slice(0,220));errors.push(e.message)});
      await page.addInitScript(()=>{window.webkit={messageHandlers:{songs:{postMessage(s){if(JSON.parse(s).action==="practice")window.command=JSON.parse(s)}},guitarMic:{postMessage(){}}}}});
      await page.goto(pathToFileURL(path.join(dir,'index.html')).href);
      page.setDefaultTimeout(4000);
      await page.click('#practiceTab');
      for(const tab of await page.locator('#practiceTiles nav button').all()){
        await tab.click();
        assert(await page.evaluate(()=>document.body.scrollHeight<=innerHeight+1),await tab.textContent()+' overflow '+width);
      }
      await page.click('#startFree');
      await page.click('#finishFree');
      await page.click('#practiceTiles nav button:nth-child(3)');
      for(const name of ['warmup-fitness?group=warmup','routines','guess-chord','scale-practice','mic-practice?mode=timing','mic-practice?mode=chord','bar-changes','changes']){
        await page.evaluate(n=>practiceGo('/'+n.replace(/^([^?]+)/,'$1.html')),name);
        await page.waitForTimeout(240);
        const f=page.frames()[1];
        assert(await f.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),name);
        assert(await f.evaluate(()=>!document.body.innerText.includes('Turn your screen')),name);
        const mobile=['changes','bar-changes','mic-practice?mode=timing'].includes(name);
        if(mobile){
          assert.equal(await page.locator('#exerciseHost iframe').evaluate(e=>e.style.transform),'scale(1)');
          assert.equal(await f.locator('.mx-shell select:visible').count(),0);
          if(name!=='mic-practice?mode=timing'){
            assert.equal(await f.locator('.mx-chord .mx-diagram svg:visible').count(),2);
            await f.getByRole('button',{name:/First chord.*Change chord/}).click();
            assert.equal(await f.locator('.mx-shell select:visible').count(),2);
            assert.equal(await f.getByRole('button',{name:/Use this chord|Recent pairs/}).count(),0);
            await f.selectOption('#changesFirst','D');
            await f.getByRole('button',{name:'Back',exact:true}).click();
            assert.equal(await f.locator('.mx-chord .mx-name').first().textContent(),'D');
            await f.getByRole('button',{name:/Recent pairs/}).click();
            assert(await f.isVisible('#changesRecent'));
            await f.getByRole('button',{name:'Back',exact:true}).click();
          }
          await f.getByRole('button',{name:/Audio Device microphone/}).click();
          assert.equal(await f.locator('.mx-shell select:visible').count(),2);
          await f.getByRole('button',{name:'Back',exact:true}).click();
        }
        if(width===814 && height===410 && process.env.TUNER_SHOTS && ['changes','bar-changes'].includes(name))
          await page.screenshot({path:path.join(process.env.TUNER_SHOTS,'landscape-'+name+'.png')});
        if(process.env.TUNER_SHOTS)await page.screenshot({path:path.join(process.env.TUNER_SHOTS,width+name+'.png')});
        if(name==='scale-practice'){
          await f.locator('[data-guitar-surface]').waitFor();
          await f.click('#next');
          await f.click('#editScale');
          await f.click('#alongMode');
          await f.click('.scale-panel-head button');
          assert(!await f.isVisible('#scaleSteps'));
          await f.click('#editScale');
          await f.click('#followMode');
          await f.click('.scale-panel-head button');
          assert(await f.isVisible('#scaleSteps'));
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
          if(name==='bar-changes')await f.evaluate(()=>{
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
