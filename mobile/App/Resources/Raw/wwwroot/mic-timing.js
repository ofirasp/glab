window.mobileTiming=(()=>{
  const dialog=$('micTiming'),pulse=$('timingPulse'),dots=$('timingDots');
  const timing=GuitarTimingAdjustment;
  let key='local',draft=0,run,context,waiting=false;
  const say=text=>$('timingStatus').textContent=text;
  const send=action=>window.webkit?.messageHandlers?.songs?.postMessage(JSON.stringify({action}));
  const display=()=>{$('timingValue').textContent=(draft>0?'+':'')+draft+' ms';};
  function controls(){
    for(const id of ['timingMinus','timingPlus','timingSpeed','timingApply','timingReset'])
      $(id).disabled=!!run||waiting;
    $('timingStart').disabled=waiting||!!run?.demo;
    $('timingDemo').disabled=waiting||!!run&&!run.demo;
    $('timingStart').textContent=run&&!run.demo?'Stop':'Start calibration';
    $('timingDemo').textContent=run?.demo?'Stop pulse':'Hear pulse';
  }
  function stop(message){
    const previous=run;run=null;
    if(previous){
      previous.controller.abort();
      previous.timers.forEach(clearTimeout);
      previous.tones.forEach(o=>o.stop());
      send('timingClose');
    }
    pulse.className='';pulse.textContent='♪';
    if(message)say(message);
    controls();
  }
  function route(data){
    waiting=false;
    if(!data){
      if(dialog.open){stop('Microphone unavailable. Close settings and try again.');$('timingApply').disabled=true;}
      return;
    }
    const changed=data.key!==key;
    key=data.key;
    if(!dialog.open)return;
    if(changed&&run?.started)stop('Audio device changed. Measure again.');
    $('timingDevice').textContent=data.label||'Device microphone';
    if(changed||!run){draft=timing.get(key);display();}
    controls();
  }
  function resetDots(){dots.replaceChildren(...Array.from({length:8},()=>document.createElement('i')));}
  for(const id of ['roomNoise','practiceClicks']){
    const input=$(id),key='practice.'+id;
    const saved=localStorage.getItem(key);
    if([...input.options].some(o=>o.value===saved))input.value=saved;
    input.onchange=()=>localStorage.setItem(key,input.value);
  }
  window.practiceAudio={
    get threshold(){return Number($('roomNoise').value);},
    get clicks(){return $('practiceClicks').value==='on';}
  };
  $('timingSettings').onclick=()=>$('globalSettings').showModal();
  $('settingsExit').onclick=()=>$('globalSettings').close();
  $('metroSettings').append($('timingSettings').querySelector('svg').cloneNode(true));
  $('metroSettings').onclick=()=>$('metroPrefs').showModal();
  $('metroExit').onclick=()=>$('metroPrefs').close();
  $('openAudio').onclick=()=>$('audioSettings').showModal();
  $('audioExit').onclick=()=>$('audioSettings').close();
  $('openCalibration').onclick=()=>{
    dialog.showModal();resetDots();
    draft=timing.get(key);display();
    say('Adjusts Chord Match and Change After a Bar.');
    waiting=!!window.webkit?.messageHandlers?.songs;
    controls();send('timingRoute');
  };
  $('openPrivacy').onclick=()=>{stop();$('privacyDialog').showModal();};
  $('timingExit').onclick=()=>dialog.close();
  dialog.onclose=()=>{stop();send('timingClose');};
  document.addEventListener('visibilitychange',()=>{
    if(dialog.open&&document.hidden)stop('Paused. Start again when ready.');
  });
  window.addEventListener('pagehide',()=>stop());
  for(const [name,step] of [['timingMinus',-10],['timingPlus',10],['timingReset',0]]){
    $(name).onclick=()=>{
      draft=step?timing.limit(draft+step):0;display();
      say('Apply correction to save this setting.');
    };
  }
  $('timingApply').onclick=()=>{
    try{timing.save(key,draft);say('Saved for this audio setup on this device.');}
    catch{say('Could not save the correction.');}
  };
  function schedule(job){
    job.started=true;
    const plan=timing.schedule(context.currentTime+.9,$('timingSpeed').value);
    job.pulses=plan.strums;
    const later=(fn,t)=>job.timers.push(setTimeout(()=>{if(run===job)fn();},Math.max(0,(t-context.currentTime)*1000)));
    const beats=job.demo?plan.countIn:plan.countIn.concat(plan.strums);
    beats.forEach((t,i)=>{
      const osc=context.createOscillator(),gain=context.createGain();
      osc.frequency.value=2400;
      gain.gain.setValueAtTime(.0001,t);gain.gain.exponentialRampToValueAtTime(.07,t+.004);
      gain.gain.exponentialRampToValueAtTime(.0001,t+.045);
      osc.connect(gain).connect(context.destination);osc.start(t);osc.stop(t+.05);
      job.tones.push(osc);
      later(()=>{
        pulse.textContent=job.demo?i+1:i<4?4-i:'STRUM';
        pulse.className='flash';
        if(i>=4){say('Strum '+(i-3)+' of 8');dots.children[i-4].classList.add('beat');}
      },t);
      later(()=>pulse.className='',t+.22);
    });
    later(()=>{
      if(job.demo)return stop('Preview complete. Start calibration when ready.');
      const result=timing.estimate(job.hits,job.pulses);
      stop();
      if(result.error)return say(result.error);
      draft=result.milliseconds;display();pulse.textContent='✓';
      say(result.count+' of 8 measured. Apply correction to save.');
    },beats.at(-1)+.6);
  }
  async function start(demo){
    if(run)return stop('Stopped. Saved timing is unchanged.');
    const job=run={demo,controller:new AbortController(),timers:[],tones:[],hits:[]};
    resetDots();controls();say(demo?'Listen to four beats.':'Connecting microphone…');
    try{
      context=window.toneContext(context);await context.resume();
      if(run!==job)return;
      if(demo)return schedule(job);
      const detector=new GuitarStrumTiming.Detector();
      const watchdog=setTimeout(()=>{if(run===job)stop('No microphone audio. Check access and retry.');},15000);
      job.timers.push(watchdog);
      await calibrationStream(job.controller.signal,s=>{
        if(run!==job||!s.startsWith('pcm:'))return;
        const bytes=GuitarStrumTiming.decode(s.slice(4));
        if(!job.started){
          clearTimeout(watchdog);
          job.anchor=context.currentTime-bytes.length/32000;
          schedule(job);say('Wait for STRUM.');
          detector.acceptAfter=job.pulses[0]-job.anchor-.34;
        }
        for(const onset of detector.process(bytes)){
          const t=job.anchor+onset;
          job.hits.push(t);
          const i=job.pulses.findIndex(p=>Math.abs(p-t)<.34);
          if(i>=0)dots.children[i].classList.add('heard');
        }
      });
    }catch(e){if(run===job)stop(e.message);}
  }
  $('timingStart').onclick=()=>start(false);
  $('timingDemo').onclick=()=>start(true);
  return {route,seconds:()=>timing.get(key)/1000};
})();
