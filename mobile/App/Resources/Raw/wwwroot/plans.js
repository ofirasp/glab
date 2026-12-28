function GuitarPlans(send) {
  const $=id=>document.getElementById(id), box=$('plans');
  let state={},selected='yearly',resume=null,waiting=false,count=0,reason="";
  const active=()=>['yearly','monthly'].includes(state.active);
  const periods=['monthly','yearly'];
  const practiceReasons={
    progress:'Unlock full practice history, progress charts and personalized practice plans.',
    lockedSong:'Free includes two active personal songs. Remove an active song to choose another, or upgrade to unlock all your songs.',
    lockedRoutine:'Free includes one active saved routine. Delete it to choose another, or upgrade to unlock all your routines.',
    pdf:'Upgrade to Pro to share the current sheet as a PDF file.',
    sharing:'Sharing and importing routines requires Pro. You can still share a score image for free.',
    keys:'Free includes scales in C, G and A. Unlock all 12 keys with Pro.',
    pattern:'Free includes preset strumming patterns. Upgrade to create and play custom patterns.',
    duration:'Free generates 10-minute routines. Upgrade to choose any length from 5 to 60 minutes.',
    history:'Free shows the last 7 days. Upgrade to view all saved scores.'
  };
  function restrict(reason,retry){
    if(active())return false;
    show(retry,reason);
    return true;
  }
  const freeKey=value=>['0','7','9'].includes(String(value));
  const preset=(patterns,meter,value)=>patterns.presets(meter).some(p=>p.slots.join('')===value);
  function restrictedStep(steps,patterns){
    for(const step of steps){
      if(step.kind==='scales'&&!freeKey(step.scaleKey??9))return 'keys';
      if(['bar','strum'].includes(step.kind)&&step.pattern&&!preset(patterns,step.meter||'4/4',step.pattern.join('')))return 'pattern';
    }
  }
  // Keep the previous selection until the App Store verifies access.
  function guardSelect(select,reason,allowed){
    let previous=select.value;
    function label(){
      for(const option of select.options){
        const text=option.text.replace(/ · Pro$/,'');
        option.text=text+(!active()&&!allowed(option.value)?' · Pro':'');
      }
    }
    function reset(){previous=select.value;label();}
    reset();
    select.addEventListener('change',event=>{
      const requested=select.value;
      if(active()||allowed(requested)){previous=requested;return;}
      event.stopImmediatePropagation();
      select.value=previous;
      restrict(reason,()=>{
        label();
        select.value=requested;
        select.dispatchEvent(new select.ownerDocument.defaultView.Event('change',{bubbles:true}));
      });
    },true);
    return reset;
  }
  // Pin choices by ID so sorting, search and cloud updates cannot change the active items.
  function slots(kind,rows){
    const key='guitar.free.'+kind,limit=kind==='songs'?2:1;
    const ids=new Set(rows.filter(row=>!row.demo).map(row=>row.id));
    let saved=[];
    try{saved=JSON.parse(localStorage.getItem(key)||'[]')}catch{}
    const chosen=new Set((Array.isArray(saved)?saved:[]).filter(id=>ids.has(id)).slice(0,limit));
    const remaining=limit-chosen.size;
    function status(id){
      if(active()||ids.size<=limit||!ids.has(id)||chosen.has(id))return 'open';
      return remaining?'choose':'locked';
    }
    function choose(selection){
      if(selection.size!==remaining||[...selection].some(id=>status(id)!=='choose'))return false;
      try{localStorage.setItem(key,JSON.stringify([...chosen,...selection]));return true}
      catch{return false}
    }
    function forget(id){
      if(chosen.delete(id))try{localStorage.setItem(key,JSON.stringify([...chosen]))}catch{}
    }
    return {status,choose,forget,remaining};
  }
  // A draft lives only in the dialog. Commit the entire selection in one write.
  function selector(kind,getRows,refresh){
    const dialog=$('freePicker'),list=$('pickList'),confirm=$('pickConfirm');
    const songs=kind==='songs',limit=songs?2:1;
    let prompted=false,signature;
    function present(initial){
      const rows=getRows().filter(r=>!r.demo),access=slots(kind,rows);
      const own=dialog.open&&dialog.dataset.kind===kind;
      if(!rows.some(r=>access.status(r.id)==='choose')){
        if(own)dialog.close();
        prompted=false;
        return;
      }
      const next=JSON.stringify(rows.map(r=>[r.id,r.title||r.name,access.status(r.id)]));
      if(own&&signature===next)return;
      if(!own&&document.querySelector('dialog[open]'))return;
      prompted=true;signature=next;
      dialog.dataset.kind=kind;
      $('pickTitle').textContent=songs?'Choose your songs':'Choose your routine';
      $('pickHelp').textContent=(songs?'Keep two personal songs active on Free.':'Keep one routine active on Free.')+
        ' Your choices stay active until removed. The rest stay saved.';
      $('pickError').hidden=true;
      list.replaceChildren();
      const selected=new Set(),checks=[];
      if(initial&&access.status(initial)==='choose')selected.add(initial);
      function update(){
        for(const input of checks){
          const fixed=access.status(input.value)==='open';
          input.checked=fixed||selected.has(input.value);
          input.disabled=fixed||(songs&&!input.checked&&selected.size===access.remaining);
        }
        confirm.disabled=selected.size!==access.remaining;
        confirm.textContent='Confirm ('+(limit-access.remaining+selected.size)+'/'+limit+')';
      }
      for(const row of rows){
        const label=document.createElement('label'),input=document.createElement('input');
        input.type='checkbox';input.value=row.id;
        input.onchange=()=>{
          if(!songs)selected.clear();
          if(input.checked)selected.add(row.id);else selected.delete(row.id);
          update();
        };
        checks.push(input);
        label.append(input,document.createTextNode(songs?row.title:row.name));
        list.append(label);
      }
      update();
      $('pickLater').onclick=()=>dialog.close();
      confirm.onclick=()=>{
        if(!slots(kind,getRows()).choose(selected)){
          $('pickError').textContent='Could not save your choices. Close and try again.';
          $('pickError').hidden=false;return;
        }
        prompted=false;dialog.close();refresh();
      };
      if(!own)dialog.showModal();
      list.scrollTop=0;
    }
    return {present,reset(){prompted=false},sync(){
      if(!prompted||dialog.open&&dialog.dataset.kind===kind||active())present();
    }};
  }
  function canRun(id){
    if(!id||active())return true;
    try{
      const rows=JSON.parse(localStorage.getItem('guitar.saved-routines.v1')||'[]');
      return rows.some(row=>row.id===id)&&slots('routines',rows).status(id)==='open';
    }catch{return false}
  }
  window.practiceAccess={slots,selector,canRun,restrict,freeKey,preset,restrictedStep,guardSelect,
    visible:stamp=>active()||stamp>=Date.now()-7*86400000};
  function render(){
    const pro=active(),busy=state.busy||waiting;
    const label=pro?'Pro · '+(state.active==='monthly'?'Monthly':'Yearly'):'Free';
    $('planLabel').textContent=label;
    $('planCurrent').textContent='Current plan · '+label;
    $('planOptions').hidden=pro;
    $('planManage').hidden=!pro;
    $('planIntro').textContent=pro?'All practice features are unlocked, with unlimited personal songs and saved routines.':
      practiceReasons[reason]|| (reason==='routine'?'Free includes one saved routine. Delete it to make room or upgrade to keep more.':
      resume?'Your library has reached the Free limit. Upgrade to add more songs or remove a personal song to free up space.':
      'Learn any song you love, with no limits.');
    $('freeSlots').hidden=pro;
    $('freeSlots').textContent='Free · '+count+' of 2 personal songs in this library. Demo songs don’t count.';
    const availablePeriod=periods.find(p=>state[p]);
    if(!state[selected]&&availablePeriod)selected=availablePeriod;
    for(const id of periods){
      const btn=$(id+'Plan');
      btn.disabled=!!busy||!state[id]||!!state.loading;
      btn.setAttribute('aria-pressed',String(selected===id&&(!!state[id]||!!state.loading)));
      $(id+'Price').textContent=state[id]||(state.loading?'…':'Unavailable');
    }
    const equivalent=$('yearlyEquivalent'),saving=$('yearlySaving');
    equivalent.hidden=!state.yearly||!state.monthlyEquivalent;
    equivalent.textContent=equivalent.hidden?'':state.monthlyEquivalent+'/month';
    saving.hidden=!state.yearly||!state.monthly||!(state.savingPercent>0);
    saving.textContent=saving.hidden?'':'Save '+state.savingPercent+'%';
    const available=!!state[selected];
    $('planBuy').disabled=!!busy||!!state.loading||!available;
    const offered=!pro&&!state.loading&&!!state.yearly&&state.yearlyTrial===true;
    const trial=offered&&selected==='yearly';
    $('trialLabel').hidden=!offered;
    $('trialRenewal').hidden=!trial;
    $('trialRenewal').textContent=trial?'Then '+state.yearly+'/year':'';
    const checking=!!state.loading&&!pro;
    $('planCharge').hidden=trial||checking;
    $('planBuy').setAttribute('aria-busy',String(checking));
    $('planBuy').textContent=checking?(selected==='yearly'?'Checking trial eligibility…':'Loading prices…'):
      trial?'Start 7-day free trial':available?'Subscribe · '+state[selected]+(selected==='monthly'?' / month':' / year'):'Subscribe';
    $('planRestore').disabled=!!busy;
    $('planRetry').hidden=pro||!!state.loading||!!busy||!!(state.monthly&&state.yearly);
    $('planStatus').textContent=busy?'Checking with Apple…':state.message||(!pro&&!available&&!state.loading?'Prices unavailable. Check your connection and try again.':'');
  }
  function show(next,source=""){
    reason=source;
    resume=next;
    state.message='';
    state.loading=true;
    render();
    box.showModal();
    $('planBody').scrollTop=0;
    send('planPrices');
    send('planStatus');
  }
  function receive(data){
    const wasPro=active();
    state=data;
    if(wasPro!==active())window.dispatchEvent(new Event('plan-changed'));
    waiting=false;
    render();
    if(active()&&resume&&box.open&&!state.busy){
      const start=resume;
      resume=null;
      box.close();
      start();
    }
  }
  $('openPlans').onclick=()=>show(null);
  $('planClose').onclick=()=>box.close();
  // A previous close event can arrive after a new routine prompt opens.
  box.onclose=()=>{if(!box.open)resume=null;};
  for(const id of periods)$(id+'Plan').onclick=()=>{selected=id;render();};
  $('planBuy').onclick=()=>{
    if(active()||state.loading||!state[selected]||waiting||state.busy)return;
    waiting=true;render();
    send(selected==='monthly'?'planMonthly':'planYearly');
  };
  $('planRetry').onclick=()=>{state.loading=true;state.message='';render();send('planPrices');};
  $('planRestore').onclick=()=>{waiting=true;render();send('planRestore');};
  $('planManage').onclick=()=>send('lesson','https://apps.apple.com/account/subscriptions');
  $('planTerms').onclick=()=>send('lesson','https://www.apple.com/legal/internet-services/itunes/dev/stdeula/');
  $('planPrivacy').onclick=()=>$('privacyDialog').showModal();
  window.addEventListener('load',()=>send('planStatus'),{once:true});
  window.hasPro=active;
  window.allowRoutine=(plans,id,next,action='edit')=>{
    if(active()||(action==='edit'&&(!plans.length||plans.some(plan=>plan.id===id)&&canRun(id))))return true;
    show(next,'routine');
    return false;
  };
  return {receive,library:songs=>{count=songs.filter(s=>!s.demo).length;render();},
    add:start=>active()||count<2?start():show(start)};

}
