const assert = require('node:assert/strict');

module.exports = async (browser, url) => {
  const page = await browser.newPage({offline:true, viewport:{width:430,height:839}});
  page.setDefaultTimeout(5000);
  try {
    await page.addInitScript(() => {
      window.activations = 0;
      window.webkit = {messageHandlers:{
        songs:{postMessage(){}},
        scalePlayback:{postMessage(){window.activations++;}}
      }};
    });
    await page.addInitScript(()=>localStorage.setItem('guitar.firstMinute','done'));
    await page.goto(url);
    await page.evaluate(() => {
      const fetchOriginal = window.fetch;
      window.fetch = (url,...args) => String(url).includes('/loops/')
        ? Promise.resolve(new Response(new Uint8Array(1))) : fetchOriginal(url,...args);
      practiceGo('/scale-practice.html');
    });
    const frame = page.frameLocator('iframe[title="scale-practice"]');
    await frame.locator('#alongMode').click();
    await frame.locator('#play').evaluate(() => {
      // Exercise real audio nodes without requiring the bundled MP3s.
      AudioContext.prototype.decodeAudioData = async function(){
        return this.createBuffer(1, this.sampleRate * 2, this.sampleRate);
      };
      window.starts = [];
      const start = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function(...args){
        starts.push(this.context);
        return start.apply(this,args);
      };
    });
    const play = frame.locator('#play');
    for(let i=1;i<=3;i++){
      await play.click();
      await play.filter({hasText:'Pause'}).waitFor();
      assert.equal(await page.evaluate(()=>activations),i);
      assert.deepEqual(await play.evaluate(()=>starts.map(c=>c.state)),
        [...Array(i-1).fill('closed'),'running']);
      await page.evaluate(()=>{
        invalidateToneAudio();
        pauseScalePlayback();
        invalidateToneAudio();
      });
      assert.match(await play.innerText(),/Start/);
      assert.equal(await play.evaluate(()=>starts.length),i);
    }
    console.log('Passed three Scale Play Along interruption and restart cycles.');
  } finally { await page.close(); }
};
