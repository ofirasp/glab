// Read-only replay of captured song data. No network or library writes.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const folder=process.argv[2];if(!folder)throw Error('Pass the folder containing the captured song and lyric data.');
const read=name=>JSON.parse(fs.readFileSync(path.join(folder,name),'utf8'));
const song=read('song.json'),cues=read('focus-lyrics.json');
async function replay(positions){
 const elements=Object.fromEntries(['stageFocusLyrics','stageNextLyrics'].map(id=>[id,{textContent:'',dataset:{}}]));
 const context={window:{},document:{getElementById:id=>elements[id]},request:url=>Promise.resolve(url.includes('/focus-lyrics')?cues:positions)};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../src/GuitarPracticeLab.Web/wwwroot/chord-focus-lyrics.js'),'utf8'),context);
 const show=(time,key)=>context.window.ChordFocusLyrics.show(time,song,{autoActive:true,position:{key}});
 show(77,'1:31');await Promise.resolve();const first=Object.values(elements).map(e=>e.textContent);
 show(81,'1:33');const second=Object.values(elements).map(e=>e.textContent);
 // Seeking back must give the same pair, not retain a later line.
 show(77,'1:31');assert.deepEqual(Object.values(elements).map(e=>e.textContent),first);
 return {first,second};
}
(async()=>{
 const before=await replay(read('pdf-lyrics.json'));assert.notEqual(before.first[1],before.second[0],'Captured old data reproduces skipped preview');
 const corrected=read('corrected-pdf-lyrics.json'),original=read('pdf-lyrics.json');assert.deepEqual(corrected.map(p=>[p.key,p.page,p.x,p.y,p.lyricKey]),original.map(p=>[p.key,p.page,p.x,p.y,p.lyricKey]),'Chord and PDF positions stay unchanged');
 const after=await replay(corrected);assert.equal(after.first[1],after.second[0],'Preview becomes current at next frame');assert.notEqual(after.first[1],after.second[1],'Next row advances too');
 assert.equal(after.first[0],before.first[0]);assert.equal(after.second[0],before.second[0]);
 console.log('PASS exact 1:17 → 1:21 photo sequence: old data reproduces the skip, corrected data previews the row that becomes current, and seeking back stays consistent.');
})().catch(error=>{console.error(error);process.exitCode=1;});
