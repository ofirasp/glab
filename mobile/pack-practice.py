"""Bundle the shared, trusted exercise pages for the offline mobile WebView."""
import base64
import json
from pathlib import Path
import re
import sys

root = Path(__file__).resolve().parents[1] / 'src/GuitarPracticeLab.Web/wwwroot'
output = Path(sys.argv[1])
mobile_web = Path(__file__).resolve().parent / 'App/Resources/Raw/wwwroot'
pages = {}
skip = ('ups-monitor','battery-protection','external-links','landscape-view',
        'free-practice-badge','pi-microphone','guitar-backgrounds')
def read(name):
    text = (root/name).read_text()
    # Keep the shared Pi pages intact. Mobile Practice is offline only.
    if name == 'warmup-fitness.html':
        text = re.sub(r'<a id="source"[^>]*></a>', '', text)
        text = re.sub(r'<div class="sources">.*?</div>', '<p class="sources">Exercise references include BAPAM, the NHS, Mass General, MedlinePlus and Physitrack.</p>', text)
    elif name == 'warmup-fitness.js':
        text = re.sub(r',nhs=.*?;\n', ';\n', text, count=1)
        text = re.sub(r',\s*"?source"?\s*:\s*\[[^]]*\]', '', text)
        text = text.replace("$('source').href=selected.source[0];$('source').textContent=selected.source[1];", '')
        if 'selected.source' in text or 'https://' in text:
            raise ValueError('Check mobile exercise references before bundling')
    elif name == 'warmup-fitness.css':
        text = text.replace('#source{font-size:11px}', '')
    # Instrument mobile copies only. Fail the build if a shared controller changes.
    hooks = {
        'warmup-fitness.js': [('function drawTimer(){', 'window.trackActivity(deadline!==null);')],
        'routine-session.js': [('function move(s,delta){', 'if(s.complete)return s;parent.PracticeScore.leave(s,left(s));')],
        'routines.js': [
            ('function render(){', 'parent.PracticeScore.summary(document,session);'),
            ("$('previousStep').disabled=session.index===0;", "$('previousStep').disabled=session.complete||session.index===0;$('nextStep').disabled=session.complete;"),
            ('if(session.complete){', 'delete session.results;delete session.reviewed;')],
        'guess-chord.js': [('round.answers++;', "window.scorePractice('guess',right?100:0,round.level);")],
        'bar-changes.js': [('const previous=scores(result);', "window.scorePractice('bar',(result.accuracy+result.strumming.accuracy)/2,[result.first,result.second,result.bpm,result.meter,result.pattern]);")],
        'mic-practice.js': [
            ("const storage='guitar-strumming-timing-progress';", "window.scorePractice('strum',score,key);")],
        'scale-practice.js': [
            ('let consecutive=0, lastAccepted=null;', 'let lastPitch=null,stable=0,sinceNote=performance.now();'),
            ('const played=frequency ? PiMicrophone.midi(frequency) : null;', """
   const pitch=played===null?null:Math.round(played);
   stable=pitch===lastPitch?stable+1:1;lastPitch=pitch;
   if(stable===2&&pitch!==null&&pitch!==lastAccepted){
    const now=performance.now();
    const points=pitch===target?Math.max(70,100-Math.max(0,now-sinceNote-2000)/100):0;
    window.scorePractice('scales',points,[el('scaleKey').value,el('scaleType').value,scale.open?'open':'movable',el('direction').value]);
    if(pitch===target)sinceNote=now;
   }""")]
    }
    for anchor, addition in hooks.get(name, []):
        if text.count(anchor)!=1:
            raise ValueError(f'Check practice score integration in {name}: {anchor}')
        text=text.replace(anchor,anchor+addition)
    return text

def changes():
    page = read('practice.html')
    section = page[page.index('<section id="chordChanges"'):page.index('<p id="status"')]
    placeholders = ''.join(f'<button hidden id="{i}"></button>' for i in
        'menuBack practiceTab tunerTab metroTab practice tuner metro oneMinuteChanges'.split())
    return ('<!doctype html><html><head><link href="/scale-practice.css"><link href="/one-minute-changes.css">'
            '</head><body><main><header><button id="changesBack" aria-label="Back"></button><h1>Chord changes</h1></header>'
            + placeholders + section + '<p id="status"></p></main>'
            + ''.join(f'<script src="/{name}.js"></script>' for name in
                      ['chord-shapes','chord-diagram','one-minute-changes','routine-session','routine-badge'])
            + '</body></html>')

