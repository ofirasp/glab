(()=>{'use strict';
 const dialog=document.getElementById('timingCalibrationDialog'),body=dialog?.querySelector('.dialogbody');if(!body)return;
 const info=document.createElement('button');info.id='audioSettingsInfo';info.type='button';info.title='Audio settings guidance';info.setAttribute('aria-label','Audio settings guidance');info.setAttribute('aria-haspopup','dialog');info.innerHTML='<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><circle cx="12" cy="7" r=".7" fill="currentColor" stroke="none"/></svg>';
 dialog.querySelector('.dialoghead').insertBefore(info,document.getElementById('closeTimingCalibration'));
 const guidance=document.createElement('dialog');guidance.id='audioSettingsGuidance';guidance.setAttribute('aria-labelledby','audioSettingsGuidanceTitle');guidance.innerHTML='<div class="dialoghead"><h2 id="audioSettingsGuidanceTitle">Audio settings guidance</h2><button type="button" id="closeAudioSettingsGuidance">Close</button></div><div class="audio-settings-guidance-body"><h3>Speaker output</h3><p>Connect a Bluetooth speaker first, then refresh. Select the output and use Test sound to check it. Changing outputs may require recalibrating microphone timing.</p><h3>Microphone timing</h3><p>Hear pulse demonstrates the speed. Start calibration measures eight strums after the four get-ready beats.</p></div>';
 const notes=guidance.querySelector('.audio-settings-guidance-body');for(const note of body.querySelectorAll(':scope > .hint'))notes.append(note);
 const adjustmentHelp=document.createElement('p');adjustmentHelp.textContent='Fine adjustment changes the correction in 10 ms steps. Apply correction saves it for the selected microphone.';notes.append(adjustmentHelp);
 document.body.append(guidance);info.onclick=()=>guidance.showModal();guidance.querySelector('button').onclick=()=>guidance.close();
 guidance.addEventListener('click',event=>{if(event.target!==guidance)return;const r=guidance.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)guidance.close();});
 const microphone=document.createElement('section');microphone.id='microphoneCalibrationSettings';microphone.setAttribute('aria-labelledby','microphoneCalibrationTitle');
 const heading=body.querySelector('h3')||document.createElement('h3');heading.id='microphoneCalibrationTitle';heading.textContent='Microphone timing';microphone.append(heading);
 for(const selector of ['.calibration-options','.calibration-result','.calibration-adjust'])microphone.append(body.querySelector(selector));body.append(microphone);
 const section=document.createElement('section');section.id='piAudioOutputSettings';section.setAttribute('aria-labelledby','piAudioOutputTitle');
 section.innerHTML='<h3 id="piAudioOutputTitle">Speaker output on the Pi</h3><div class="audio-output-controls"><label class="audio-output-choice"><select id="piAudioOutput" aria-label="Pi audio output" disabled><option>Loading…</option></select></label><button id="refreshPiAudioOutputs" type="button" title="Refresh outputs" aria-label="Refresh audio outputs"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5"/><path d="M6.1 7a7 7 0 0 1 11.6-1L20 9M4 15l2.3 3A7 7 0 0 0 18 17"/></svg></button><button id="testPiAudioOutput" type="button" disabled>Test sound</button></div><p id="piAudioOutputStatus" role="status"></p>';
 body.prepend(section);
 const select=section.querySelector('#piAudioOutput'),refresh=section.querySelector('#refreshPiAudioOutputs'),test=section.querySelector('#testPiAudioOutput'),status=section.querySelector('#piAudioOutputStatus');let state=null,busy=false,generation=0;
 function controls(){select.disabled=busy||!state?.outputs?.length;refresh.disabled=busy;test.disabled=busy||!state?.outputs?.some(o=>o.id===select.value);}
 async function request(method='GET',id=null,path=''){
  const response=await fetch('/api/audio/outputs'+path,{method,cache:'no-store',...(id?{headers:{'Content-Type':'application/json'},body:JSON.stringify({id})}:{})});
  const value=await response.json().catch(()=>({}));if(!response.ok)throw Error(value.message||'Could not read audio outputs. Refresh to try again.');return value;
 }
 function render(value){
  state=value;select.replaceChildren();
  if(!Array.isArray(value.outputs)||!value.outputs.length){select.add(new Option('No connected outputs',''));status.textContent=value.message||'Connect a speaker and refresh.';controls();return;}
  if(!value.selected)select.add(new Option('Choose an output…',''));
  for(const output of value.outputs)select.add(new Option(output.name+(output.bluetooth?' · Bluetooth':''),output.id));
  select.value=value.selected||'';const output=value.outputs.find(o=>o.id===value.selected);
  status.textContent=output?'Using '+output.name+(output.muted?' · muted':'')+'.':'Choose where the Pi should play sound.';controls();
 }
 async function load(){const ticket=++generation;busy=true;controls();status.textContent='Reading the Pi’s audio outputs…';try{const value=await request();if(ticket===generation)render(value);}catch(error){if(ticket===generation){state=null;select.replaceChildren(new Option('Audio outputs unavailable',''));status.textContent=error.message;}}finally{if(ticket===generation){busy=false;controls();}}}
 select.onchange=async()=>{if(busy||!select.value)return;const chosen=select.value;busy=true;controls();status.textContent='Switching audio output…';document.dispatchEvent(new Event('pi-audio-output-changing'));try{render(await request('PUT',chosen));}catch(error){if(state)select.value=state.selected||'';status.textContent=error.message;}finally{busy=false;controls();}};
 refresh.onclick=load;
 test.onclick=async()=>{if(busy||!select.value)return;document.dispatchEvent(new Event('pi-audio-output-changing'));busy=true;controls();status.textContent='Playing a short test sound on the Pi…';try{const result=await request('POST',select.value,'/test');status.textContent=result.message||'Test sound played.';}catch(error){status.textContent=error.message;}finally{busy=false;controls();}};
 new MutationObserver(()=>{if(dialog.open&&!busy)void load();}).observe(dialog,{attributes:true,attributeFilter:['open']});if(dialog.open)void load();
 window.PiAudioOutputSettings={refresh:load};
})();
