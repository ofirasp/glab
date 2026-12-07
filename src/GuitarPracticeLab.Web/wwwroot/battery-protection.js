(()=>{
 'use strict';
 const endpoint='/api/power/protection';
 async function request(method='GET',body,path='',url=endpoint){
  const response=await fetch(url+path,{method,cache:'no-store',signal:AbortSignal.timeout(5000),...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
  const value=await response.json().catch(()=>({}));if(!response.ok)throw Error(value.message||'Could not contact battery protection.');return value;
 }
 const settings=document.createElement('dialog');settings.id='powerSettingsDialog';settings.setAttribute('aria-labelledby','powerSettingsTitle');settings.className='battery-power-dialog power-settings-dialog';
 settings.innerHTML=`<div class="battery-dialog-heading"><h2 id="powerSettingsTitle">Power</h2><button type="button" data-close aria-label="Close Power settings">×</button></div>
 <div class="power-settings-grid"><section class="power-brightness" aria-label="Display brightness"><div class="power-brightness-main"><label class="brightness-label" for="screenBrightness">Brightness <output id="screenBrightnessValue">100%</output></label><input type="range" id="screenBrightness" min="5" max="100" step="1" value="100"><p id="brightnessStatus" role="status">Checking display…</p></div><div class="power-option"><label class="battery-enable"><input type="checkbox" id="dimOnLowBattery"> Dim when battery reaches 20%</label><p>Restores when charging.</p></div><div class="power-dim-amount"><label class="brightness-label" for="dimByPercent">Reduce by <output id="dimByValue">30%</output></label><input type="range" id="dimByPercent" min="1" max="90" step="1" value="30"></div></section><section aria-label="Low battery shutdown"><label class="battery-enable"><input type="checkbox" id="lowBatteryEnabled"> Shut down on low battery</label><div class="battery-threshold"><span id="lowBatteryThresholdLabel">Battery threshold</span><div class="battery-threshold-stepper" role="group" aria-labelledby="lowBatteryThresholdLabel"><output id="lowBatteryThreshold" aria-live="polite" aria-label="Low battery threshold">15%</output><div class="battery-threshold-arrows"><button type="button" data-increase aria-label="Increase battery threshold">↑</button><button type="button" data-decrease aria-label="Decrease battery threshold">↓</button></div></div></div><p>Two-minute shutdown warning.</p></section>
 <section aria-label="Idle shutdown"><div class="power-option"><label class="battery-enable"><input type="checkbox" id="idleShutdownEnabled"> Shut down after no activity</label><p>Playing or using the Pi resets the timer.</p></div><div class="battery-threshold"><span id="idleMinutesLabel">Idle time</span><div class="battery-threshold-stepper" role="group" aria-labelledby="idleMinutesLabel"><output id="idleShutdownMinutes" aria-live="polite" aria-label="Idle shutdown minutes">30 min</output><div class="battery-threshold-arrows"><button type="button" data-idle-increase aria-label="Increase idle minutes">↑</button><button type="button" data-idle-decrease aria-label="Decrease idle minutes">↓</button></div></div></div><label class="idle-power-source">Apply when<select id="idlePowerSource"><option value="battery">On battery only</option><option value="always">Always, including plugged in</option></select></label></section></div>
 <p data-status role="status"></p><div class="battery-dialog-actions"><button type="button" data-save>Save</button></div>`;
 document.body.append(settings);
 const brightness=settings.querySelector('#screenBrightness'),brightnessValue=settings.querySelector('#screenBrightnessValue'),dimEnabled=settings.querySelector('#dimOnLowBattery'),dimBy=settings.querySelector('#dimByPercent'),dimValue=settings.querySelector('#dimByValue'),brightnessStatus=settings.querySelector('#brightnessStatus');let brightnessAvailable=false,brightnessWanted=null,brightnessFlight=null,brightnessTimer=0;
 const enabled=settings.querySelector('#lowBatteryEnabled'),threshold=settings.querySelector('#lowBatteryThreshold'),save=settings.querySelector('[data-save]'),status=settings.querySelector('[data-status]');
 const idleEnabled=settings.querySelector('#idleShutdownEnabled'),idleMinutes=settings.querySelector('#idleShutdownMinutes'),idlePower=settings.querySelector('#idlePowerSource'),idleIncrease=settings.querySelector('[data-idle-increase]'),idleDecrease=settings.querySelector('[data-idle-decrease]');let idleValue=30;
 const increase=settings.querySelector('[data-increase]'),decrease=settings.querySelector('[data-decrease]');let thresholdPercent=15;
 function enableThreshold(){const disabled=!enabled.checked||save.disabled;increase.disabled=disabled||thresholdPercent>=50;decrease.disabled=disabled||thresholdPercent<=5;threshold.textContent=thresholdPercent+'%';enabled.disabled=save.disabled;
  idleEnabled.disabled=save.disabled;const idleDisabled=!idleEnabled.checked||save.disabled;idleIncrease.disabled=idleDisabled||idleValue>=180;idleDecrease.disabled=idleDisabled||idleValue<=5;idlePower.disabled=idleDisabled;idleMinutes.textContent=idleValue+' min';brightness.disabled=save.disabled||!brightnessAvailable;dimEnabled.disabled=save.disabled||!brightnessAvailable;dimBy.disabled=save.disabled||!brightnessAvailable||!dimEnabled.checked;brightnessValue.textContent=brightness.value+'%';dimValue.textContent=dimBy.value+'%';}
 function showBrightness(value){brightnessAvailable=Boolean(value?.available);brightnessStatus.textContent=value?.available?(value.dimmed?'Battery dimming · '+value.percent+'% now':'Applies immediately.'):(value?.error||'Backlight control is unavailable.');}
 async function applyBrightness(){clearTimeout(brightnessTimer);if(brightnessFlight){await brightnessFlight;return applyBrightness();}if(brightnessWanted===null)return;
  const percent=brightnessWanted;brightnessWanted=null;brightnessFlight=(async()=>{const value=await request('PUT',{percent},'','/api/power/brightness');showBrightness(value);if(!value.available)throw Error(value.error||'Could not adjust brightness.');})();
  try{await brightnessFlight;}finally{brightnessFlight=null;enableThreshold();}
  if(brightnessWanted!==null)await applyBrightness();
 }
 brightness.oninput=()=>{brightnessValue.textContent=brightness.value+'%';brightnessWanted=Number(brightness.value);clearTimeout(brightnessTimer);brightnessTimer=setTimeout(()=>void applyBrightness().catch(error=>{status.textContent=error.message;}),250);};
 brightness.onchange=()=>void applyBrightness().catch(error=>{status.textContent=error.message;});
 dimEnabled.onchange=enableThreshold;dimBy.oninput=()=>{dimValue.textContent=dimBy.value+'%';};
 idleEnabled.onchange=enableThreshold;idleIncrease.onclick=()=>{idleValue=Math.min(180,idleValue+1);enableThreshold();};idleDecrease.onclick=()=>{idleValue=Math.max(5,idleValue-1);enableThreshold();};
 increase.onclick=()=>{thresholdPercent=Math.min(50,thresholdPercent+1);enableThreshold();};
 decrease.onclick=()=>{thresholdPercent=Math.max(5,thresholdPercent-1);enableThreshold();};
 enabled.onchange=enableThreshold;settings.querySelector('[data-close]').onclick=()=>settings.close();
 async function openSettings(){
  if(!settings.open)settings.showModal();save.disabled=true;enableThreshold();status.textContent='Loading…';
  try{await applyBrightness();const value=await request();brightness.value=value.brightnessPercent??100;dimEnabled.checked=Boolean(value.dimOnLowBattery);dimBy.value=value.dimByPercent??30;showBrightness(value.brightness);enabled.checked=value.enabled;thresholdPercent=value.thresholdPercent;idleEnabled.checked=Boolean(value.idleShutdownEnabled);idleValue=value.idleMinutes??30;idlePower.value=value.idleOnBatteryOnly===false?'always':'battery';status.textContent='';save.disabled=false;enableThreshold();}
  catch(error){status.textContent=error.message;}
 }
 document.getElementById('openPowerSettings')?.addEventListener('click',()=>{document.getElementById('settingsDialog')?.close();void openSettings();});
 document.addEventListener('guitar-open-power-settings',()=>void openSettings());
 save.onclick=async()=>{
  save.disabled=true;enableThreshold();status.textContent='Saving…';
  try{await applyBrightness();await request('PUT',{brightnessPercent:Number(brightness.value),dimOnLowBattery:dimEnabled.checked,dimByPercent:Number(dimBy.value),enabled:enabled.checked,thresholdPercent,idleShutdownEnabled:idleEnabled.checked,idleMinutes:idleValue,idleOnBatteryOnly:idlePower.value==='battery'});settings.close();}
  catch(error){status.textContent=error.message;}finally{save.disabled=false;enableThreshold();}
 };
 // User events and actual playback reset idle time; polling and animations do not.
 let lastActivity=0,generatedPlayback=false;
 function activity(){if(Date.now()-lastActivity<2000)return;lastActivity=Date.now();void request('POST',null,'/activity').catch(()=>{});}
 for(const event of ['pointerdown','pointermove','keydown','wheel'])document.addEventListener(event,activity,{capture:true,passive:true});
 document.addEventListener('guitar-generated-playback',event=>{generatedPlayback=Boolean(event.detail?.active);activity();});
 for(const event of ['play','pause','ended'])document.addEventListener(event,activity,true);
 setInterval(()=>{if(generatedPlayback||[...document.querySelectorAll('audio,video')].some(media=>!media.paused&&!media.ended&&!media.error))activity();},5000);
 // The outer kiosk window owns warnings, including when its screen saver is up.
 if(window.parent!==window&&window.parent.document.getElementById('practiceFrame')===window.frameElement)return;
 const warning=document.createElement('dialog');warning.id='lowBatteryDialog';warning.className='battery-power-dialog';warning.setAttribute('aria-labelledby','lowBatteryTitle');warning.setAttribute('aria-describedby','lowBatteryMessage');
 warning.innerHTML='<h2 id="lowBatteryTitle">Low battery</h2><p id="lowBatteryMessage"></p><output class="battery-countdown" role="timer" aria-label="Time until shutdown">2:00</output><p data-warning-status role="status">Connect the charger to keep playing.</p><div class="battery-dialog-actions"><button type="button" data-cancel>Cancel shutdown</button></div>';
 document.body.append(warning);let state=null,flight=false,connected=true;
 const cancel=warning.querySelector('[data-cancel]'),message=warning.querySelector('[data-warning-status]');
 warning.addEventListener('cancel',event=>{event.preventDefault();cancel.click();});
 cancel.onclick=async()=>{
  cancel.disabled=true;
  try{state=await request('POST',null,'/cancel'+(state?.shutdownAt?'':'?reason=idle'));render();}
  catch(error){message.textContent=error.message;}finally{cancel.disabled=Boolean(state?.shutdownAt?state.shuttingDown:state?.idle?.shuttingDown);}
 };
 function render(){
  const battery=Boolean(state?.shutdownAt),current=battery?state:state?.idle;
  if(!current?.shutdownAt){if(warning.open)warning.close();return;}
  if(!warning.open)warning.showModal();
  const seconds=Math.max(0,Math.ceil((new Date(current.shutdownAt).getTime()-Date.now())/1000));
  warning.querySelector('output').textContent=Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
  document.getElementById('lowBatteryTitle').textContent=battery?'Low battery':'Idle shutdown';
  document.getElementById('lowBatteryMessage').textContent=battery?'Battery is at or below '+state.thresholdPercent+'%. The Pi will shut down automatically.':'The Pi will shut down after '+state.idleMinutes+' minutes without interaction or playback.';
  cancel.disabled=current.shuttingDown;
  message.textContent=current.error?'Shutdown failed: '+current.error:current.shuttingDown?'Shutting down…':!connected?'Connection lost. The Pi manages the shutdown countdown.':battery?'Connect the charger to keep playing.':'Touch the screen or start playback to stay on.';
 }
 async function refresh(){
  if(flight)return;flight=true;
  try{state=await request();connected=true;render();}catch{connected=false;render();}finally{flight=false;}
 }
 void refresh();setInterval(refresh,3000);setInterval(render,1000);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refresh();});
})();