for name in ['warmup-fitness','routines','guess-chord','scale-practice','bar-changes','mic-practice','changes']:
    html = changes() if name=='changes' else read(name+'.html')
    scripts = ['parent.setupPractice(window)']
    def embed(match):
        path = match[1]
        if path.startswith(skip):
            return ''
        code = read(path)
        if path == 'routines.js':
            # Preview a fresh plan without replacing the running session on entry.
            code = code.replace('let session=store.read();', '''
const autoEntry=new URLSearchParams(window.practiceSearch).has('auto');
let session=autoEntry?null:store.read();''')
            code = code.replace('function generate(){', '''function generate(commit=true){
 if(!parent.hasPro())setTime(10);
''')
            code = code.replace('function setTime(value){', '''function setTime(value,initial=false){
 if(!parent.hasPro()&&value!==10){
  const requested=value;
  if(!initial)parent.practiceAccess.restrict('duration',()=>setTime(requested));
  value=10;
 }
''').replace('setTime(session.plan.minutes);','setTime(session.plan.minutes,true);')
            code = code.replace("$('openExercise').onclick=()=>{",'''$('openExercise').onclick=event=>{
 const reason=parent.practiceAccess.restrictedStep([session.plan.steps[session.index]],window.StrumPatterns);
 if(reason&&parent.practiceAccess.restrict(reason,()=>$('openExercise').click())){event.preventDefault();return;}
''')
            code = code.replace('session.left=session.plan.steps[0].seconds;persist();render();}', 'session.left=session.plan.steps[0].seconds;if(commit)persist();render();}')
            code = code.replace('else generate();setInterval','else generate(!autoEntry);setInterval')
            code = code.replace("plan.minutes+' min · '", "(plan.id?store.format(plan.steps.reduce((sum,s)=>sum+s.seconds,0)):plan.minutes+' min')+' · '")
            code = code.replace('planner.goals[plan.goal]?.label', 'plan.name||planner.goals[plan.goal]?.label')
            code = code.replace("function render(){", "function render(){document.body.classList.toggle('saved-plan',!!session.plan.id||!!session.plan.songPractice);")
            code = "if(!new URLSearchParams(window.practiceSearch).has('mine')){"+code+"\n}"
        if path == 'routine-plan.js':
            code = code.replace('Choose a familiar song and tap Chord match.', 'Choose a familiar song. Chord match turns on automatically.')
        if path.endswith('.css'):
            return '<style>'+code.replace('/guitar-art/', 'guitar-art/')+'</style>'
        code = (code.replace('location.search','window.practiceSearch')
                .replace('location.origin',"'https://practice.local'")
                .replace('location.assign(', 'parent.practiceGo(')
                .replace("location.href='/practice.html?tab=practice'", "parent.practiceGo('/practice.html')")
                .replace("'/exercise-art/'+selected.id+'.webp'", 'parent.practiceArt[selected.id]')
                .replace("navigator.sendBeacon(api+'/'+session.id+'/cancel')","void 0")
                .replace('Saved on the Pi.', 'Saved on this device.').replace('Live Pi microphone','Device microphone').replace('the Pi microphone','the device microphone'))
        if path == 'one-minute-changes.js':
            code = code.replace('remaining-(performance.now()-receivedAt)/1000',
                                'remaining-(session.paused?0:(performance.now()-receivedAt)/1000)')
            hook = """
window.mobilePracticePause=async paused=>{
 if(!session||session.status!=='running')return false;
 receive(await request('/'+session.id+'/'+(paused?'pause':'resume'),{method:'POST'}),false);
 return Boolean(session.paused);
};
"""
            code = code.rsplit('})();',1)[0] + hook + '})();'
        if path in ('bar-changes.js','mic-practice.js'):
            shared = read('bar-changes.js')
            bridge = 'window.mobilePatterns={state:patternState,save:rememberPattern};'
            if path == 'bar-changes.js':
                code = code.replace('function renderPatternEditor()',bridge+'function renderPatternEditor()')
            else:
                storage = shared[shared.index('const patternKey='):shared.index('function currentPattern()')]
                storage += shared[shared.index('function rememberPattern('):shared.index('function renderPatternEditor()')]
                code = code.replace('  function showStrings()',storage+bridge+'\n  function showStrings()')
        if path == 'bar-changes.js':
            code = code.replace('const scores=config=>', '''const visibleHistory=()=>history.filter(row=>parent.practiceAccess.visible(Date.parse(row.finished)));
const scores=config=>''').replace('const rows=history.filter(r=>key(r)', 'const rows=visibleHistory().filter(r=>key(r)')
            code = code.replace('for(const row of history){','for(const row of visibleHistory()){').replace('if(!history.length)', 'if(!visibleHistory().length)')
            code = code.replace("if(r.phase==='connecting'){","if(r.phase==='connecting'){r.correction=parent.mobileTiming.seconds();")
            # WKWebView can stop advancing Web Audio while native capture is active.
            # Keep scoring, animation and count-in on the same monotonic timeline.
            code = code.replace("const busy=Boolean(run),", "window.followRoutineTimer(Boolean(run));const busy=Boolean(run),")
            code = code.replace('context.currentTime', 'performance.now()/1000')
            code = code.replace('await context.resume();', 'context.resume().catch(()=>{});')
            code = code.replace("const o=context.createOscillator()", """
 if(context.state!=='running')return;
 when=context.currentTime+Math.max(.005,when-performance.now()/1000);
 const o=context.createOscillator()""")
        if path == 'guitar-strum-timing.js':
            code = code.replace('Math.max(.008,', 'Math.max(.008*(parent.practiceAudio?.threshold??.003)/.003,')
        if path == 'mic-practice.js':
            scripts.append(read('strumming-patterns.js'))
            scripts.append(read('guitar-neck-surface.js').replace('/guitar-art/', 'guitar-art/'))
            a=code.index('  function showStrings()')
            b=code.index('  function showShape()',a)
            code=code[:a]+"""
  if(!timing){
    el('cleanFeedback').append(el('message'));
    el('cleanInfo').hidden=false;
    el('cleanInfo').onclick=()=>el('cleanHelp').showModal();
    el('instruction').hidden=true;
  }
""" + code[b:]
            code=code.replace('    showStrings();', """    el('cleanGrade').hidden=true;
    if(available)say(targets.length?'Pluck each gold string, then strum the chord.':'Choose another chord shape.');""")
            code=code.replace("el('shapeCount').textContent = shapes.length ? `", "el('shapeCount').textContent = shapes.length ? `Shape ")
            code=code.replace('Choose a shape, tap Start, then pluck each shown string.', 'Tap Start and follow the gold string. Then strum the full chord.')
            code=code.replace("(timing?'Cancel':'Stop')", "(timing?'Cancel':'Done')")
            code=code.replace('    if (capture) { stop();', '    if (capture && !timing) { finishClean(); return; }\n    if (capture) { stop();')
            code=code.replace('  function controls() {', """  function controls() {
    if(!timing){
      document.body.classList.toggle('clean-playing',!!capture);
      el('cleanInfo').hidden=!!capture;
      el('cleanBoard').hidden=!!capture;
      el('cleanLive').hidden=!capture;
      if(capture)el('cleanGrade').hidden=true;
      else el('message').dataset.result='';
    }
""")
            a=code.index('  function nextString()')
            b=code.index('  function clickAt(',a)
            code=code[:a]+(mobile_web/'clean-check.js').read_text()+code[b:]
            # The clock counts quarter notes. Score only occupied eighth-note slots.
            a = code.index('  const beats = Array.from')
            b = code.index('  document.body.classList.toggle', a)
            code = code[:a] + '''
  let beats=[],slots=[];
  function preparePattern(){
    const pattern=window.strumSlots;
    slots=Array.from({length:64},(_,i)=>i).filter(i=>pattern[i%8]!=='-');
    el('beatGrid').replaceChildren();
    beats=slots.map(slot=>{
      const grid=el('beatGrid'),cell=document.createElement('span');
      if(slot%8===slots[0]){
        const row=document.createElement('div'),label=document.createElement('small');
        row.className='strum-review-bar';label.textContent=String(slot/8+1);
        row.append(label);grid.append(row);
      }
      grid.lastElementChild.append(cell);
      return cell;
    });
    const labels=StrumPatterns.label(pattern,'4/4').split(' ');
    [...el('strumBeatDots').children].forEach((d,i)=>d.textContent=labels[i]);
  }
''' + code[b:]
            code = (code.replace('const hits = Array(32)', 'preparePattern();const hits = Array(slots.length)')
                    .replace("key=bpm+':'+mode;", "key=bpm+':'+mode+(window.strumSlots.join('')==='D-D-D-D-'?'':':'+window.strumSlots.join(''));")
                    .replace("32 beats", "'+slots.length+' strums")
                    .replace('i*624/31','i*624/(hits.length-1)')
                    .replace('Beat ${i+1}', 'Stroke ${i+1}')
                    .replace('Math.floor(index/4)+1}, beat ${index%4+1}', "Math.floor(slots[index]/8)+1}, beat ${1+(slots[index]%8)/2}")
                    .replace('index>=1&&hits[index-1]===null','index>=1&&slots.some((slot,i)=>Math.floor(slot/2)===index-1&&hits[i]===null)')
                    .replace('const beat = Math.round((time - firstBeat) / period);', '''
          const slot=Math.round((time-firstBeat)/period*2);
          const beat=slots.indexOf(slot);
          if(beat<0&&slot>=0&&slot<64)extra++;''')
                    .replace('time - firstBeat - beat * period','time - firstBeat - slot * period / 2')
                    .replace('One strum per beat','Follow the arrows')
                    .replace('strum once per beat','follow the arrows').replace('Strum once per beat','Follow the arrows'))

            code = code.replace("function controls() {", "function controls() {window.followRoutineTimer(Boolean(capture)&&!mobilePaused);")
            # Native capture may suspend Web Audio indefinitely. Keep the detector
            # and visual pulse on the same pause-aware monotonic timeline.
            code = code.replace('let context, clicks = [], clock;', '''
  let context, clicks=[], clock, mobilePaused=false, pausedAt=0, pausedTime=0, micTimeout;
  const pulseTime=()=>((mobilePaused?pausedAt:performance.now())-pausedTime)/1000;
  function waitForInput(controller){
    clearTimeout(micTimeout);
    micTimeout=setTimeout(()=>{
      if(capture!==controller)return;
      stop();say('No microphone input. Check microphone access and try again.');
    },8000);
  }''')
            code = code.replace('function stop() {', '''function stop() {
    clearTimeout(micTimeout);mobilePaused=false;pausedTime=0;''')
            code = code.replace('await context.resume();', 'context.resume().catch(()=>{});')
            code = code.replace("say('Connecting to the microphone…');", "waitForInput(controller);say('Connecting to the microphone…');")
            code = code.replace("if (done) throw Error('Microphone audio stopped before the exercise finished.');",
                                "if (done) throw Error('Microphone audio stopped before the exercise finished.');waitForInput(controller);if(mobilePaused)continue;")
            code = code.replace('anchor = context.currentTime', 'anchor = pulseTime()')
            code = code.replace('const countIn = context.currentTime', 'const countIn = pulseTime()')
            code = code.replace('if (audible) for (let index = 0; index < 36; index++) clickAt(countIn + index * period, index % 4 === 0);', 'let nextClick=0;')
            code = code.replace('if (capture !== controller) return;', 'if (capture !== controller||mobilePaused) return;')
            code = code.replace('const index = Math.floor((context.currentTime - firstBeat) / period);', '''
            const now=pulseTime();
            if(audible)while(nextClick<36&&countIn+nextClick*period<=now+.10){
              const delay=countIn+nextClick*period-now;
              if(delay>-.04&&context.state==='running')clickAt(context.currentTime+Math.max(.005,delay),nextClick%4===0);
              nextClick++;
            }
            const index=Math.floor((now-firstBeat)/period);''')
            hook = """
window.mobilePracticePause=paused=>{
 if(!timing||!capture)return false;
 if(paused&&!mobilePaused)pausedAt=performance.now();
 if(!paused&&mobilePaused)pausedTime+=performance.now()-pausedAt;
 mobilePaused=paused;controls();return mobilePaused;
};
"""
            code = code.rsplit('})();',1)[0] + hook + '})();'
        if name == 'scale-practice' and path == 'media-controls.js':
            code = code.replace("const contextual=new Set([", "const contextual=new Set(['play',")
        if path == 'scale-practice.js':
            start = code.index('async function loadTracks()')
            end = code.index("document.addEventListener('visibilitychange'", start)
            backing = Path(__file__).with_name('backing')
            player = (backing/'stretch.js').read_text() + (backing/'player.js').read_text()
            code = code[:start] + player + code[end:]
            def hook(old, new):
                nonlocal code
                if code.count(old) != 1:
                    raise ValueError('Scale controller changed: ' + old)
                code = code.replace(old, new)
            hook('updateScale();setMode(mode);loadTracks();', '''
const routineOptions=new URLSearchParams(window.practiceSearch);
if(routineOptions.get('from')==='routine'){
 for(const id of ['scaleKey','scaleType']){
  const value=routineOptions.get(id);
  if(id==='scaleKey'&&!parent.hasPro()&&!parent.practiceAccess.freeKey(value))continue;
  if([...el(id).options].some(option=>option.value===value))el(id).value=value;
 }
}
updateScale();setMode(mode);''')
            hook("'backing','chooseAudio'", "'backing','chooseAudio','audioFile'")
            hook("if(value==='file'&&!fileUrl)el('audioFile').click();", "message(el('trackInfo').textContent);")
            hook("el('chooseAudio').hidden=false;", "el('chooseAudio').hidden=true;")
            hook("fileName=file.name;", "fileName=file.name;message('Ready · '+fileName);")
            hook('let scale,progression,', 'let passNotes=0;let scale,progression,')
            hook('index=i;if(shownIndex', 'index=i;creditNote();if(shownIndex')
            hook('consecutive=0;lastAccepted=target;', 'consecutive=0;lastAccepted=target;creditNote();')
            hook('function schedule(){', '''
function creditNote(){
 if(++passNotes===sequence.length){window.completeScale(el('scaleKey').value);passNotes=0;}
}
function finishFollow(){
 stop('Scale complete. Tap Start to play again.');
 index=0;draw();
}
function schedule(){''')
            # Finish on the next beat so the final note gets its full duration.
            hook('else{const i=(step+startIndex)%sequence.length,note=sequence[i];', '''
   else if(step>0&&(step+startIndex)%sequence.length===0&&!el('followLoop').checked){
    clearInterval(clock);later(t,finishFollow);return;
   }
   else{const i=(step+startIndex)%sequence.length,note=sequence[i];''')
            hook("if(index===sequence.length-1){stop('Scale complete. Tap Reset to practise again.');return;}", '''
   if(index===sequence.length-1){
    if(!el('followLoop').checked){finishFollow();return;}
    index=0;draw();message('Correct. Start the next pass.');return;
   }''')
            hook('function lock(){',"""function lock(){window.followRoutineTimer(running,running&&mode==='along'?el('scaleKey').value:null);""")
            hook('function stop(text){', 'function stop(text){passNotes=0;stopBand();')
            # iOS can interrupt playback without hiding the exercise iframe.
            hook('async function start(){', '''
window.pauseScalePlayback=()=>{
 if((running||preparing)&&mode==='along')stop('Paused while away. Tap Start to continue.');
};
async function start(){''')
            hook('await audio();if(token!==generation)return;', '''
  if(mode==='along')parent.webkit?.messageHandlers?.scalePlayback?.postMessage(1);
  await audio();if(token!==generation)return;''')
            hook('stop();index=0;media.currentTime', 'stop();bandOffset=0;index=0;media.currentTime')
            hook('function trackChanged(){stop();', 'function trackChanged(){stop();bandOffset=0;')
            hook('function updateGrooveInfo(){', "function updateGrooveInfo(){if(el('backing').value==='band')el('trackInfo').textContent=bandInfo();")
            hook("'Choose the matching key and scale for this backing track.'", 'bandInfo()')
            hook("if(mode==='along'&&el('backing').value!=='groove'){",
                 "if(mode==='along'&&el('backing').value==='band'){await playBand(token);return;}else if(mode==='along'&&el('backing').value!=='groove'){")
            hook("el('loopTrack').onchange=()=>{", "el('loopTrack').onchange=()=>{if(bandNode)bandNode.loop=el('loopTrack').checked;")
            hook("setGeneratedPlayback(running&&mode==='along'&&el('backing').value==='groove')",
                 "setGeneratedPlayback(running&&mode==='along'&&el('backing').value!=='file')")
            hook("const external=micMode||mode==='along'&&el('backing').value!=='groove'", "const external=micMode||preparing||mode==='along'&&el('backing').value==='file'")
            hook("el('bpmValue').textContent=el('bpm').value;", "el('bpmValue').textContent=el('bpm').value;changeBandTempo();")
            hook("Use short phrases and pauses. Choose the matching key for imported tracks.", "Play over the backing track. Tap any note to hear it.")
            hook("function setMode(value){stop();mode=value;", """el('bpm').step=1;const speeds={follow:60,along:96};
function setMode(value){stop();mode=value;tempo(speeds[value]);""")
            hook("changeBandTempo();", "speeds[mode]=Number(el('bpm').value);changeBandTempo();")
            scripts.append(read('guitar-neck-surface.js').replace('/guitar-art/', 'guitar-art/'))
            # Retain the scale controller's note handlers and replace its grid artwork.
            start = code.index(' const min=Math.max(1,scale.minFret)')
            end = code.index(' const current=sequence[index]',start)
            code = code[:start] + """
 const board=el('fretboard'),width=board.clientWidth||360,height=board.clientHeight||260;
 const first=Math.max(1,scale.minFret),count=scale.maxFret-first+1;
 const nut=first===1?82:20,top=38,gap=(height-58)/5,step=(width-nut-12)/count;
 const radius=Math.min(18,gap/2-1,step/2-2);
 svg.setAttribute('viewBox','0 0 '+width+' '+height);
 GuitarNeckSurface.draw(svg,{width,top,gap,head:nut-20,nut,count,first,animate:false});
 svg.querySelector('[data-neck-range]')?.remove();
 """ + code[end:]
            start = code.index('  const position=n.fret')
            end = code.index('  const hear=async',start)
            code = code[:start] + """
  const cx=n.fret===0?nut-23:nut+(n.fret-first+.5)*step,cy=top+(5-n.string)*gap;
  add('rect',{x:cx-21,y:cy-gap/2,width:42,height:gap,fill:'transparent'},undefined,g);
  add('circle',{cx,cy,r:radius,fill:active?'#ffd677':n.root?'#df8c9e':'#64b5ee',stroke:active?'#fff1c2':'#192639','stroke-width':active?2:1},undefined,g);
  const size=Math.min(15,radius*1.1);
  add('text',{x:cx,y:cy+size*.34,fill:'#102035','text-anchor':'middle','font-size':size,'font-weight':700},n.name,g);
 """ + code[end:]
            code = code.replace('function draw(){', "new ResizeObserver(()=>draw()).observe(el('fretboard'));function draw(){")
        if path == 'warmup-fitness.js':
            # Replace Pi pagination while retaining its row actions and topic headings.
            start = code.index(' function renderExerciseList(')
            end = code.index(' function select(exercise', start)
            code = code[:start] + '''
 function renderExerciseList(showSelected=false,focusSelected=false){
  const list=$('exerciseList');
  if(list.dataset.group!==selected.group){
   list.dataset.group=selected.group;
   list.replaceChildren();
   let topic='';
   exercises.filter(item=>item.group===selected.group).forEach((item,index)=>{
    if(item.topic && item.topic!==topic){topic=item.topic;list.append(listTopic(topic));}
    list.append(listRow(item,index));
   });
   list.setAttribute('aria-label','Exercises');
   let nav=$('exerciseBrowseNav');
   if(!nav){
    nav=document.createElement('div');nav.id='exerciseBrowseNav';
    nav.append(document.createElement('strong'),document.createElement('button'));
    list.before(nav);
    const more=nav.lastChild;
    more.type='button';
    function update(){
     more.hidden=list.scrollHeight<=list.clientHeight+1;
     more.textContent=list.scrollTop+list.clientHeight>=list.scrollHeight-2?'Top ↑':'More ↓';
    }
    more.onclick=()=>list.scrollTo({top:list.scrollTop+list.clientHeight>=list.scrollHeight-2?0:list.scrollTop+list.clientHeight*.85,behavior:'smooth'});
    list.addEventListener('scroll',update);
    new ResizeObserver(update).observe(list);
   }
   nav.firstChild.textContent=list.querySelectorAll('[data-exercise]').length+' exercises';
  }
  for(const row of list.querySelectorAll('[data-exercise]')){
   const current=row.dataset.exercise===selected.id;
   row.setAttribute('aria-current',String(current));
   if(current && showSelected){
    if(focusSelected)row.focus({preventScroll:true});
    row.scrollIntoView({block:'nearest'});
   }
  }
 }
''' + code[end:]
            code = code.replace('let listPages=[],listPage=0;', '')
        # Rebind exercise outputs after iOS suspends the web view.
        if 'new AudioContext()' in code:
            reset = ''
            if path == 'guess-chord.js':
                reset = 'if(master?.context!==context)master=null;'
            if path == 'scale-practice.js':
                # A media element can only belong to one MediaElementSource.
                code = code.replace(",media=el('track');", ";let media=el('track');")
                reset = """if(master && master.context!==context){
                    const next=media.cloneNode(true);
                    next.onended=media.onended;next.onerror=media.onerror;
                    media.pause();media.replaceWith(next);media=next;master=null;
                }"""
            code = re.sub(r'context\s*\?\?=\s*new AudioContext\(\);',
                          'context=parent.toneContext(context,AudioContext);'+reset,code)
        scripts.append(code)
        return ''
    html = re.sub(r'<(?:link|script)\b[^>]*?(?:href|src)="/([\w.-]+\.(?:css|js))[^"]*"[^>]*>(?:</script>)?',embed,html)
    if name=='mic-practice':
        html = html.replace('<h1 id="title"></h1>', '<h1 id="title"></h1><button hidden id="cleanInfo" aria-label="How to play Chord Clean Check">ⓘ</button>')
        html = html.replace('</main>', """</main>
<dialog id="cleanHelp" aria-labelledby="cleanHelpTitle">
 <h2 id="cleanHelpTitle">Chord Clean Check</h2>
 <p>Choose a shape and tap Start. Hold the chord and pluck each gold string once, from the thickest to the thinnest.</p>
 <p>Skip × strings. Play 0 open. Numbers 1–4 show which finger to use. Green ✓ means a match. Red × means a miss.</p>
 <p>When prompted, strum the whole chord once. After half a second, the next round starts automatically.</p>
 <p>Tap Done for your grade. A round counts as clean only if every note and the final strum match. Unfinished rounds are left out.</p>
 <form method="dialog"><button>Got it</button></form>
</dialog>""")
        html = html.replace('<div id="cleanStrings"></div>',  """
<div id="cleanLive" hidden>
 <div class="cleanMeta"><strong id="cleanName"></strong><span id="cleanCount"></span></div>
 <div id="cleanTuning"></div>
 <svg id="cleanNeck" viewBox="0 0 466 300" role="img" aria-label="Selected chord fingering"></svg>
 <strong id="cleanPrompt" role="status"></strong>
</div>
<div id="cleanFeedback"><strong id="cleanGrade" hidden></strong></div>""")
    if name=='scale-practice':
        html = html.replace('<option value="groove">', '<option value="band" selected>Band · 96 BPM</option><option value="groove">')
        scripts.append((mobile_web/'scale-mobile.js').read_text())
    if name=='changes':
        scripts.append("document.getElementById('oneMinuteChanges').click()")
    if name == 'routines':
        scripts.append(read('scales.js'))
        scripts.append(read('strumming-patterns.js'))
        chords = read('one-minute-changes.js')
        scripts.append('(()=>{'+chords[chords.index('const qualities='):chords.index("for(const id of ['changesFirst'")]+'window.routineChords=roots.flatMap(([r])=>qualities.map(([q])=>r+q));})();')
        scripts.append((mobile_web/'my-routines.js').read_text())
    if name == 'guess-chord':
        for dependency in ['routine-session.js','routine-badge.js']:
            scripts.append(read(dependency).replace('location.search','window.practiceSearch').replace('location.origin',"'https://practice.local'").replace('location.assign(', 'parent.practiceGo('))
    if name == 'warmup-fitness':
        html = re.sub(r'<div [^>]*aria-label="Browse exercises"[^>]*>.*?</div>', '', html, flags=re.S)
    responsive = name in ('changes','bar-changes','mic-practice')
    if responsive:
        scripts.append((mobile_web/'exercise-mobile.js').read_text())
    styles = """<style>
    html{-webkit-text-size-adjust:100%;overflow:auto!important}
    body{background:linear-gradient(#08142680,#081426ad),url('guitar-backgrounds/electric-blue.jpg') center/cover fixed;overflow:auto!important}
    [hidden]{display:none!important}button,a,select{touch-action:manipulation}
    #exerciseBrowser{grid-template-rows:minmax(0,1fr)}
    #exerciseList{overflow-y:auto;overscroll-behavior-y:contain;touch-action:pan-y}
    #exerciseList button{touch-action:pan-y}
    #landscapeHint,a[href="/audio-settings.html"]{display:none!important}
    main:has(#minuteActiveCancel){grid-template-rows:44px minmax(0,1fr) 22px}
    main:has(#minuteActiveCancel) #status{margin:0;font-size:14px}
    #chordChanges:has(#minuteActiveCancel){background:#192639;border-radius:14px;min-height:0}
    @media(orientation:portrait){
      .routine-layout{grid-template-columns:1fr!important;grid-template-rows:auto minmax(0,1fr)}
      .session-controls{flex-wrap:wrap}
      main:has(#scaleBack){height:min(100dvh,940px);margin:5vh auto}
      #chordChanges .changesbody:not(.running){grid-template-columns:1fr;grid-template-rows:minmax(350px,1fr) auto}
      #chordChanges .changessetup{gap:16px}
      #chordChanges .changessetup select,#chordChanges button{min-height:52px;font-size:18px}
    }
    </style>"""
    if responsive:
        styles += '<style>'+(mobile_web/'exercise-mobile.css').read_text()+'</style>'
    styles += '<style>'+(mobile_web/'practice-layout.css').read_text() + (mobile_web/'navigation.css').read_text()+'</style>'
    pages[name] = html.replace('</head>',styles+'</head>').replace('</body>',
        ''.join('<script>'+code+'\n</script>' for code in scripts)+'</body>')
