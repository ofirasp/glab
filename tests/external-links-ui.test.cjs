const {chromium}=require('playwright'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../src/GuitarPracticeLab.Web/wwwroot');const opened=[];let fail=false;
const server=http.createServer(async(req,res)=>{
 const p=new URL(req.url,'http://local').pathname;const json=value=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify(value));};
 if(p==='/api/lessons/browser/open'){let body='';for await(const chunk of req)body+=chunk;opened.push(JSON.parse(body).url);if(fail)res.statusCode=503;return json(fail?{message:'Restart the Pi to enable browsing.'}:{opening:true});}
 if(p==='/fixture')return res.end('<html><head><script src="/external-links.js" defer></script></head><body><a id="external" href="https://www.leedsth.nhs.uk/patients/resources/elbow-exercises/" target="_blank">Exercise source</a><a id="self" href="https://example.com/lesson">External same tab</a><a id="internal" href="/fixture?internal=yes">Internal view</a></body></html>');
 if(p.startsWith('/api/'))return json(p==='/api/song-library'||p==='/api/lessons'?[]:{});
 const file=path.resolve(root,'.'+p);if(!file.startsWith(root+path.sep)||!fs.existsSync(file)){res.statusCode=404;return res.end();}res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html');res.end(fs.readFileSync(file));
});
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch({headless:true,executablePath:process.env.GPL_TEST_CHROME});try{
 const base=`http://127.0.0.1:${server.address().port}`,context=await browser.newContext({viewport:{width:800,height:480},hasTouch:true,userAgent:'Mozilla/5.0 (X11; Linux aarch64) AppleWebKit/537.36 Chrome/142.0.0.0 Safari/537.36'}),page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));let popups=0;page.on('popup',()=>popups++);
 await page.goto(base+'/fixture');await page.locator('#external').click();await page.waitForTimeout(150);assert.equal(opened.length,1);assert.ok(opened[0].includes('/elbow-exercises/'));assert.equal(page.url(),base+'/fixture');assert.equal(popups,0,'No new fullscreen kiosk tab');
 await page.locator('#self').click();await page.waitForTimeout(150);assert.equal(opened.length,2);assert.equal(page.url(),base+'/fixture');
 await page.evaluate(()=>window.open('https://example.com/video','_blank'));await page.waitForTimeout(150);assert.equal(opened.length,3);assert.equal(popups,0);
 await page.locator('#internal').click();assert.ok(page.url().endsWith('?internal=yes'));
 fail=true;await page.locator('#external').click();await page.waitForSelector('#externalLinkStatus[open]');assert.match(await page.locator('#externalLinkStatus').textContent(),/Restart the Pi/);await page.locator('#externalLinkStatus button').click();fail=false;
 await page.goto(base+'/warmup-fitness.html');const url=await page.locator('#source').getAttribute('href');const count=opened.length;await page.locator('#source').click();await page.waitForTimeout(200);assert.equal(opened.length,count+1);assert.equal(opened.at(-1),url);assert.equal(page.url(),base+'/warmup-fitness.html');assert.equal(popups,0);
 for(const file of fs.readdirSync(root).filter(n=>n.endsWith('.html')))assert.ok(fs.readFileSync(path.join(root,file),'utf8').includes('external-links.js'),file+' has shared external-link routing');
 assert.deepEqual(errors,[]);console.log('PASS Linux kiosk links and window.open route to separate browser, internal links stay internal, failed opens have touch close, actual warmup source is protected, and all app views load routing. No external site opened.');
}finally{await browser.close();server.close();}})().catch(error=>{console.error(error);server.close();process.exitCode=1;});
