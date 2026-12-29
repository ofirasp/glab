const assert=require('node:assert/strict');
// A sheet page that draws without ink is requested again, and only a few times.
module.exports=async function checkBlankSheet(browser,url){
  const page=await browser.newPage({offline:true,viewport:{width:390,height:844}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(5000);
  try{
    await page.addInitScript(()=>{
      window.commands=[];window.blanks={};
      const draw=text=>{
        const c=document.createElement('canvas');c.width=300;c.height=420;
        const p=c.getContext('2d');p.fillStyle='#fff';p.fillRect(0,0,300,420);
        p.fillStyle='#000';p.font='30px sans-serif';if(text)p.fillText(text,40,200);
        return c.toDataURL('image/jpeg').split(',')[1];
      };
      window.sendPage=number=>{
        const blank=blanks[number]>0;if(blank)blanks[number]--;
        songEvent({type:'page',data:{number,total:3,key:'main',id:openId,image:draw(blank?'':'Page '+number)}});
      };
      window.webkit={messageHandlers:{songs:{postMessage(s){
        const c=JSON.parse(s);commands.push(c);
        if(c.action==='page')setTimeout(()=>sendPage(c.value));
      }}}};
      window.openSheet=(id,faults)=>{
        window.openId=id;window.blanks=faults;commands.length=0;
        songEvent({type:'song',data:{id,title:'Sheet '+id,audioFile:'song.mp3',cues:[],pages:3}});
        songEvent({type:'sheet',data:{key:'main',generated:true,blueChords:true,cues:[],positions:[]}});
        sendPage(1);
      };
      window.inked=()=>[...document.querySelectorAll('#sheetCanvas img')].map(img=>{
        if(!img.paperSources||!img.complete||!img.naturalWidth)return null;
        const c=document.createElement('canvas');c.width=img.naturalWidth;c.height=img.naturalHeight;
        const p=c.getContext('2d');p.drawImage(img,0,0);
        const d=p.getImageData(0,0,c.width,c.height).data;
        return d.some((v,i)=>i%4===1&&v>150);
      });
    });
    await page.addInitScript(()=>localStorage.setItem('guitar.firstMinute','done'));
    await page.goto(url);
    await page.evaluate(()=>songEvent({type:'cloudState',data:{linked:false,library:'p',phone:'p'}}));
    await page.click('#songsTab');
    const requests=n=>page.evaluate(n=>commands.filter(c=>c.action==='page'&&c.value===n).length,n);
    const ready=want=>page.waitForFunction(w=>JSON.stringify(inked())===w,JSON.stringify(want));
    await page.evaluate(()=>openSheet('a'.repeat(32),{}));
    await ready([true,true,true]);
    assert.deepEqual([await requests(1),await requests(2),await requests(3)],[0,1,1]);
    // Empty first and later pages recover in place, without duplicate pages.
    await page.evaluate(()=>openSheet('b'.repeat(32),{1:2,3:1}));
    await ready([true,true,true]);
    assert.deepEqual([await requests(1),await requests(2),await requests(3)],[2,1,2]);
    assert.deepEqual(await page.locator('#sheetCanvas img').evaluateAll(x=>x.map(i=>i.alt)),[1,2,3].map(n=>'Chord sheet page '+n));
    // A page that really is empty stops after four more tries and stays usable.
    await page.evaluate(()=>openSheet('c'.repeat(32),{2:99}));
    await ready([true,false,true]);
    assert.equal(await requests(2),5);
    // Opening another song cancels a pending redraw.
    await page.evaluate(()=>{openSheet('d'.repeat(32),{1:99});});
    await page.waitForFunction(()=>document.querySelector('#sheetCanvas img')?.redraws);
    await page.evaluate(()=>openSheet('e'.repeat(32),{}));
    await ready([true,true,true]);
    await page.waitForTimeout(300);
    assert.equal(await requests(1),0);
    await page.addLocatorHandler(page.locator('#tourNext'),()=>page.evaluate(()=>featureTour.close()));
    await page.evaluate(()=>{
      songEvent({type:'song',data:{id:openId,title:'Song',audioFile:'song.mp3',pdfFile:'sheet.pdf',simple:true,cues:[]}});
      songEvent({type:'sheet',data:{key:'main',cues:[],positions:[]}});
      sendPage(1);
    });
    await page.waitForFunction(()=>!document.getElementById('sheetMode').disabled);
    assert(!await page.isVisible('#sharePdf'));
    await page.click('#extra');
    await page.click('#sharePdf');
    assert.match(await page.innerText('#planIntro'),/PDF file/);
    const shares=()=>page.evaluate(()=>commands.filter(c=>c.action==='sharePdf').map(c=>c.value));
    assert.deepEqual(await shares(),[]);
    await page.evaluate(()=>songEvent({type:'plan',data:{active:'monthly'}}));
    await page.selectOption('#sheetMode','simple');
    await page.evaluate(()=>songEvent({type:'sheet',data:{key:'simple',cues:[],positions:[]}}));
    await page.click('#sharePdf');
    assert.deepEqual(await shares(),['main','simple'].map(key=>({id:'e'.repeat(32),key})));
    await page.click('#focus');
    assert(!await page.isVisible('#sharePdf'));
    assert.deepEqual(errors,[]);
  }finally{await page.close();}
};
