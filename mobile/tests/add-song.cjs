const assert=require('node:assert/strict');
module.exports=async function checkAddSong(browser,url){
  const errors=[];
  async function device(width=390,height=844){
    const page=await browser.newPage({offline:true,viewport:{width,height}});
    page.on('pageerror',e=>errors.push(e.message));
    page.setDefaultTimeout(3500);
    await page.addInitScript(()=>{
      window.commands=[];
      window.webkit={messageHandlers:{songs:{postMessage:s=>commands.push(JSON.parse(s))}}};
    });
    await page.addInitScript(()=>localStorage.setItem('guitar.firstMinute','done'));
    await page.goto(url);
    const send=(type,data)=>page.evaluate(e=>songEvent(e),{type,data});
    const sent=action=>page.evaluate(a=>commands.filter(c=>c.action===a).map(c=>c.value),action);
    return {page,send,sent};
  }
  const demo={id:'d'.repeat(32),title:'Demo',demo:true},phoneKey='p'.repeat(64),cloudKey='c'.repeat(64);
  try{
    const {page,send,sent}=await device();
    const clean=text=>page.evaluate(t=>LyricText.clean(t),text);
    // Lyrics copied from a chord site, ChordPro, tabs and Hebrew headings.
    assert.deepEqual(await clean('[Verse 1]\r\nAm        G/B  C\r\nMorning is breaking\r\n\r\n\r\nChorus:\r\n| F | C#m7b5 | x2\r\nA day in May\r\ne|---0-2-3---|\r\n1 / 2\r\n'),
      {text:'Morning is breaking\n\nA day in May',lines:2,removed:6});
    assert.equal((await clean('[C]Hello [Am7]darkness [my] friend')).text,'Hello darkness [my] friend');
    assert.deepEqual(await clean("בית 1\nAm  F\nשיר של בוקר\nפזמון:\nהבית שלי\nבית\nגשר"),{text:'שיר של בוקר\nהבית שלי\nבית',lines:3,removed:4});
    // Real lyric lines that resemble headings or chords.
    for(const line of ['A','Bridge over water','Add it up','Chorus of angels','Be good to me','99 problems','Verse upon verse'])
      if(line!=='A')assert.equal((await clean(line)).text,line);
    assert.equal(await page.evaluate(()=>LyricText.title('The Band - Song (Official Video) [HD].mp3')),'The Band - Song');
    assert.equal(await page.evaluate(()=>LyricText.title('x.mp3','Song','The Band')),'The Band - Song');
    assert.equal(await page.evaluate(()=>LyricText.title('x.mp3','The Band - Song','The Band')),'The Band - Song');
    // A generic file name is not the song's name.
    for(const file of ['song.mp3','Track 01.mp3','audio (2).mp3'])
      assert.equal(await page.evaluate(f=>LyricText.title(f),file),'');
    assert.equal(await page.evaluate(()=>LyricText.title('song.mp3','Tune','The Band')),'The Band - Tune');
    assert.equal(await page.evaluate(()=>LyricText.title('Song for You.mp3')),'Song for You');

    await send('cloudState',{linked:false,library:phoneKey,phone:phoneKey,device:'iPad'});
    assert(!await page.isVisible('#cloudSetup'));
    await page.click('#songsTab');
    const demos={linked:false,library:phoneKey,songs:[demo,{id:'e'.repeat(32),title:'Second demo',demo:true}]};
    await send('list',demos);
    assert.equal(await page.locator('#firstSong').count(),0);
    assert.match(await page.innerText('#tourTitle'),/demo song/);
    const spot=()=>page.locator('#tourSpot').boundingBox();
    const rows=await page.locator('.song-row').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().toJSON()));
    assert.equal((await spot()).height,rows[1].bottom-rows[0].top+6);
    await page.setViewportSize({width:667,height:320});
    await page.waitForFunction(()=>{
      const body=document.querySelector('#tourCard > div');
      return body.scrollHeight<=body.clientHeight && document.querySelector('#tourCard').getBoundingClientRect().bottom<=innerHeight;
    });
    await page.setViewportSize({width:390,height:844});
    await page.click('#tourNext');
    await send('list',demos);
    assert.match(await page.innerText('#tourText'),/Tap \+/);
    assert.equal((await spot()).x,(await page.locator('#songImport').boundingBox()).x-3);
    await page.click('#tourNext');
    await send('list',demos);
    assert(!await page.isVisible('#featureTour'));
    await page.click('#songImport');
    assert.equal(await page.innerText('#addPhoneName'),'On this iPad');
    await page.click('#addPhone');
    assert(await page.isDisabled('#addCreate'));
    // The file format examples from the folder guide, one at a time.
    assert(!await page.isVisible('#addPdfExample'));
    await page.click('#addForm [aria-controls=addPdfExample]');
    assert.match(await page.innerText('#addPdfExample'),/chord above the word[\s\S]*Am +G/);
    await page.click('#addForm [aria-controls=addTxtExample]');
    assert(!await page.isVisible('#addPdfExample'));
    assert.match(await page.innerText('#addTxtExample'),/one line per sung phrase/);
    assert.equal(await page.evaluate(()=>addSong.scrollWidth>addSong.clientWidth),false);
    await page.click('#addForm [aria-controls=addTxtExample]');
    assert(!await page.isVisible('#addTxtExample'));
    // Nothing empty is shown before it is needed.
    for(const id of ['addWords','addWordsRemove','addPdfRemove'])assert(!await page.isVisible('#'+id),id);
    assert.match(await page.innerText('#addAdvice'),/add a chord sheet, or at least the lyrics/);
    await page.click('#addAudio');
    assert.deepEqual(await sent('addPick'),['audio']);
    assert(await page.isDisabled('#addPaste'));
    await send('add',{kind:'cancel'});
    assert(await page.isEnabled('#addPaste'));
    // Without a name in the MP3, use the sheet's title. Never replace a typed name.
    await send('add',{kind:'audio',file:'song.mp3',title:'',artist:'',duration:240});
    assert.equal(await page.inputValue('#addTitle'),'');
    await send('add',{kind:'pdf',file:'chords.pdf',readable:true,title:'Microsoft Word - Document1'});
    assert.equal(await page.inputValue('#addTitle'),'');
    await send('add',{kind:'pdf',file:'chords.pdf',readable:true,title:'Morning Light'});
    assert.equal(await page.inputValue('#addTitle'),'Morning Light');
    await page.fill('#addTitle','Mine');
    await send('add',{kind:'pdf',file:'chords.pdf',readable:true,title:'Other'});
    assert.equal(await page.inputValue('#addTitle'),'Mine');
    await page.click('#addPdfRemove');
    await page.click('#addAudio');
    await send('add',{kind:'audio',file:'Band - Tune (Lyrics).mp3',title:'',artist:'',duration:240});
    assert.equal(await page.inputValue('#addTitle'),'Band - Tune');
    // An MP3 on its own is allowed, with a clear warning about sync.
    assert(await page.isEnabled('#addCreate'));
    assert.match(await page.innerText('#addAdvice'),/add a chord sheet, or at least the lyrics/);
    // The chord sheet comes before the lyrics.
    assert.deepEqual(await page.evaluate(()=>[...document.querySelectorAll('#addForm h3')].map(h=>h.textContent)),
      ['Song Required','Chord sheet Recommended','Lyrics Optional']);
    // Copied files are not lyrics.
    await page.click('#addPaste');
    await send('add',{kind:'paste',text:'song.mp3\nchords.pdf'});
    assert.match(await page.innerText('#addError'),/copied files, not lyrics/);
    assert(!await page.isVisible('#addWords'));
    // An empty clipboard still leaves a box to type in.
    await page.click('#addPaste');
    await send('add',{kind:'paste',text:''});
    assert.match(await page.innerText('#addError'),/Nothing to paste/);
    assert(await page.isVisible('#addWords'));
    await page.click('#addPaste');
    await send('add',{kind:'paste',text:'[Chorus]\nG D\nOnly one line\nAnd another'});
    assert.equal(await page.inputValue('#addWords'),'Only one line\nAnd another');
    assert.match(await page.innerText('#addCleaned'),/Left out 2/);
    assert.match(await page.innerText('#addWordsNote'),/Only 2 lines for a 4:00 song/);
    assert.equal(await page.innerText('#addAdvice'),'Add a chord sheet for more accurate chords.');
    // Pasted lyrics can be removed.
    await page.click('#addWordsRemove');
    assert.equal(await page.inputValue('#addWords'),'');
    for(const id of ['addWords','addWordsRemove','addCleaned','addWordsNote'])assert(!await page.isVisible('#'+id),id);
    assert(await page.isVisible('#addAdvice'));
    // Lyrics and the chord sheet have separate buttons.
    await page.click('#addText');
    await send('add',{kind:'text',file:'words.txt',text:'From a file'});
    assert.equal(await page.inputValue('#addWords'),'From a file');
    await page.click('#addWordsRemove');
    await page.click('#addPdf');
    assert.deepEqual((await sent('addPick')).slice(-2),['text','pdf']);
    await send('add',{kind:'pdf',file:'scan.pdf',readable:false});
    assert.match(await page.innerText('#addPdfNote'),/picture/);
    assert.match(await page.innerText('#addAdvice'),/or at least the lyrics/);
    await page.click('#addPdfRemove');
    assert.equal(await page.innerText('#addPdf'),'Choose PDF');
    // The sheet is used directly, like a folder import. Its text is never shown.
    await page.click('#addPdf');
    await send('add',{kind:'pdf',file:'sheet.pdf',readable:true});
    assert.equal(await page.innerText('#addPdf'),'sheet.pdf');
    // The form fits without scrolling, and the PDF's × is on the same row.
    assert.deepEqual(await page.evaluate(()=>{
      const a=addPdf.getBoundingClientRect(),b=addPdfRemove.getBoundingClientRect();
      return [addSong.scrollHeight<=addSong.clientHeight,Math.abs(a.y+a.height/2-b.y-b.height/2)<2,b.left>=a.right,b.width];
    }),[true,true,true,44]);
    for(const id of ['addWords','addPdfNote'])assert(!await page.isVisible('#'+id),id);
    assert.match(await page.innerText('#addAdvice'),/words to follow the music/);
    await page.click('#addCreate');
    assert.deepEqual(await sent('addSong'),[{title:'Band - Tune',lyrics:'',pdf:true}]);
    await send('error','No reliable chords detected.');
    assert.equal(await page.innerText('#addPdf'),'sheet.pdf');
    await page.click('#addPaste');
    await send('add',{kind:'paste',text:'Sung words'});
    assert(!await page.isVisible('#addAdvice'));
    for(const [width,height] of [[320,568],[667,320],[1024,768],[390,844]]){
      await page.setViewportSize({width,height});
      const fit=await page.evaluate(()=>{
        const box=addSong.getBoundingClientRect();
        return {inside:box.left>=0&&box.right<=innerWidth&&box.top>=0&&box.bottom<=innerHeight,wide:addSong.scrollWidth>addSong.clientWidth};
      });
      assert(await page.evaluate(()=>{
        const top=addCreate.getBoundingClientRect().top;
        addFields.scrollTop=addFields.scrollHeight;
        const r=addCreate.getBoundingClientRect();
        return r.top===top&&r.bottom<=innerHeight&&r.top>=addFields.getBoundingClientRect().bottom;
      }), 'Pinned action '+width);
      assert.deepEqual(fit,{inside:true,wide:false},`${width}x${height}`);
    }
    await page.click('#addCreate');
    assert.deepEqual((await sent('addSong')).at(-1),{title:'Band - Tune',lyrics:'Sung words',pdf:true});
    assert(await page.isVisible('#songWork'));
    // Failure returns to the form with everything still there.
    await send('error','No reliable chords detected.');
    assert(await page.isVisible('#addForm'));
    assert.equal(await page.inputValue('#addWords'),'Sung words');
    assert.match(await page.innerText('#addError'),/No reliable chords/);
    await page.click('#addCreate');
    const made={id:'a'.repeat(32),title:'Band - Tune',revision:'f'.repeat(64),audio:true};
    await send('list',{linked:false,library:phoneKey,songs:[demo,made]});
    await send('done',{imported:1});
    await send('imported',made.id);
    assert.deepEqual(await sent('open'),[made.id]);
    await send('error','');
    // Private songs can be managed, and nothing asks for a folder or a sync.
    assert.equal(await page.locator('.manage-song').count(),2);
    assert.equal(await page.locator('#firstSong').count(),0);
    await page.click('[aria-label="Manage Demo"]');
    assert(!await page.isVisible('#manageHint'));
    assert(await page.isEnabled('#songPracticeAction'));
    assert(!await page.isVisible('#removeSong'));
    assert(!await page.isVisible('#reprocessSong'));
    await page.click('#manageSong [value=cancel]');
    await page.click('[aria-label="Manage Band - Tune"]');
    assert(!await page.isVisible('#manageHint'));
    assert(await page.isEnabled('#songPracticeAction'));
    await page.click('#reprocessSong');
    assert.match(await page.innerText('#manageHint'),/Update vocals, chords, lyrics and PDF timing/);
    assert(await page.isVisible('#confirmReprocess'));
    assert.deepEqual(await sent('reprocess'),[]);
    await page.click('#manageSong [value=cancel]');
    assert(!await page.isVisible('#manageHint'));
    assert.deepEqual(await sent('reprocess'),[]);
    await page.click('#removeSong');
    assert.match(await page.innerText('#manageHint'),/from this iPad\? This can’t be undone/);
    assert.doesNotMatch(await page.innerText('#manageSong'),/Pi|everywhere/);
    await page.keyboard.press('Escape');
    assert.deepEqual(await sent('sync'),[]);
    await page.click('#songImport');await page.click('#addPhone');
    await page.fill('#addTitle','BAND - tune');
    assert.equal(await page.innerText('#addExisting'),'Open existing');
    assert.equal(await page.innerText('#addCreate'),'Add as new');
    assert(await page.isDisabled('#addCreate'));
    await send('add',{kind:'audio',file:'Band - Tune.mp3',title:'',artist:'',duration:60});
    await send('add',{kind:'pdf',file:'my.pdf',readable:true});
    await send('add',{kind:'paste',text:'My words'});
    await page.fill('#addTitle','Band - Tune');
    await page.fill('#addWords','Edited lyrics');
    const resets=(await sent('addReset')).length;
    await page.click('#addBack');
    await page.click('#addPhone');
    assert.equal((await sent('addReset')).length,resets);
    assert.equal(await page.inputValue('#addTitle'),'Band - Tune');
    assert.match(await page.innerText('#addAudio'),/Band - Tune.mp3/);
    assert.equal(await page.innerText('#addPdf'),'my.pdf');
    assert.equal(await page.inputValue('#addWords'),'Edited lyrics');
    assert.match(await page.innerText('#addCopyName'),/Band - Tune \(2\)/);
    await page.click('#addCreate');
    assert.deepEqual((await sent('addSong')).at(-1),{title:'Band - Tune (2)',lyrics:'Edited lyrics',pdf:true});
    await send('error','Try again');
    await page.click('#addExisting');
    assert.equal((await sent('open')).at(-1),made.id);
    await send('error','');
    await page.click('#songImport');await page.click('#addPhone');
    assert.equal(await page.inputValue('#addTitle'),'');
    await page.click('#addBack');

    // Computer path: choose a folder here, then see what arrived.
    await page.click('#addComputer');
    // Instructions start closed. The info button shows and hides them.
    assert(await page.isVisible('#importInfo'));
    assert(!await page.isVisible('#importHelp'));
    assert.match(await page.innerText('#importEmpty'),/Choose a cloud folder/);
    await page.click('#importInfo');
    assert.equal(await page.getAttribute('#importInfo','aria-expanded'),'true');
    assert(await page.isVisible('#importWhere'));
    assert(!await page.isVisible('#importSwitch'));
    assert(await page.isVisible('#importConfirm')&&await page.isDisabled('#importConfirm'));
    // All the original instructions are there before a folder is chosen.
    assert(await page.evaluate(()=>[...document.querySelectorAll('#importHelp .fileExample')].every(b=>b.offsetHeight<30)));
    const rules=(await page.innerText('#importRules')).replace(/\s+/g,' ');
    for(const text of ['Place one folder per song','Name each folder after the song','set up the folders and files on your PC','needs one MP3',
      'one PDF and one TXT file','Any filenames work','include a chord sheet (PDF) or at least the lyrics (TXT)','Reserve backing.mp3','simple.pdf for a simplified sheet',
      'Extra files of the same type stop the import','with the same name'])assert(rules.includes(text),text);
    for(const [width,height] of [[320,568],[667,320],[1024,768],[390,844]]){
      await page.setViewportSize({width,height});
      const fit=await page.evaluate(()=>{const b=importDialog.getBoundingClientRect(),f=songFolder.getBoundingClientRect(),h=importHelp.getBoundingClientRect();
        return [b.top>=0&&b.bottom<=innerHeight&&b.left>=0&&b.right<=innerWidth,f.bottom<=innerHeight,h.height>60,importHelp.scrollWidth<=importHelp.clientWidth];});
      assert.deepEqual(fit,[true,true,true,true],`${width}x${height}`);
    }
    await page.click('#importInfo');
    assert(!await page.isVisible('#importHelp'));
    await page.click('#importInfo');
    await page.click('#songFolder');
    assert.equal((await sent('choose')).length,1);
    assert(!await page.isVisible('#cloudSetup'));
    await send('cancel');
    assert.match(await page.innerText('#importEmpty'),/Choose a cloud folder/);
    assert(await page.isEnabled('#songFolder'));
    // Notes written before connecting follow the song into the shared library.
    await page.evaluate(([key,id])=>localStorage.setItem('songs.library.'+key+'.outgoing',JSON.stringify({[id]:{notes:{at:5,by:'1'.repeat(32),value:'mine'}}})),[phoneKey,made.id]);
    await page.click('#songFolder');
    await send('cloudState',{linked:true,library:cloudKey,phone:phoneKey,folder:'iCloud Drive/GuitarLab',device:'iPad'});
    await send('list',{linked:true,library:cloudKey,songs:[demo,made]});
    await send('done',{imported:0});
    assert.equal(await page.evaluate(([key,id])=>JSON.parse(localStorage['songs.library.'+key+'.outgoing'])[id].notes.value,[cloudKey,made.id]),'mine');
    assert.equal(await page.evaluate(key=>localStorage['songs.library.'+key+'.outgoing'],phoneKey),'{}');
    await send('imports',{folder:'iCloud Drive / GuitarLab',songs:[],details:[]});
    assert.match(await page.innerText('#importEmpty'),/No new songs yet/);
    assert.match(await page.innerText('#importEmpty'),/inside iCloud Drive \/ GuitarLab/);
    assert.equal(await page.innerText('#folderName'),'iCloud Drive / GuitarLab');
    assert(await page.evaluate(()=>folderName.scrollWidth<=folderName.clientWidth));
    // The empty list stays in place, and choosing a folder closes the instructions.
    assert.deepEqual(await page.evaluate(()=>[importChoice.offsetHeight>0,importChoice.disabled,importChoice.selectedOptions[0].text,importConfirm.offsetHeight>0,importConfirm.disabled]),[true,true,'No songs found',true,true]);
    assert(!await page.isVisible('#importRules'));
    await page.click('#importInfo');
    assert(await page.isVisible('#importRules'));
    for(const [width,height] of [[320,568],[667,320],[1024,768],[390,844]]){
      await page.setViewportSize({width,height});
      assert.deepEqual(await page.evaluate(()=>{const b=importDialog.getBoundingClientRect(),c=importFields.querySelector('[value=cancel]').getBoundingClientRect();
        return [b.top>=0&&b.bottom<=innerHeight,c.bottom<=innerHeight,importHelp.clientHeight>40];}),[true,true,true],`linked ${width}x${height}`);
    }
    await page.click('#importInfo');
    assert(!await page.isVisible('#importRules'));
    // Changing the folder opens Files directly. The info explains what it does.
    const chosen=(await sent('choose')).length;
    await page.click('#importInfo');
    assert.match(await page.innerText('#importSwitch'),/switches the song library[\s\S]*old folder stay there/);
    await page.click('#songFolder');
    assert(!await page.isVisible('#cloudSetup'));
    assert(!await page.isVisible('#importHelp'));
    assert.equal((await sent('choose')).length,chosen+1);
    await send('cancel');
    await send('imports',{folder:'iCloud Drive / GuitarLab',songs:[],details:[]});
    assert(await page.isEnabled('#songFolder'));
    // Opening the screen again looks for new songs.
    const looked=(await sent('imports')).length;
    await page.click('#importFields [value=cancel]');
    await page.click('#songImport');
    await page.click('#addComputer');
    assert.equal((await sent('imports')).length,looked+1);
    await send('imports',{folder:'iCloud Drive / GuitarLab',songs:['*/Band - Tune','*/Ready','*/Silent'],details:[
      {name:'*/Band - Tune',lyrics:true,pdf:false},{name:'*/Ready',lyrics:true,pdf:false},{name:'*/Silent',lyrics:false,pdf:false}]});
    assert.match(await page.innerText('#importEmpty'),/2 new songs found/);
    assert(await page.isEnabled('#importConfirm'));
    assert.equal(await page.inputValue('#importChoice'),'*/Ready');
    assert.match(await page.innerText('#importFiles'),/Lyrics ✓/);
    await page.selectOption('#importChoice','*/Band - Tune');
    assert.equal(await page.innerText('#importConfirm'),'Open existing');
    assert(await page.isVisible('#importCopySong'));
    assert.match(await page.innerText('#importFiles'),/Band - Tune \(2\)/);
    // Missing words are requested instead of failing.
    await page.selectOption('#importChoice','*/Silent');
    assert.match(await page.innerText('#importFiles'),/No chord sheet or lyrics yet/);
    await page.click('#importConfirm');
    await page.waitForSelector('#addForm');
    assert.equal(await page.inputValue('#addTitle'),'Silent');
    assert(!await page.isVisible('#addAudio'));
    assert(!await page.isVisible('#addChordsStep'));
    assert(await page.isEnabled('#addCreate'));
    await page.click('#addPaste');
    await send('add',{kind:'paste',text:'Quiet words'});
    // A song created during a background sync starts when the sync ends.
    await send('done',{imported:0});
    await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    await page.click('#addCreate');
    await page.waitForFunction(()=>commands.some(c=>c.action==='sync')||commands.some(c=>c.action==='import'));
    if(!(await sent('import')).length){
      assert(await page.isVisible('#songWork'));
      await send('error','Offline');
      assert(await page.isVisible('#songWork'));
    }
    assert.deepEqual(await sent('import'),[{name:'*/Silent',lyrics:'Quiet words'}]);
    // The same guarantee, forced: open the form while a sync is running.
    // Count before the first sync ends, because its end can start the next one.
    const synced=await page.evaluate(()=>{
      const count=commands.filter(c=>c.action==='sync').length;
      songEvent({type:'done',data:{imported:0}});
      document.dispatchEvent(new Event('visibilitychange'));
      return count;
    });
    await page.waitForFunction(n=>commands.filter(c=>c.action==='sync').length>n,synced);
    await page.click('#songImport');await page.click('#addPhone');
    await send('add',{kind:'audio',file:'Late.mp3',title:'',artist:'',duration:60});
    const before=(await sent('addSong')).length;
    await page.click('#addCreate');
    assert.equal((await sent('addSong')).length,before);
    await send('done',{imported:0});
    assert.deepEqual((await sent('addSong')).at(-1),{title:'Late',lyrics:'',pdf:false});
    // A computer copy uses the original source and a free title, even when (2) exists.
    const pc=await device(667,320);
    await pc.send('plan',{active:'monthly'});
    await pc.send('cloudState',{linked:true,library:cloudKey,phone:phoneKey});
    await pc.page.click('#songsTab');
    await pc.send('list',{linked:true,library:cloudKey,songs:[made,{...made,id:'b'.repeat(32),title:'Band - Tune (2)'}]});
    await pc.send('done',{imported:0});
    await pc.page.click('#songImport');await pc.page.click('#addComputer');
    await pc.send('imports',{folder:'GuitarLab',songs:['*/Band - Tune'],details:[{name:'*/Band - Tune',pdf:true}]});
    await pc.page.click('#importCopySong');
    await pc.page.waitForFunction(()=>commands.some(c=>c.action==='import'));
    assert.deepEqual(await pc.sent('import'),[{name:'*/Band - Tune',title:'Band - Tune (3)'}]);
    assert.deepEqual(errors,[]);
    await page.close();
  }finally{for(const c of browser.contexts())for(const p of c.pages())if(p.url()===url)await p.close();}
};
