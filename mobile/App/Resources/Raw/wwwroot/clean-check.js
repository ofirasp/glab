// Included inside the shared mic-practice controller by pack-practice.py.
function cleanRounds(notes, report, render, signal, advance) {
  let total=0, correct=0, results=[], last=null, samples=0, previousLevel=0;
  let restart, hint, resting=false, strum=null, attack=null, hits=0, misses=0;
  // Native pitch and RMS arrive together in 64 ms blocks.
  let olderLevel=0, quietBlocks=0, lastPluck=-Infinity, lastAttack=-Infinity;
  let candidate=null;
  function ringingPitch(note){
    const previous=results.at(-1)?.note;
    if(previous===undefined)return false;
    // Same pitch, octave tracking errors and the first six partials.
    return [-12,0,12,19,24,28,31].includes(note-previous);
  }
  function display(quiet=false){
    render({total,correct,results,resting,quiet,strum});
  }
  function prompt(){
    clearTimeout(hint);
    hint=setTimeout(()=>display(true),5000);
    display();
  }
  signal.addEventListener('abort',()=>{
    clearTimeout(restart);
    clearTimeout(hint);
  },{once:true});
  prompt();
  function receive(sample){
    if(signal.aborted)return;
    const [type,id,value,level]=sample.split(':');
    const frame=Number(id);
    if(type==='note'){
      const loudness=Number(level);
      // Compare two preceding blocks so a single dip in a ringing note
      // cannot reopen the detector when the level rebounds.
      const released=quietBlocks>=2;
      const rise=loudness>=150 && loudness>previousLevel*1.45;
      const onset=rise && (!results.length || loudness>olderLevel*1.2);
      olderLevel=previousLevel;
      previousLevel=loudness;
      quietBlocks=loudness<100?quietBlocks+1:0;
      if(resting||frame-lastPluck<2)return;
      if(results.length===notes.length){
        if(rise && attack===null){attack=frame;hits=misses=0;}
        return;
      }
      // One short pitch search per distinct attack. Never stay armed
      // indefinitely after silence or an unpitched transient.
      if(candidate && (frame-candidate.start>5 || loudness<100))candidate=null;
      // Allow separate plucks 256 ms apart. A repeat or overtone needs
      // both a quiet gap and 512 ms separation to count as a new mistake.
      if(onset && frame-lastAttack>=4 && (!candidate || frame-candidate.start>=3)){
        candidate={start:frame,released:released && frame-lastAttack>=8};
        samples=0;
      }
      if(!candidate||!Number(value)){samples=0;return;}
      const note=Math.round(PiMicrophone.midi(Number(value)/100));
      const match=note===notes[results.length].midi;
      if(!match && !candidate.released && ringingPitch(note)){
        samples=0;
        return;
      }
      samples=note===last?samples+1:1;
      last=note;
      // Give the fundamental time to settle before marking a miss.
      if(samples<(match?2:3))return;
      results.push({note,match});
      lastPluck=frame;
      lastAttack=candidate.start;
      candidate=null;
      samples=0;
      prompt();
      return;
    }
    // Detector windows span four 64 ms blocks. Ignore windows containing the last pluck.
    if(type!=='strum'||resting||attack===null||frame-attack<3)return;
    if(value==='1')hits++;
    if(value==='0')misses++;
    if(hits<2 && frame-attack<8)return;
    attack=null;
    if(hits<2 && hits+misses<2){prompt();return;}
    strum=hits>=2;
    clearTimeout(hint);
    resting=true;
    total++;
    const perfect=strum && results.every(r=>r.match);
    if(perfect)correct++;
    display();
    restart=setTimeout(()=>{
      if(signal.aborted)return;
      if(advance){advance();return;}
      results=[];resting=false;strum=null;
      prompt();
    },500);
    report(perfect?100:0);
  }
  return {receive,grade:()=>({total,correct,percent:total?Math.round(100*correct/total):null})};
}

function cleanNeck(shape,signal){
  const svg=el('cleanNeck');
  let paint, state;
  function resize(){
    if(!svg.clientWidth||!svg.clientHeight)return;
    const ratio=svg.clientWidth/svg.clientHeight;
    // Change string spacing and fret width independently so markers stay round.
    const height=Math.max(278,Math.min(610,420/ratio));
    const width=Math.max(420,Math.min(760,ratio*height));
    svg.setAttribute('viewBox','0 0 '+width+' '+height);
    paint=drawCleanNeck(shape,width-22,(height-85)/5);
    if(state)paint(state);
  }
  const observer=new ResizeObserver(resize);
  observer.observe(svg);
  signal.addEventListener('abort',()=>observer.disconnect(),{once:true});
  resize();
  return next=>{state=next;paint?.(state);};
}

