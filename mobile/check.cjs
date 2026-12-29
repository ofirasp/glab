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
    for (const [width,height] of [[375,667],[390,844],[667,320],[844,390],[814,430],[932,430],[1180,820],[768,1024]]) {
      const page = await browser.newPage({viewport:{width,height},hasTouch:true,offline:true});
      page.setDefaultTimeout(15000);
      const errors = [];
      page.on('pageerror', e => {console.error(e.stack);errors.push(e.message)});
      page.on('request', r => { if (!r.url().startsWith('file:')) errors.push(r.url()); });
      await page.addInitScript(() => {
        window.calls = [];
        window.clicks = [];
        const start = OscillatorNode.prototype.start;
        OscillatorNode.prototype.start = function(time) {
          window.clicks.push([time,this.frequency.value]);
          return start.call(this,time);
        };
        window.webkit = {messageHandlers:{guitarMic:{postMessage(id){window.calls.push(+id);}}}};
      });
      // Mirror the app's root-relative artwork URLs in the file-based preview.
      await page.route('file:///guitar-art/*', route =>
        route.fulfill({path:path.join(dir,new URL(route.request().url()).pathname)}));
      await page.addInitScript(()=>localStorage.setItem('guitar.firstMinute','done'));
      await page.goto(pathToFileURL(path.join(dir,'index.html')).href);
      const checkScreen = async name => {
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
          document.documentElement.scrollHeight <= innerHeight), name + ' overflow at ' + width);
        if (width===390 && process.env.TUNER_SHOTS) await page.screenshot({path:process.env.TUNER_SHOTS+'/portrait-'+name+'.png'});
        if (width === 844 && process.env.TUNER_SHOTS)
          await page.screenshot({path:process.env.TUNER_SHOTS+'/'+name+'.png'});
      };
      assert(await page.isVisible('#homeMenu'));
      await checkScreen('home');
      assert.deepEqual(await page.locator('#homeMenu button[id$=Tab]:visible').evaluateAll(nodes=>nodes.map(n=>n.id)),['songsTab','practiceTab','toolsTab']);
      await page.addInitScript(()=>{
        const songs=Array.from({length:48},(_,i)=>({id:String(i),title:'Practice '+String(i+1).padStart(2,'0'),pages:2,duration:120,backing:true}));
        songs[0].lessonUrl='https://example.org/test';
        songs.push({...songs[14],id:'48',pdfStem:'Practice 15-auto'});
        window.commands=[];
        const photos=new Map();
        window.webkit.messageHandlers.songs={postMessage(raw){
          const {action,value}=JSON.parse(raw);
          commands.push({action,value});
          const send=(type,data)=>songEvent({type,data});
          if(action==='imageEdit'){
            if(value.remove)photos.delete(value.key);else photos.set(value.key,value.jpeg);
            send('imageList',{id:value.id,ticket:value.ticket,saved:true,selected:value.remove?null:value.key,
              images:Array.from(photos.keys(),imageKey=>({imageKey,file:imageKey+'.add'}))});
          }
          if(action==='attachment'&&value.kind==='images')send('attachment',{ticket:value.ticket,image:photos.get(value.imageKey)});
          if(action==='timingRoute')send('timingRoute',{key:'wired',label:'iPhone microphone → Headphones'});
          if(action==='sync')send('done','');
          if(action==='list') send('list',{songs:structuredClone(songs),linked:true});
          if(action==='barTap')send('barTime',{id:window.openSongId,time:16.25,tap:value});
          if(action==='riffAction')send('riffResult',{ticket:value.ticket,saved:value.part,notes:[{beat:0,string:1,fret:2,length:1}]});
          if(action==='open'){
            window.openSongId=songs[value].id;
            send('song',{...songs[value],rhythm:{meter:'4/4',bpm:60},riffs:[{id:'6560242b-b3dc-411a-bdba-9c393325b3a9',name:'Long riff name '.repeat(12),start:0,end:15,pages:1,bpm:120,notes:[{beat:0,string:3,fret:5,length:1}],tabText:"G|-5-|"}],pdfFile:'main.pdf',audioFile:'track.mp3',backingFile:'backing.mp3',vocalsFile:'vocals.m4a',originalPositions:[{number:1,chords:[{name:'Em',x:.1,y:.1,width:.04,height:.01},{name:'G',x:.2,y:.6,width:.03,height:.01}]}],cues:[{time:0,page:1},{time:15,page:2}],chordAnalysis:{changes:[{time:0,name:'Em'},{time:5,name:'G'}]}});
            send('track',{name:'original',duration:120});
            const canvas=document.createElement('canvas');
            canvas.width=800;canvas.height=960;
            const pen=canvas.getContext('2d');
            pen.fillStyle='#fff';pen.fillRect(0,0,800,960);
            pen.font='32px sans-serif';pen.fillStyle='#000';
            for(let y=70;y<950;y+=130)pen.fillText('Practice sheet',265,y);
            pen.fillStyle='#175ad4';pen.fillText('G',160,596);
            const image=canvas.toDataURL('image/jpeg').split(',')[1];
            send('page',{number:1,total:2,image});
            send('page',{number:2,total:2,image});
          }
          if(action==='track') send('track',{name:value,duration:120,announce:true});
          if(action==='play') send('clock',{t:16,playing:true});
        }};
      });
      await page.reload();
      await page.tap('#timingSettings');
      await page.tap('#openLicences');
      assert.equal(await page.locator('#licencesDialog details').count(),3);
      for(const row of await page.locator('#licencesDialog details').all()){
        await row.locator('summary').tap();
        assert(await row.locator('pre').isVisible());
        assert.match(await row.locator('pre').textContent(),/Copyright/);
        assert(await page.locator('#licencesDialog').evaluate(d=>d.scrollWidth<=d.clientWidth+1));
        await row.locator('summary').tap();
      }
      await page.tap('#licencesDialog button');
      await page.tap('#openPrivacy');
      assert.match(await page.innerText('#privacyDialog'),/Camera[\s\S]+Sharing routines/);
      await page.tap('#privacyDialog button');
      await page.tap('#openCalibration');
      await checkScreen('mic-timing');
      await page.tap('#timingPlus');
      await page.tap('#timingApply');
      assert.equal(await page.evaluate(()=>mobileTiming.seconds()),.01);
      await page.tap('#timingExit');
      await page.tap('#settingsExit');
      await page.tap('#timingSettings');
      await page.tap('#openCalibration');
      assert.equal(await page.textContent('#timingValue'),'+10 ms');
      await page.tap('#timingReset');
      await page.tap('#timingApply');
      if(width===390){
        await page.selectOption('#timingSpeed','60');
        await page.tap('#timingStart');
        await page.evaluate(()=>{
          const id=commands.findLast(c=>c.action==='practice').value.id;
          for(let i=0;i<204;i++){
            const samples=new Int16Array(1024);
            for(let j=0;j<1024;j++){
              const t=(i*1024+j)/16000-5.064;
              if(t>=0&&t%1<.04)samples[j]=12000*Math.sin(2*Math.PI*180*t);
            }
            songEvent({type:'practice',data:{id,sample:'pcm:'+btoa(String.fromCharCode(...new Uint8Array(samples.buffer)))}});
          }
        });
        await page.waitForFunction(()=>timingStatus.textContent.includes('8 of 8 measured'),null,{timeout:15500});
        assert(Math.abs(parseInt(await page.textContent('#timingValue'))-100)<25);
      }
      await page.tap('#timingExit');
      await page.tap('#settingsExit');
      const checkStar=async selected=>{
        assert.deepEqual(await page.locator('.star').evaluate(el=>[el.textContent,getComputedStyle(el).color]),
          selected?['★','rgb(255, 218, 144)']:['☆','rgb(156, 163, 175)']);
      };
      assert.equal(await page.locator('#songSync').count(),0);
      await page.tap('#songsTab');
      await page.waitForFunction(()=>commands.some(c=>c.action==='sync'));
      await page.fill('#songSearch','Practice 01');
      await page.tap('.song-name');
      for(const id of ['focus','sheetScroll','vocals','notesButton']){
        await page.waitForSelector('#featureTour[open]');
        assert(await page.evaluate(id=>{
          const rect=key=>document.getElementById(key).getBoundingClientRect();
          const spot=rect('tourSpot'),target=id==='sheetScroll'?GuitarChordViewer.visibleChord():rect(id),card=rect('tourCard');
          return Math.abs(spot.left-target.left+3)<1 && Math.abs(spot.top-target.top+3)<1 &&
            (card.bottom<spot.top||card.top>spot.bottom) && card.bottom<=innerHeight && card.top>=0 &&
            rect('tourNext').bottom<=card.bottom;
        },id),'Tour placement '+id+' at '+width);
        await page.tap('#tourNext');
      }
      assert(!await page.isVisible('#featureTour'));
      await page.tap('#songGuide');
      await page.tap('#replaySongTour');
      await page.tap('#tourSkip');
      const chordPoint=await page.evaluate(()=>{
        const r=GuitarChordViewer.visibleChord();
        return [r.left+r.width/2,r.top+r.height/2];
      });
      await page.touchscreen.tap(...chordPoint);
      await page.waitForSelector('#chordDiagram svg');
      await page.tap('#chooseAlternateChord');
      await page.waitForSelector('#alternatePreview svg');
      await page.tap('[data-close="alternateChordDialog"]');
      await page.tap('[data-close="chordDialog"]');
      await page.tap('#notesButton');
      assert.equal(await page.textContent('#watchLesson span'),'Watch Lesson');
      assert(await page.isVisible('#watchLesson .lessonPlay'));
      await page.tap('#watchLesson');
      assert(await page.evaluate(()=>commands.some(c=>c.action==='lesson'&&c.value==='https://example.org/test')));
      await page.tap('#closeNotes');
      await page.tap('#songBack');
      await page.fill('#songSearch','Practice 02');
      await page.tap('.song-name');
      assert(!await page.isVisible('#featureTour'));
      await page.tap('#notesButton');
      assert.equal(await page.textContent('#watchLesson span'),'Add Lesson');
      assert(await page.isVisible('#watchLesson .lessonAdd'));
      await page.tap('#watchLesson');
      await page.fill('#lessonAddress','javascript:alert(1)');
      await page.tap('#lessonForm button[type=submit]');
      assert(await page.textContent('#lessonError'));
      await page.fill('#lessonAddress','https://example.org/lesson?v=2');
      await page.tap('#lessonForm button[type=submit]');
      assert.equal(await page.textContent('#watchLesson span'),'Watch Lesson');
      assert(await page.isVisible('#watchLesson .lessonPlay'));
      await page.tap('#removeLessonLink');
      assert.equal(await page.isVisible('#lessonConfirm'),true);
      await page.tap('#keepLesson');
      await page.tap('#closeNotes');
      await page.tap('#songBack');
      await page.fill('#songSearch','');
      assert.equal(await page.locator('.song-row').count(),48);
      assert(await page.evaluate(()=>songRows.scrollHeight>songRows.clientHeight));
      await page.fill('#songSearch','Practice 15');
      assert.equal(await page.locator('.song-row').count(),1);
      await checkStar(false);
      await page.tap('.star');
      await checkStar(true);
      await page.fill('#songSearch','');
      assert.equal(await page.locator('.song-name').first().textContent(),'Practice 15');
      await checkScreen('library');
      await page.locator('.song-name').first().tap();
      await page.tap('#playSong');
      assert(await page.isVisible('#countDialog'));
      await checkScreen('count');
      await page.tap('#countSkip');
      assert.equal(await page.textContent('#chordNow'),'G');
      assert(await page.evaluate(()=>commands.some(x=>x.action==='page'&&x.value===2)));
      for (const [id,seconds] of [['restart',0],['rewind',11],['forwardSong',21]]) {
        await page.tap('#'+id);
        assert(await page.evaluate(n=>commands.some(c=>c.action==='seek'&&c.value===n),seconds));
      }
      assert(!await page.isVisible('#trackNotice'));
      for(const label of ['Backing Track','Vocals Only','Original']){
        await page.tap('#vocals');
        assert.equal(await page.innerText('#trackNotice strong'),label);
        assert(await page.isVisible('#trackNotice'));
      }
      await page.locator('#trackNotice').waitFor({state:'hidden',timeout:3000});
      assert.equal(await page.locator('#pagePrev,#pageCount,#pageNext').count(),0);
      await page.tap('#songGuide');
      assert(await page.isVisible('#guideClose'));
      await page.tap('#guideClose');
      await page.tap('#extra');
      assert(await page.locator('#sheetCanvas img').first().evaluate(img=>
        getComputedStyle(img).filter.includes('lyricPaper')));
      await page.tap('#barTap');
      assert(await page.isVisible('#barWarning'));
      await page.tap('#barCancel');
      await page.tap('#barTap');
      await page.tap('#barAllow');
      const barCount=()=>page.evaluate(()=>commands.filter(x=>x.action==='barTap').length);
      assert.equal(await barCount(),0);
      await page.tap('#barTap');
      assert.match(await page.getAttribute('#barTap','aria-label'),/saved at 16.25/);
      assert.equal(await barCount(),1);
      await page.evaluate(()=>{window.realNow=Date.now;Date.now=()=>realNow()+40000});
      await page.tap('#barTap');
      await page.evaluate(()=>{Date.now=()=>realNow()+75000});
      await page.tap('#barTap');
      assert.equal(await barCount(),3);
      await page.evaluate(()=>{Date.now=()=>realNow()+136000});
      await page.tap('#barTap');
      assert(await page.isVisible('#barWarning'));
      assert.equal(await barCount(),3);
      await page.tap('#barCancel');
      await page.evaluate(()=>{Date.now=realNow});
      const holdBeat=async()=>{
        const box=await page.locator('#barTap').boundingBox();
        await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
        await page.mouse.down();
        await page.waitForSelector('#barReset[open]');
        await page.mouse.up();
      };
      const savedBar=()=>page.evaluate(()=>Object.keys(localStorage).filter(k=>k.endsWith('outgoing')).flatMap(k=>Object.values(JSON.parse(localStorage[k]))).find(r=>r.rhythm)?.rhythm);
      const previous=await savedBar();
      assert.equal(previous.value.rhythm.firstDownbeat,16.25);
      await page.tap('#barTap');await page.tap('#barAllow');
      await holdBeat();
      await page.tap('#resetCancel');
      assert.deepEqual(await savedBar(),previous);
      await holdBeat();
      await page.tap('#resetConfirm');
      const restored=await savedBar();
      assert(restored.at>previous.at);
      assert.deepEqual(restored.value.rhythm,{...previous.value.original,points:[]});
      await page.tap('#barTap');
      assert(await page.isVisible('#barWarning'));
      await page.tap('#barCancel');
      await page.tap('#paperColor');
      assert(await page.locator('#sheetCanvas img').first().evaluate(img=>
        img.src.startsWith('data:image/jpeg;base64,') && getComputedStyle(img).filter==='none'));
      await page.tap('#paperColor');
      assert.equal(await page.locator('#zoomIn,#zoomOut,#mediaPlus,#mediaMinus,#rPlus,#rMinus').count(),0);
      await page.evaluate(()=>{
        function touch(type,d){
          const touches=d?[{clientX:100-d,clientY:150},{clientX:100+d,clientY:150}]:[];
          sheetScroll.dispatchEvent(Object.assign(new Event(type,{cancelable:true}),{touches}));
        }
        touch('touchstart',40);
        touch('touchmove',50);
        touch('touchend',0);
      });
      assert.equal(await page.evaluate(()=>localStorage.getItem('songs.pdfZoom')),'1.25');
      await page.tap('#chordListButton');
      await page.tap('#songChordList [data-original-chord="G"]');
      await page.waitForSelector('#chordDiagram svg');
      assert.equal(await page.textContent('#chordName'),'G');
      await checkScreen('chordshape');
      await page.tap('#nextChordShape');
      assert.match(await page.textContent('#chordShapeCount'),/^2 /);
      await page.tap('#chooseAlternateChord');
      await page.waitForSelector('#alternatePreview svg');
      await page.tap('[data-close="alternateChordDialog"]');
      await page.tap('[data-close="chordDialog"]');
      await page.tap('[data-close="chordsDialog"]');
      const point=await page.evaluate(()=>{
        const r=sheetCanvas.getBoundingClientRect();
        sheetScroll.scrollTo(0,r.height*.105-sheetScroll.clientHeight/2);
        const b=sheetCanvas.getBoundingClientRect();
        return [b.x+b.width*.12,b.y+b.height*.105];
      });
      await page.touchscreen.tap(...point);
      await page.waitForSelector('#chordDiagram svg');
      assert.equal(await page.textContent('#chordName'),'Em');
      await page.tap('[data-close="chordDialog"]');
      assert.equal(await page.locator('#sheetMode option').count(),2);
      await page.selectOption('#sheetMode','48');
      assert(await page.evaluate(()=>commands.some(x=>x.action==='sheet'&&x.value==='48')));
      await page.selectOption('#sheetMode','main');
      await page.tap('#loop');
      await page.evaluate(()=>songEvent({type:'clock',data:{t:22,playing:true}}));
      await page.tap('#loop');
      assert(await page.evaluate(()=>commands.some(x=>x.action==='loop'&&x.value.a===16.25&&x.value.b===22)));
      await page.tap('#extra');
      await checkScreen('player');
      await page.tap('#focus');
      assert(await page.locator('#songNeck [data-focus-chord="G"]').count());
      await checkScreen('neck');if(height>width)assert(await page.locator('#lyricPair').evaluate(e=>parseFloat(getComputedStyle(e).fontSize)>=21 && parseFloat(getComputedStyle(e).lineHeight)>=parseFloat(getComputedStyle(e).fontSize)*1.6));
      await page.tap('#notesButton');
      assert(await page.evaluate(()=>document.activeElement.id==='readNotes'));
      assert(await page.isHidden('#legacyNotes'));
      await page.tap('#seeImages');
      await page.waitForFunction(()=>!document.querySelector('#addPhoto').disabled);
      assert(await page.isDisabled('#removePhoto'));
      const upload=page.waitForEvent('filechooser');
      await page.tap('#addPhoto');
      await (await upload).setFiles({name:'sample.png',mimeType:'image/png',buffer:await page.screenshot()});
      await page.locator('#mediaImage').waitFor({state:'visible'});
      await page.tap('#readNotes');
      await page.tap('#seeImages');
      await page.locator('#mediaImage').waitFor({state:'visible'});
      assert.equal(await page.innerText('#mediaCount'),'1 / 1');
      await page.tap('#removePhoto');
      await page.tap('#keepPhoto');
      assert(await page.isVisible('#mediaImage'));
      await page.tap('#removePhoto');
      await page.tap('#deletePhoto');
      await page.waitForFunction(()=>document.querySelector('#mediaCount').textContent==='0 / 0');
      assert(await page.isDisabled('#removePhoto'));
      await page.tap('#seeRiffs');
      assert(await page.isHidden('#addPhoto'));
      for(const id of ['songNotes','closeNotes','riffPlay','mediaFit','mediaFrame']){
        const box=await page.locator('#'+id).boundingBox();
        assert(box && box.x>=0 && box.x+box.width<=width && box.y>=0 && box.y+box.height<=height,id+' outside viewport '+width);
      }
      assert(await page.evaluate(()=>songNotes.scrollWidth===songNotes.clientWidth && noteMedia.scrollWidth===noteMedia.clientWidth));
      await page.tap('#riffView');
      await page.waitForSelector('#riffNeck .riff-current-note');
      await page.tap('#editRiff');
      assert(await page.evaluate(()=>riffEditor.scrollWidth<=riffEditor.clientWidth+1 && rStage.clientHeight>45));
      await page.tap('#rAnimate');
      await page.waitForSelector('#rNeck .riff-current-note');
      await page.tap('#rAnimate');
      await page.press('#rTo','ArrowLeft');
      await page.tap('#rLoop');
      assert.deepEqual(await page.evaluate(()=>commands.filter(c=>c.action==='loop').at(-1).value),{a:0,b:14.99});
      await page.evaluate(()=>songEvent({type:'clock',data:{t:3.25,playing:true}}));
      await page.tap('#rLoop');
      await page.tap('#rLoop');
      assert.equal(await page.evaluate(()=>commands.filter(c=>c.action==='seek').at(-1).value),3.25);
      await page.tap('#rLoop');
      await page.fill('#rName','Edited');
      await page.tap('#rSave');
      assert.equal(await page.textContent('#riffChoice option'),'Edited');
      await page.tap('#addRiff');
      await page.fill('#rName','New');
      await page.fill('#rTab','e|-2-|\nB|---|\nG|---|\nD|---|\nA|---|\nE|---|');
      await page.tap('#rApply');
      await page.tap('#rSave');
      assert.equal(await page.locator('#riffChoice option').count(),2);
      await page.selectOption('#riffChoice','0');
      await page.tap('#riffView');
      assert.equal(await page.textContent('#riffText'),'G|-5-|');
      await page.tap('#riffView');
      await page.tap('#readNotes');
      await page.tap('#editShared');
      await page.fill('#sharedText','Shared test');
      await page.tap('#editShared');
      assert.equal(await page.textContent('#originalNotes'),'Shared test');
      await page.tap('#closeNotes');
      assert(await page.evaluate(()=>{
        const track=document.querySelector('#vocals'),mute=document.querySelector('#songMute');
        return track.nextElementSibling===mute && getComputedStyle(track).order===getComputedStyle(mute).order;
      }));
      await page.evaluate(()=>{songEvent({type:'clock',data:{t:16,playing:true}});commands.length=0;});
      await page.tap('#chordMatch');
      await page.evaluate(()=>{
        songEvent({type:'clock',data:{t:16,playing:false}});
        songEvent({type:'clock',data:{t:0,playing:false}});
        songEvent({type:'heard',data:'ready'});
      });
      assert.deepEqual(await page.evaluate(()=>commands.filter(c=>['pause','play','seek','match'].includes(c.action)).map(c=>c.action==='seek'?c.value:c.action)),['pause',0,'match']);
      assert.match(await page.textContent('#songStatus'),/Chord match ready/);
      assert(await page.isVisible('#songStatus'));
      await page.tap('#playSong');
      if(await page.isVisible('#countDialog'))await page.tap('#countSkip');
      assert(!await page.isVisible('#songStatus'));
      await page.evaluate(()=>songEvent({type:'heard',data:'G'}));
      assert.match(await page.textContent('#songStatus'),/1 \/ 2 matched/);
      await page.evaluate(()=>songEvent({type:'clock',data:{t:16,playing:false}}));
      await page.tap('#notesButton');
      await page.tap('#seeAdvanced');
      await page.tap('#editTimeline');
      await page.locator('#tlChord').fill('Am');
      await page.locator('#tlStart').fill('121');
      await page.tap('#tlSave');
      assert(await page.isVisible('#timelineDialog'));
      await page.locator('#tlStart').fill('6.25');
      await page.tap('#tlSave');
      assert(await page.isHidden('#timelineDialog'));
      await page.tap('#notesButton');
      await page.tap('#seeAdvanced');
      await page.tap('#editTimeline');
      assert.equal(await page.inputValue('#tlChord'),'Am');
      assert.equal(await page.inputValue('#tlStart'),'6.25');
      await page.tap('#tlCancel');
      await page.tap('#closeNotes');
      await page.tap('#songBack');
      await page.tap('#songBack');
      await page.evaluate(()=>{window.clicks=[];});
      await page.tap('#toolsTab');
      await page.tap('#metroTab');
      assert.equal(await page.textContent('#tempo'),'80');
      await page.tap('#plus');
      assert.equal(await page.textContent('#tempo'),'85');
      await page.tap('#minus');
      await page.fill('#slider','220');
      await page.tap('#plus');
      assert.equal(await page.textContent('#tempo'),'220');
      await page.tap('#start');
      await page.waitForFunction(() => clicks.length >= 5);
      const clicks = await page.evaluate(() => window.clicks.slice(0,5));
      assert.deepEqual(clicks.map(x=>x[1]),[1200,800,800,800,1200]);
      for(let i=1;i<5;i++) assert(Math.abs(clicks[i][0]-clicks[i-1][0]-60/220)<.001);
      await page.fill('#slider','80');
      await page.waitForFunction(() => document.querySelector('#beats .on'));
      await checkScreen('metronome');
      await page.tap('#start');
      await page.fill('#slider','40');
      await page.tap('#minus');
      assert.equal(await page.textContent('#tempo'),'40');
      await page.tap('#start');
      await page.tap('#metroBack');
      assert(await page.evaluate(() => !playing && !ticks.size));
      assert.deepEqual(await page.evaluate(() => calls),[]);
      await page.tap('#openTuner');
      await page.tap('#backToMap');
      assert(await page.isVisible('#homeMenu'));
      assert.equal(await page.locator('#toolTiles button').count(),3);
      await page.tap('#menuBack');
      await page.tap('#practiceTab');
      await page.tap('#tourSkip');
      await page.tap('#practiceTiles nav button:has-text("Notes & scales")');
      await page.tap('#practiceExercises button:has-text("Find the Note")');
      assert.match(await page.textContent('#mapTarget'),/^Find/);
      await page.tap('#mapBack');
      await page.tap('#menuBack');
      await page.tap('#toolsTab');
      await page.tap('#fretboardMap');
      assert.equal(await page.locator('main select:visible').count(),0);
      await page.tap('#mapSettings');
      await page.getByRole('button',{name:/Notes & scales/}).tap();
      await page.selectOption('#mapKey','7');await page.selectOption('#mapScale','major');
      await page.tap('#mapBack');await page.tap('#mapBack');
      assert.match(await page.textContent('#mapMain .mm-topline'),/G Major/);
      assert.equal(await page.locator('#mapBoard [data-guitar-surface=realistic]').count(),1);
      await page.tap('#mapSettings');await page.getByRole('button',{name:/Notes & scales/}).tap();
      await page.selectOption('#mapScale','');await page.selectOption('#mapKey','0');
      await page.tap('#mapBack');await page.tap('#mapBack');
      await page.tap('[data-fret="0"][data-string="5"]');
      assert.equal(await page.textContent('#mapTarget'),'E');
      await page.tap('#higher');
      await page.evaluate(()=>openMap('quiz'));
      const target = (await page.textContent('#mapTarget')).replace('Find ','');
      const pc = await page.evaluate(name => GuitarScales.names.indexOf(name), target);
      await page.tap('[data-pc="'+pc+'"]');
      assert.match(await page.textContent('#score'),/^1 correct/);
      await page.evaluate(()=>openMap('explore'));
      await page.evaluate(()=>openMap('quiz'));
      await page.tap('#mapPlayGuitar');
      await page.evaluate(() => guitarInput(calls.at(-1), -2));
      assert.match(await page.textContent('#mapMessage'), /Allow microphone/);
      assert.equal(await page.isChecked('#mapMic'),false);
      await page.tap('#mapPlayGuitar');
      await page.waitForTimeout(1350); // let the tap reference tone guard expire
      await page.evaluate(() => {
        const id = calls.at(-1);
        const pc = GuitarScales.names.indexOf(document.getElementById('mapTarget').textContent.slice(5));
        const freq = Math.round(44000 * 2**((pc-9)/12));
        guitarInput(id,-1);
        guitarInput(id,freq);
        guitarInput(id,freq);
      });
      assert.match(await page.textContent('#score'),/^1 correct/);
      await page.tap('#mapSettings');assert.equal(await page.evaluate(()=>calls.at(-1)),0);
      await page.tap('#mapBack');await page.waitForFunction(()=>calls.at(-1)>0);
      assert.equal(await page.getAttribute('#mapPlayGuitar','aria-pressed'),'true');
      await page.evaluate(()=>openMap('explore'));
      assert.equal(await page.evaluate(() => calls.at(-1)),0);
      assert.equal(await page.isVisible('#mapMic'),false);
      await page.evaluate(()=>openMap('quiz'));
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (width > height) assert(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight), "Landscape overflow at "+width);
      await page.evaluate(()=>document.getElementById('tunerTab').click());
      assert.equal(await page.locator('#strings button').count(),6);
      assert.equal(await page.locator('#tunerTuning option').count(),6);
      const pitch = hz => page.evaluate(hz => guitarInput(calls.at(-1), Math.round(hz*100)), hz);
      await page.evaluate(async () => {
        const sources = [...new Set([...document.querySelectorAll('#tunerNeck image')].map(i=>i.getAttribute('href')))];
        if (sources.length !== 3) throw Error('Missing guitar artwork');
        for (const url of sources) { const image = new Image(); image.src = url; await image.decode(); }
      });
      await pitch(-.01);
      await pitch(81);
      assert.match(await page.textContent('#tuning'),/Tighten/);
      await page.tap('#strings button:last-child');
      assert.equal(await page.textContent('#tunerAuto'),'Manual string');
      await pitch(333);
      assert.match(await page.textContent('#tuning'),/Loosen/);
      assert.equal(await page.locator('#listen').count(),0);await page.tap('#tunerSettings');await page.selectOption('#tunerTuning','dropD');
      assert.equal(await page.textContent('#strings button:first-child'),'D2');
      await page.tap('#tunerAuto');await page.tap('#backToMap');
      await pitch(73.42);
      await page.waitForTimeout(130);
      await pitch(73.42);
      assert.equal(await page.textContent('#note'),'D2');
      for (let i=0;i<5;i++) { await page.waitForTimeout(135); await pitch(73.42); }
      assert.match(await page.textContent('#tuning'),/In tune/);
      if (process.env.TUNER_SHOTS) await page.screenshot({path:process.env.TUNER_SHOTS+'/'+width+'.png'});
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (width > height) assert(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight),'Tuner overflow '+width);
      await page.tap('#tunerSettings');
      await page.tap('#tone');
      await page.waitForFunction(() => document.querySelector('#tone').textContent === 'Stop tone');
      await page.tap('#tone');
      await page.tap('#backToMap');
      await page.waitForFunction(() => calls.at(-1)>0);
      await page.tap('#backToMap');
      assert.equal(await page.evaluate(() => calls.at(-1)),0);
      assert(await page.isVisible('#mapBoard'));
      assert.deepEqual(errors,[]);
      await page.reload();
      await page.tap('#songsTab');
      await page.locator('.song-name').first().tap();
      assert.equal(await page.locator('#sheetCanvas').evaluate(el=>el.style.width),'125%');
      console.log('PASS',width,height);
      await page.close();
    }
  } finally {
    await browser?.close();
    fs.rmSync(dir,{recursive:true});
  }
})();
