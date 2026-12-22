// Injected inside the shared scale controller by pack-practice.py.
const bandSeconds=32*4*60/96;
let bandNode=null, bandOffset=0, bandStart=0, bandBuffer=null, bandPath='';
let bandRate=1,tempoTimer,revision=0,rendered=null,renderedBpm=0;
function bandBpm(){return Number(el('bpm').value)||96;}
function changeBandTempo(){
 if(!bandNode)return;
 const id=++revision;
 clearTimeout(tempoTimer);
 tempoTimer=setTimeout(async()=>{
  try{await cueBand(generation,id);}
  catch(error){if(id===revision)message('Tempo unavailable: '+error.message);}
 },140);
}
function bandMode(){return scale.type==='major'?'major':'minor';}
function bandInfo(){return S.names[scale.root]+' '+bandMode()+' · Guitar, bass & drums · '+bandBpm()+' BPM';}
function stopBand(){
 revision++;
 clearTimeout(tempoTimer);
 detachBand();
}
function detachBand(){
 if(!bandNode)return;
 bandOffset=(bandOffset+Math.max(0,bandNode.context.currentTime-bandStart)*bandRate)%bandSeconds;
 bandNode.onended=null;
 bandNode.stop();
 bandNode.disconnect();
 bandNode=null;
}
async function playBand(token){
 const path='loops/'+bandMode()+'-'+scale.root+'.mp3';
 if(path!==bandPath||!bandBuffer){
  rendered=bandBuffer=null;
  bandOffset=0;
  // The practice iframe intercepts fetch for Pi APIs. Read from the app's web root.
  const response=await parent.fetch(new URL(path,parent.document.baseURI).href);
  if(!response.ok)throw Error('Missing backing track.');
  const data=await response.arrayBuffer();
  if(token!==generation)return;
  const decoded=await context.decodeAudioData(data);
  if(token!==generation)return;
  // MP3 reconstruction can reintroduce a small step even after mastering.
  // Taper one millisecond inside the playable interval on each channel.
  const [start,end]=bandBounds(decoded);
  const frames=Math.round(decoded.sampleRate*.001);
  for(let c=0;c<decoded.numberOfChannels;c++){
   const samples=decoded.getChannelData(c);
   for(let i=0;i<frames;i++){
    samples[start+i]*=i/frames;
    samples[end-1-i]*=i/frames;
   }
  }
  bandBuffer=decoded;
  bandPath=path;
 }
 await cueBand(token,++revision);
}
async function cueBand(token,id){
 const bpm=bandBpm(),cancelled=()=>id!==revision||token!==generation;
 if(!rendered||renderedBpm!==bpm){
  rendered=null;
  const result=await stretchBand(bandBuffer,bpm,cancelled);
  if(cancelled())return;
  rendered=result;
  renderedBpm=bpm;
 }
 const [start,end]=bpm===96?bandBounds(bandBuffer):[0,rendered.length];
 detachBand();
 bandRate=bpm/96;
 const first=start/bandBuffer.sampleRate;
 const node=context.createBufferSource();
 node.buffer=rendered;
 node.loopStart=first;
 node.loopEnd=end/bandBuffer.sampleRate;
 node.loop=el('loopTrack').checked;
 node.connect(master);
 node.onended=()=>{
  if(node!==bandNode)return;
  node.disconnect();
  bandNode=null;
  bandOffset=0;
  stop('Track finished.');
 };
 bandStart=context.currentTime;
 node.start(bandStart,first+bandOffset/bandRate);
 bandNode=node;
 running=true;
 message(bandInfo());
}

// Some decoders retain the MP3 encoder and decoder delay.
function bandBounds(buffer){
 const length=Math.round(bandSeconds*buffer.sampleRate);
 const delay=Math.round(1105*buffer.sampleRate/44100);
 const start=buffer.length>=length+delay?delay:0;
 return [start,Math.min(buffer.length,start+length)];
}