art = {p.stem:'data:image/webp;base64,'+base64.b64encode(p.read_bytes()).decode()
       for p in sorted((root/'exercise-art').glob('*.webp'))}
bundle = 'window.practicePages='+json.dumps(pages)+';\nwindow.practiceArt='+json.dumps(art)+';\n'
icons = dict(re.findall(r'<button id="(\w+)"[^>]*class="practice-exercise[^"]*"[^>]*>(<svg.*?</svg>)', read('practice.html')))
bundle += 'window.practiceIcons='+json.dumps(icons)+';\n'
# Songs run in the host document. Use the same session and navigation as the drills.
session = read('routine-session.js').replace('location.origin', "'https://practice.local'")
session = session.replace("new URLSearchParams(location.search).get('from')==='routine'", "document.body.classList.contains('routine-songs')")
badge = read('routine-badge.js').replace('location.assign(', 'window.leaveRoutineSongs(')
badge = badge.replace('document.body.append(bar);', '''document.body.append(bar);
 bar.querySelector('#routineBarPlan').onclick=e=>{e.preventDefault();window.leaveRoutineSongs('/routines.html');};''')
badge = badge.replace('function update(){', '''function update(){
 if(!bar&&!document.body.classList.contains('routine-songs'))return;''')
badge = badge.replace('updateBack(show);','')
badge = badge[:badge.index('// Dialog and editor Back')] + badge[badge.index('update();setInterval(update,250)'):]
logo = base64.b64encode((mobile_web.parents[1]/'AppIcon/appicon.svg').read_bytes()).decode()
bundle += "window.scoreLogo='data:image/svg+xml;base64," + logo + "';\n"
bundle += (mobile_web/'practice-score.js').read_text() + '\n'
bundle += read('routine-plan.js')+'\n'+read('strumming-patterns.js')+'\n'
bundle += '(()=>{'+chords[chords.index('const qualities='):chords.index("for(const id of ['changesFirst'")]+'window.songDrillRoots=roots.map(([r])=>r);window.songDrillTypes=qualities.map(([q])=>q);})();\n'
bundle += session + '\n' + badge + '\n'
# Reuse the Pi dialogs and shape controls, replacing its single-page HTTP
# loader with the offline sheet index already sent by SongBridge.
html=read('song-library.html')
dialogs=html[html.index('<dialog id="chordsDialog"'):html.index('<dialog id="songCountIn"')]
viewer=read('chord-viewer.js')
viewer=(viewer[:viewer.index('  function clearPage()')]
        +viewer[viewer.index('  function list()'):viewer.index('  function reset(id)')]
        +viewer[viewer.index('  function showChord(name)'):viewer.index('  function svgNode(')]
        +'  function diagram(shape){return GuitarChordDiagram(shape,selectedName);}'
        +viewer[viewer.index('  function render()'):viewer.index('  window.GuitarChordViewer =')]
        +(Path(__file__).with_name('viewer-tail.js')).read_text()+'\n})();')
bundle += read('chord-diagram.js')+'\n'
# Use the identical string and strum detector for the first Em exercise.
bundle += (mobile_web/'clean-check.js').read_text().split('function cleanNeck(')[0]+'\n'
bundle += 'document.getElementById("songs").insertAdjacentHTML("beforeend",'+json.dumps(dialogs)+');\n'+viewer+'\n'
bundle += '\n'+read('timing-adjustment.js')+'\n'+read('guitar-strum-timing.js')+'\n'
output.parent.mkdir(parents=True,exist_ok=True)
if not output.exists() or output.read_text()!=bundle:
    output.write_text(bundle)
