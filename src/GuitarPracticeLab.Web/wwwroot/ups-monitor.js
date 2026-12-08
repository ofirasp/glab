(()=>{
 'use strict';
 const header=document.querySelector('main>header,body>header,.changeshead,body.audio-settings-page .dialoghead');if(!header)return;
 const badge=document.createElement('button');badge.id='upsBadge';badge.className='ups-badge';badge.type='button';badge.hidden=true;badge.setAttribute('aria-haspopup','dialog');
 badge.innerHTML='<span class="ups-gauge" role="progressbar" aria-label="Estimated battery charge" aria-valuemin="0" aria-valuemax="100"><span class="ups-track"><span class="ups-fill"></span></span><span class="ups-number"></span><svg class="ups-bolt" viewBox="0 0 12 16" aria-hidden="true"><path d="M7 1 1 9h5l-1 6 6-9H6z"/></svg></span>';
 header.append(badge);header.classList.add('ups-header');
 const dialog=document.createElement('dialog');dialog.id='upsDialog';dialog.setAttribute('aria-labelledby','upsHeading');
 dialog.innerHTML='<div class="ups-heading"><h2 id="upsHeading">Battery monitoring</h2><button type="button" aria-label="Close battery monitoring">×</button></div><strong id="upsState"></strong><dl><dt>Charge estimate</dt><dd id="upsPercent">—</dd><dt>Battery voltage</dt><dd id="upsVoltage">—</dd><dt>Battery current</dt><dd id="upsCurrent">—</dd><dt>Battery power</dt><dd id="upsPower">—</dd></dl><p class="ups-note">Charge is estimated from pack voltage. Charging and load affect the estimate.</p><small id="upsUpdated"></small>';
 const power=document.createElement('button');power.type='button';power.className='ups-power-settings';power.textContent='Power settings';power.onclick=()=>{dialog.close();document.dispatchEvent(new Event('guitar-open-power-settings'));};dialog.append(power);
 document.body.append(dialog);const get=id=>dialog.querySelector('#'+id),labels={charging:'Charging',discharging:'On battery',idle:'Battery idle'};let seen=false,flight=false;
 badge.onclick=()=>{if(!dialog.open)dialog.showModal();};dialog.querySelector('button').onclick=()=>dialog.close();
 function render(value){
  if(value.available)seen=true;badge.hidden=!seen;
  const valid=value.available&&Number.isFinite(value.voltage)&&Number.isFinite(value.current)&&Number.isFinite(value.power)&&Number.isFinite(value.estimatedPercent);
  const displayState=valid?(value.displayState||value.state):'unavailable';
  const label=valid?(labels[displayState]||'Battery monitoring'):'Monitoring unavailable';
  const percent=valid?Math.round(Math.min(100,Math.max(0,Number.isFinite(value.displayPercent)?value.displayPercent:value.estimatedPercent))):null;
  badge.dataset.state=displayState;badge.classList.toggle('ups-low',valid&&value.estimatedPercent<=20);badge.querySelector('.ups-number').textContent=valid?String(percent):'?';badge.querySelector('.ups-fill').style.width=valid?percent+'%':'0';
  const gauge=badge.querySelector('.ups-gauge');if(valid)gauge.setAttribute('aria-valuenow',String(percent));else gauge.removeAttribute('aria-valuenow');
  const title=valid?`${label} · approximately ${percent}% · ${value.voltage.toFixed(2)} V`:'UPS monitoring unavailable';badge.title=title;badge.setAttribute('aria-label',title);
  get('upsState').textContent=label;get('upsPercent').textContent=valid?'≈'+percent+'%':'—';get('upsVoltage').textContent=valid?value.voltage.toFixed(2)+' V':'—';get('upsCurrent').textContent=valid?Math.abs(value.current).toFixed(2)+' A'+(value.state==='charging'?' into battery':value.state==='discharging'?' from battery':''):'—';get('upsPower').textContent=valid?value.power.toFixed(2)+' W':'—';
  dialog.querySelector('.ups-note').textContent=value.fullChargeCalibrated?'Approximate charge, calibrated to this setup’s measured full-charge reference. Voltage and current are live readings.':value.loadCompensated?'Approximate charge, corrected for measured load. Voltage and current are live readings.':'Charge is estimated from pack voltage. Charging and load affect the estimate.';
  get('upsUpdated').textContent=valid?'Updated '+new Date(value.sampledAt).toLocaleTimeString():value.message||'Check the UPS connection. Retrying automatically.';
 }
 async function refresh(){if(flight||document.hidden)return;flight=true;try{const response=await fetch('/api/power/ups',{cache:'no-store',signal:AbortSignal.timeout(4500)});if(!response.ok)throw Error();render(await response.json());}catch{if(seen)render({available:false,message:'Connection lost. Retrying automatically.'});}finally{flight=false;}}
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refresh();});void refresh();setInterval(refresh,5000);
})();
