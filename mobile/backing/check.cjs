// Run with node check.cjs after rendering. Requires ffmpeg and ffprobe.
const fs=require('node:fs'), vm=require('node:vm'), assert=require('node:assert/strict');
const run=require('node:child_process').execFileSync;
const path=require('node:path');
const root=path.resolve(__dirname,'../App/Resources/Raw/wwwroot');
const player=fs.readFileSync(path.join(__dirname,'stretch.js'),'utf8')+fs.readFileSync(path.join(__dirname,'player.js'),'utf8');
async function check(type,key){
 const name=(type==='major'?'major':'minor')+'-'+key+'.mp3';
 const file=path.join(root,'loops',name);
 assert.equal(Number(run('ffprobe',['-v','error','-select_streams','a','-show_entries','stream=bit_rate','-of','csv=p=0',file])),192000);
 const raw=run('ffmpeg',['-v','error','-i',file,'-f','f32le','-'],{maxBuffer:32000000});
 const length=44100*80;
 assert.equal(raw.length,length*8);
 const pcm=new Float32Array(raw.buffer,raw.byteOffset,length*2);
 const channels=[0,1].map(c=>{
  const samples=new Float32Array(length);
  for(let i=0;i<length;i++)samples[i]=pcm[2*i+c];
  return samples;
 });
 const node={connect(){},start(){}};
 await vm.runInNewContext(player+'\nplayBand(1)',{
  scale:{type,root:key},generation:1,running:false,master:{},S:{names:[]},message(){},
  URL,el:()=>({checked:true}),parent:{document:{baseURI:'app://host/index.html'},fetch(url){
   assert.equal(url,'app://host/loops/'+name);
   return {ok:true,arrayBuffer:()=>raw};
  }},
  context:{currentTime:0,createBufferSource:()=>node,decodeAudioData:()=>({
   length,sampleRate:44100,numberOfChannels:2,getChannelData:c=>channels[c]
  })}
 });
 assert(node.loop);
 assert.equal(node.loopEnd-node.loopStart,80);
 for(const samples of channels){
  assert.equal(Math.abs(samples[0]-samples[length-1]),0);
  assert(samples.some(x=>Math.abs(x)>.05));
 }
}
(async()=>{
 for(const type of ['major','minorPentatonic'])for(let key=0;key<12;key++)await check(type,key);
 console.log('24 tracks passed key selection, bitrate, duration and playback seam checks.');
})();

// A fixed A4 should stay at 440 Hz even as the length changes.
(async()=>{
 const sampleRate=44100;
 function buffer(count,length){
  const channels=Array.from({length:count},()=>new Float32Array(length));
  return {numberOfChannels:count,length,sampleRate,getChannelData:c=>channels[c]};
 }
 const input=buffer(1,2*sampleRate);
 const wave=input.getChannelData(0);
 for(let i=0;i<wave.length;i++)wave[i]=Math.sin(2*Math.PI*440*i/sampleRate);
 const stretch=vm.runInNewContext(fs.readFileSync(path.join(__dirname,'stretch.js'),'utf8')+';stretchBand',{
  context:{createBuffer:buffer},setTimeout,bandBounds:b=>[0,b.length]
 });
 for(const bpm of [40,75,96,120,160]){
  const data=(await stretch(input,bpm,()=>false)).getChannelData(0);
  assert.equal(data.length,Math.round(wave.length*96/bpm));
  let cycles=0;
  for(let i=1;i<data.length;i++)if(data[i]>0&&data[i-1]<=0)cycles++;
  assert(Math.abs(cycles*sampleRate/data.length-440)<2);
 }
 console.log('Tempo duration and pitch checks passed.');
})();
