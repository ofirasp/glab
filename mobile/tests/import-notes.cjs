const assert=require('node:assert/strict');
module.exports=async function checkImportNotes(browser,url){
  const page=await browser.newPage({offline:true,viewport:{width:390,height:844}});
  try{
    await page.addInitScript(()=>{
      localStorage.setItem('songs.prefs',JSON.stringify({abc123:{capo:7}}));
      window.commands=[];
      window.webkit={messageHandlers:{songs:{postMessage:s=>commands.push(JSON.parse(s))}}};
    });
    await page.addInitScript(()=>localStorage.setItem('guitar.firstMinute','done'));
    await page.goto(url);
    page.setDefaultTimeout(3500);
    // The song tour can appear whenever the notes close.
    await page.addLocatorHandler(page.locator('#tourNext'),()=>page.click('#tourNext'));
    await page.click('#songsTab');
    const send=(type,data)=>page.evaluate(packet=>songEvent(packet),{type,data});
    await send('progress','Checking cloud folder…');
    assert(!await page.isVisible('#songStatus'));
    await send('done',{imported:0,skipped:0,retryEdits:false});
    assert(!await page.isVisible('#songStatus'));
    await send('done',{imported:1});
    assert.equal(await page.textContent('#songStatus'),'1 song imported');
    await page.waitForSelector('#songStatus',{state:'hidden'});
    await send('done',{skipped:1,retryEdits:true});
    assert.match(await page.textContent('#songStatus'),/Shared edits incomplete.*1 song skipped/);
    await send('error','Folder unavailable');
    assert.equal(await page.textContent('#songStatus'),'Folder unavailable');
    await send('done',{imported:0});
    assert.equal(await page.evaluate(()=>commands.some(c=>c.action==='open')),false);
    await send('list',{songs:[],linked:true});
    await page.click('#songImport');
    await page.click('#addComputer');
    await send('imports',{folder:'Music',songs:['New song']});
    await page.click('#importConfirm');
    await page.waitForFunction(()=>commands.some(c=>c.action==='import'));
    const song={id:'abc123',title:'New song',audioFile:'test.mp3',cues:[]};
    await send('plan',{active:'yearly'});
    await send('list',{songs:[{id:'old',title:'Other'},song],linked:true});
    await send('done',{imported:1});
    await send('imported',song.id);
    assert.deepEqual(await page.evaluate(()=>commands.filter(c=>c.action==='open').map(c=>c.value)),[song.id]);
    await send('song',song);
    // A short message first. The notes open only when asked for.
    assert(await page.isVisible('#importDone'));
    assert(!await page.isVisible('#songNotes'));
    assert.match(await page.innerText('#importDone'),/Import done\s+New song\s+Play\s+Add more details\s+Capo, rhythm/);
    for(const [width,height] of [[320,568],[667,320],[1024,768],[390,844]]){
      await page.setViewportSize({width,height});
      assert(await page.evaluate(()=>{const b=importDone.getBoundingClientRect();return b.left>=0&&b.right<=innerWidth&&b.top>=0&&b.bottom<=innerHeight&&importDone.scrollWidth<=importDone.clientWidth&&b.height<320;}),`${width}x${height}`);
    }
    // The icon and the word sit together in the middle of the button.
    assert(await page.evaluate(()=>{
      const b=importPlay.getBoundingClientRect(),i=importPlay.querySelector('svg').getBoundingClientRect(),r=document.createRange();
      r.selectNodeContents(importPlay.lastChild);
      const w=r.getBoundingClientRect();
      return i.width===22&&w.left-i.right<12&&Math.abs((i.left+w.right)/2-(b.left+b.right)/2)<2;
    }));
    await page.click('#importDetails');
    assert(!await page.isVisible('#importDone'));
    assert(await page.isVisible('#songNotes'));
    assert.equal(await page.textContent('#readNotes'),'General');
    assert.deepEqual(await page.locator('#noteReading .capoChoice, #songLessonLabel, #noteReading .noteTools small').evaluateAll(nodes=>nodes.map(n=>n.firstChild.textContent.trim())),['Capo','Lesson','Notes']);
    assert.equal(await page.locator('#noteTitle').count(),0);
    assert.equal(await page.inputValue('#songCapo'),'0');
    assert.equal(await page.textContent('#songCapo option:checked'),'Fret 0');
    assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('songs.prefs')).abc123.capo),0);
    await page.selectOption('#songCapo','3');
    await page.click('#seeAdvanced');
    assert(await page.isVisible('#timingUnavailable'));
    assert(await page.isHidden('#songBpm'));
    await page.click('#editRhythm');
    await page.fill('#songBpm','301');
    assert(!await page.locator('#songBpm').evaluate(input=>input.checkValidity()));
    await page.fill('#songBpm','98.5');
    await page.selectOption('#songSignature','6/8');
    await page.click('#songRhythmForm [type=submit]');
    assert(await page.isHidden('#songRhythmDialog'));
    assert.equal(await page.innerText('#songMeter'),'6/8 · 98.5 BPM · Capo 3');
    assert(await page.isHidden('#editTimeline'));
    await page.click('#closeNotes');
    for(const [width,height] of [[667,320],[932,430],[390,844]]){
      await page.setViewportSize({width,height});
      const [title,meter,guide]=await Promise.all(['#songTitle','#songMeter','#songGuide'].map(id=>page.locator(id).boundingBox()));
      if(width>height){
        assert(Math.abs(title.y+title.height/2-meter.y-meter.height/2)<1);
        assert(meter.x>=title.x+title.width && meter.x+meter.width<=guide.x);
      }else assert(meter.y>=title.y+title.height);
    }
    await page.click('#notesButton');
    assert(!await page.isVisible('#importDone'));
    await page.click('#closeNotes');
    await page.click('#songBack');
    await send('done',{imported:0});
    await page.click('#songImport');
    await page.click('#addComputer');
    await send('imports',{folder:'Music',songs:['Another song','./NEW SONG','New song']});
    assert.equal(await page.innerText('#importConfirm'),'Add song');
    await page.selectOption('#importChoice','New song');
    assert.equal(await page.innerText('#importConfirm'),'Open existing');
    await page.selectOption('#importChoice','./NEW SONG');
    await page.click('#importConfirm');
    await page.waitForFunction(()=>commands.filter(c=>c.action==='open').length===2);
    assert.equal(await page.evaluate(()=>commands.filter(c=>c.action==='import').length),1);
    assert.equal(await page.evaluate(()=>commands.filter(c=>c.action==='open').at(-1).value),song.id);
    await send('song',song);
    assert.match(await page.innerText('#importDone'),/Already in your library/);
    // Play starts the song without opening the notes.
    await page.evaluate(()=>{commands.length=0;});
    await page.click('#importPlay');
    assert(!await page.isVisible('#importDone'));
    assert(!await page.isVisible('#songNotes'));
    await page.waitForFunction(()=>countDialog.open||commands.some(c=>c.action==='play'));
    if(await page.isVisible('#countCancel'))await page.click('#countCancel');
    await page.click('#notesButton');
    assert.equal(await page.inputValue('#songCapo'),'3');
    await page.click('#closeNotes');
    await send('song',{...song,chordAnalysis:{changes:[{time:0,name:'Em'},{time:5,name:'G'}]},
      riffs:[{id:'intro',name:'Intro',start:0,end:10,pages:1,bpm:120,notes:[{beat:0,string:3,fret:5,length:1}]}]});
    await page.click('#notesButton');
    const tabs=()=>page.locator('#songNotes [role=tab]').evaluateAll(items=>items.map(t=>[t.offsetLeft,t.offsetTop,t.offsetWidth]));
    for(const [width,height] of [[390,844],[844,390]]){
      await page.setViewportSize({width,height});
      await page.click('#readNotes');
      const positions=await tabs();
      assert.equal(positions.length,4);
      assert(await page.isHidden('#editTimeline'));
      await page.click('#seeAdvanced');
      assert.deepEqual(await tabs(),positions);
      await page.click('#editRhythm');
      assert(await page.evaluate(()=>songBpm.offsetHeight===songSignature.offsetHeight));
      assert.equal(await page.inputValue('#songBpm'),'98.5');
      assert.equal(await page.inputValue('#songSignature'),'6/8');
      await page.fill('#songBpm','120');
      await page.click('#cancelRhythm');
      assert(await page.isHidden('#timingUnavailable'));
      assert(await page.isVisible('#editTimeline'));
      assert.equal(await page.innerText('#editTimeline'),'Chords & timing');
      assert(await page.evaluate(()=>editTimeline.offsetWidth===noteAdvanced.clientWidth));
      await page.click("#editTimeline");
      assert(await page.isVisible("#timelineDialog"));
      assert.equal(await page.evaluate(()=>document.activeElement.id),"tlTitle");
      await page.click("#tlCancel");
      await page.click('#seeImages');
      assert.deepEqual(await tabs(),positions);
      await page.click('#seeRiffs');
      assert(await page.isVisible('#riffTools #riffView'));
      if(await page.innerText('#riffView')!=='Animate ↻')await page.click('#riffView');
      assert(await page.isVisible('#riffNeck'));
      assert.deepEqual(await tabs(),positions);
    }
  }finally{await page.close();}
};
