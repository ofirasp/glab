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
    return text

def changes():
    page = read('practice.html')
    section = page[page.index('<section id="chordChanges"'):page.index('<p id="status"')]
    placeholders = ''.join(f'<button hidden id="{i}"></button>' for i in
        'menuBack practiceTab tunerTab metroTab practice tuner metro oneMinuteChanges'.split())
    return ('<!doctype html><html><head><link href="/scale-practice.css"><link href="/one-minute-changes.css">'
            '</head><body><main><header><button id="changesBack">‹ Back</button><h1>Chord changes</h1></header>'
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
        if path == 'bar-changes.js':
            code = code.replace("if(r.phase==='connecting'){","if(r.phase==='connecting'){r.correction=parent.mobileTiming.seconds();")
            # WKWebView can stop advancing Web Audio while native capture is active.
            # Keep scoring, animation and count-in on the same monotonic timeline.
            code = code.replace('context.currentTime', 'performance.now()/1000')
            code = code.replace('await context.resume();', 'context.resume().catch(()=>{});')
            code = code.replace("const o=context.createOscillator()", """
 if(context.state!=='running')return;
 when=context.currentTime+Math.max(.005,when-performance.now()/1000);
 const o=context.createOscillator()""")
        if path == 'mic-practice.js':
            code = code.replace('let context, clicks = [], clock;', 'let context, clicks = [], clock, mobilePaused=false;')
            code = code.replace('function stop() {', "function stop() {\n    mobilePaused=false;if(context?.state==='suspended')context.resume();")
            code = code.replace("if (done) throw Error('Microphone audio stopped before the exercise finished.');",
                                "if (done) throw Error('Microphone audio stopped before the exercise finished.');\n        if(mobilePaused)continue;")
            code = code.replace('if (capture !== controller) return;', 'if (capture !== controller||mobilePaused) return;')
            hook = """
window.mobilePracticePause=async paused=>{
 if(!timing||!capture)return false;mobilePaused=paused;
 if(paused)await context.suspend();else await context.resume();return mobilePaused;
};
"""
            code = code.rsplit('})();',1)[0] + hook + '})();'
        if path == 'scale-practice.js':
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
    if name=='scale-practice':
        scripts.append((mobile_web/'scale-mobile.js').read_text())
    if name=='changes':
        scripts.append("document.getElementById('oneMinuteChanges').click()")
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
    styles += '<style>'+(mobile_web/'practice-layout.css').read_text()+'</style>'
    pages[name] = html.replace('</head>',styles+'</head>').replace('</body>',
        ''.join('<script>'+code+'\n</script>' for code in scripts)+'</body>')
art = {p.stem:'data:image/webp;base64,'+base64.b64encode(p.read_bytes()).decode()
       for p in sorted((root/'exercise-art').glob('*.webp'))}
bundle = 'window.practicePages='+json.dumps(pages)+';\nwindow.practiceArt='+json.dumps(art)+';\n'
icons = dict(re.findall(r'<button id="(\w+)"[^>]*class="practice-exercise[^"]*"[^>]*>(<svg.*?</svg>)', read('practice.html')))
bundle += 'window.practiceIcons='+json.dumps(icons)+';\n'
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
bundle += 'document.getElementById("songs").insertAdjacentHTML("beforeend",'+json.dumps(dialogs)+');\n'+viewer+'\n'
bundle += '\n'+read('timing-adjustment.js')+'\n'+read('guitar-strum-timing.js')+'\n'
output.parent.mkdir(parents=True,exist_ok=True)
if not output.exists() or output.read_text()!=bundle:
    output.write_text(bundle)