function drawCleanNeck(shape,width,gap){
  const svg=el('cleanNeck'), ns='http://www.w3.org/2000/svg';
  const top=50, nut=111;
  const pressed=shape.frets.filter(f=>f>0);
  const first=Math.max(...pressed)<=5?1:Math.min(...pressed);
  const count=Math.max(5,Math.max(...pressed)-first+1);
  svg.replaceChildren();
  const {step:spacing,postX}=GuitarNeckSurface.draw(svg,{width,top,gap,head:91,nut,count,first,animate:false});
  svg.querySelector('[data-neck-range]')?.remove();
  if(first===1)svg.querySelectorAll('[data-neck-label]').forEach(label=>{
    label.setAttribute('x',61);
    label.previousElementSibling.setAttribute('cx',61);
  });
  const markers=document.createElementNS(ns,'g');
  svg.append(markers);
  function draw(tag,attrs,text){
    const node=document.createElementNS(ns,tag);
    for(const [k,v] of Object.entries(attrs))node.setAttribute(k,v);
    if(text!==undefined)node.textContent=text;
    markers.append(node);
  }
  const strings=tuning(),label={'text-anchor':'middle','dominant-baseline':'central','font-weight':750};
  const name=PiMicrophone.noteName;
  shape.frets.forEach((f,i)=>{
    svg.querySelector('[data-neck-label="'+(6-i)+'"]').textContent=name(strings[i]).replace(/-?\d+$/,'');
  });
  return ({results,correct,total,resting,quiet,strum})=>{
    markers.replaceChildren();
    const next=targets[results.length];
    shape.frets.forEach((f,i)=>{
      const k=targets.findIndex(t=>t.index===i), r=results[k];
      const current=next?.index===i;
      const y=top+(5-i)*gap;
      const color=r?(r.match?'#80ebae':'#ff887f'):current?'#ffda76':f<0?'#b5c1d0':'#a1d5ff';
      if(r||current)draw('line',{x1:postX,x2:width-9,y1:y,y2:y,stroke:color,'stroke-width':4,opacity:.88});
      const cx=f<=0?(first===1?nut-12:64):nut+(f-first+.5)*spacing;
      draw('circle',{cx,cy:y,r:f<=0?12:16,fill:color,stroke:current?'white':'#122334','stroke-width':2});
      draw('text',{...label,x:cx,y,fill:'#102236','font-size':17},f<0?'×':f===0?'0':shape.labels[i]);
      if(r||current){
        draw('circle',{cx:width+5,cy:y,r:12,fill:'#0b1628'});
        draw('text',{...label,x:width+5,y,fill:color,'font-size':17},r?(r.match?'✓':'×'):'◀');
      }
    });
    const hits=results.filter(r=>r.match).length;
    el('cleanCount').textContent=total?correct+' / '+total+' clean':'Round 1';
    const prompt=el('cleanPrompt'),message=el('message');
    const perfect=strum && hits===targets.length;
    prompt.dataset.result=resting?(perfect?'hit':'miss'):'';
    prompt.textContent=resting?(perfect?'✓ Clean sequence!':hits+' of '+targets.length+' notes matched'):
      next?'Pluck string '+(6-next.index)+' · '+name(next.midi):'Strum the full chord now';
    const recent=results.at(-1);
    message.dataset.result=resting?(strum?'hit':'miss'):quiet||!recent?'':recent.match?'hit':'miss';
    say(resting?(strum?'✓ Chord matched':'✕ Chord missed'):quiet?
      (next?'Pluck the gold string clearly.':'Strum all the unmuted strings together.'):recent?
      (recent.match?'✓ Matched '+name(recent.note):'✕ Heard '+name(recent.note)+' · expected '+name(targets[results.length-1].midi)):
      'Follow the gold string. Skip × strings.');
  };
}

// Song routines use a snapshot of the edited sheet, independent of the two drills.
const routineState=new URLSearchParams(window.practiceSearch).get('from')==='routine'
  ?parent.GuitarRoutineSession.read():null;
const cleanStep=routineState?.plan.steps[routineState.index];
const queue=!timing&&cleanStep?.kind==='clean'?cleanStep.chords:null;
let session;
if(queue?.length){
  const select=el('chord');
  select.replaceChildren(...queue.map((name,i)=>new Option((i+1)+' / '+queue.length+' · '+name,name)));
  el('capo').value=String(cleanStep.capo||0);
  select.onchange();
  const help=document.createElement('p');
  help.textContent='After each strum the next song chord appears automatically. The list repeats until you tap Done. Skip moves on without scoring.';
  el('cleanHelp').querySelector('h2').after(help);
}
async function clean(controller){
  const select=el('chord'), cycle=queue?.length>1;
  let total=0,correct=0;
  session={grade:()=>({total,correct,percent:total?Math.round(100*correct/total):null})};
  do{
    const shape=shapes[shapeIndex];
    if(!shape)throw Error('No shape available for this tuning. Try standard tuning.');
    const round=new AbortController();
    const advance=()=>round.abort();
    controller.signal.addEventListener('abort',advance,{once:true});
    el('cleanName').textContent=select.value+' · '+(queue?.length?(select.selectedIndex+1)+' of '+queue.length:el('shapeCount').textContent);
    const meta=el('cleanTuning');
    meta.textContent=el('tuning').selectedOptions[0].textContent+' · '+el('capo').selectedOptions[0].textContent;
    const paint=cleanNeck(shape,round.signal);
    let skip;
    if(cycle){
      skip=document.createElement('button');
      skip.textContent='Skip ›';skip.onclick=advance;meta.append(skip);
    }
    const active=cleanRounds(targets,score=>{
      total++;if(score===100)correct++;
      window.scorePractice('clean',score,select.value);
    },state=>{
      if(skip)skip.disabled=state.resting;
      paint(cycle?{...state,total:total+state.total,correct:correct+state.correct}:state);
    },round.signal,cycle?advance:null);
    // Each voicing has its own target pitches for the native strum detector.
    try{await PiMicrophone.listenClean(targets.map(t=>t.midi),round.signal,active.receive);}
    finally{
      controller.signal.removeEventListener('abort',advance);
      round.abort();
    }
    if(controller.signal.aborted||!cycle)return;
    select.selectedIndex=(select.selectedIndex+1)%queue.length;
    select.onchange();
  }while(!controller.signal.aborted);
}
function finishClean(){
  const {total,correct,percent}=session.grade();
  stop();
  el('cleanGrade').hidden=false;
  el('cleanGrade').textContent=total?percent+'% · '+correct+' of '+total+' sequences correct':'No completed sequences';
  say(total?'Only complete sequences count.':'Pluck each string and strum the chord to earn a grade.');
}
