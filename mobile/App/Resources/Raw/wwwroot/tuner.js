// Mobile host for the same neck and live tuning controller used in practice.html.
const $ = id => document.getElementById(id);
let currentPage = 'home', ignoreToneUntil = 0;
const names=['E2','A2','D3','G3','B3','E4'];
const freqs=[82.4069,110,146.8324,195.9977,246.9417,329.6276];
let selected=0,ctx,toneOsc,toneGain,toneTimer;


async function audio(){
  ctx=window.toneContext(ctx);
  await ctx.resume();
}
function sound(freq,start,duration,volume,type='sine',hold=0){
  const o=ctx.createOscillator(),g=ctx.createGain();
  o.type=type;
  o.frequency.value=freq;
  g.gain.setValueAtTime(0,start);
  g.gain.linearRampToValueAtTime(volume,start+.005);
  if(hold>0)g.gain.setValueAtTime(volume,start+Math.min(hold,duration-.01));
  g.gain.exponentialRampToValueAtTime(.001,start+duration);
  o.connect(g).connect(ctx.destination);
  o.start(start);o.stop(start+duration+.02);
}
function stopTone(){
  clearTimeout(toneTimer);
  if(toneOsc){
    const o=toneOsc;
    toneGain.gain.setTargetAtTime(0,ctx.currentTime,.015);
    o.stop(ctx.currentTime+.1);
    toneOsc=null;
    ignoreToneUntil=performance.now()+400;
  }
  $('tone').textContent='Play tone';
}
function update(){
  $('note').textContent=names[selected];
  $('freq').textContent=freqs[selected].toFixed(2)+' Hz · reference';
  $('needle').style.left='50%';
  $('tuning').textContent='Pluck one string at a time';
  [...$('strings').children].forEach((b,i)=>b.classList.toggle('active',i===selected));
}
names.forEach((name,i)=>{
  const b=document.createElement('button');b.textContent=name;
  b.style.setProperty('--string-weight',i<3?'2px':'1px');
  b.onclick=()=>{stopTone();selected=i;update();document.dispatchEvent(new Event('guitar-tuner-string'));};
  $('strings').append(b);
});
$('tone').onclick=async()=>{
  try{
    if(toneOsc){stopTone();return}
    await audio();
    if ($('tuner').hidden) return;
    toneOsc=ctx.createOscillator();toneGain=ctx.createGain();
    toneOsc.frequency.value=freqs[selected];
    toneGain.gain.setValueAtTime(0,ctx.currentTime);
    toneGain.gain.linearRampToValueAtTime(.08,ctx.currentTime+.03);
    toneOsc.connect(toneGain).connect(ctx.destination);toneOsc.start();
    $('tone').textContent='Stop tone';toneTimer=setTimeout(stopTone,4000);
  }catch(e){$('status').textContent='Audio error: '+e.message}
};

const mapScreen = document.querySelector('main');
function setListening(on) {
    currentPage = on ? 'tuner' : 'paused';
}
$('tunerSettings').onclick=()=>{
    $('tuner').classList.add('settings-open');
    $('tuner').querySelector('h1').textContent='Tuning & sound';
};
$('tunerTuning').addEventListener('change',()=>{
    $('tunerSettingsName').textContent=$('tunerTuning').selectedOptions[0]?.textContent||'Tuning';
});
let returnFromTuner = 'map';
$('tunerTab').onclick = () => {
    returnFromTuner = currentPage;
    $('homeMenu').hidden = true;
    if (micSwitch.checked) {
        micSwitch.checked = false;
        micSwitch.dispatchEvent(new Event('change'));
    }
    mapScreen.hidden = true;
    $('tuner').hidden = false;
    $('tuner').classList.remove('settings-open');
    $('tuner').querySelector('h1').textContent='Guitar tuner';
    setListening(true);
    document.dispatchEvent(new Event('guitar-page-change'));
};
$('tunerExit').onclick=()=>$('backToMap').click();
$('backToMap').onclick = () => {
    if($('tuner').classList.contains('settings-open')){
        stopTone();$('tuner').classList.remove('settings-open');
        $('tuner').querySelector('h1').textContent='Guitar tuner';return;
    }
    stopTone();
    currentPage = returnFromTuner;
    document.dispatchEvent(new Event('guitar-page-change'));
    $('tuner').hidden = true;
    if (currentPage === 'home') showHome();
    else { mapScreen.hidden = false; fitBoard(); }
};
document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopTone();
});
