// Ask WebKit for media playback before the first Web Audio note.
try {
    if (navigator.audioSession) navigator.audioSession.type = 'playback';
} catch (error) {
    console.warn('Web audio session unavailable', error);
}

// A backgrounded WKWebView can report "running" while producing silent tones.
// Rebuild on the next user gesture, without starting playback on foreground.
let toneGeneration = 0;
const toneContexts = new WeakMap();
let reclaimOutput = false;
window.invalidateToneAudio = () => { toneGeneration++; reclaimOutput = true; };
navigator.audioSession?.addEventListener?.('statechange', () => {
    if (navigator.audioSession.state === 'interrupted') window.invalidateToneAudio();
});
document.addEventListener('visibilitychange', () => {
    window.invalidateToneAudio();
});
window.addEventListener('pagehide', window.invalidateToneAudio);
window.toneContext = (previous, Context = AudioContext) => {
    if (previous && toneContexts.get(previous) === toneGeneration &&
        previous.state !== 'closed' && previous.state !== 'interrupted') return previous;
    if (previous && previous.state !== 'closed') previous.close().catch(() => {});
    // Re-request WebKit output inside the user gesture, preserving microphone mode.
    if (reclaimOutput && navigator.audioSession) {
        reclaimOutput = false;
        try {
            const session = navigator.audioSession;
            if (!window.guitarInput && session.type !== 'play-and-record') {
                session.type = 'auto';
                session.type = 'playback';
            }
        } catch (error) { console.warn('Cannot restore WebKit audio', error); }
    }
    const next = new Context();
    next.addEventListener?.('statechange', () => {
        if (next.state === 'interrupted') {
            toneContexts.delete(next);
            reclaimOutput = true;
        }
    });
    toneContexts.set(next, toneGeneration);
    return next;
};

// Preserve the shared renderer's note events and accessibility labels.
// Space the six strings for touch instead of scaling down the Pi's wide SVG.
const board = document.getElementById('mapBoard');
function fitBoard() {
    const svg=board.querySelector('svg');
    if(!svg||!board.clientWidth||!board.clientHeight||!window.GuitarNeckSurface)return;
    const width=board.clientWidth,height=board.clientHeight;
    const first=Number(document.getElementById('range').textContent.split('–')[0])||0;
    const open=first===0,nut=open?82:20,count=open?4:5;
    const top=38,gap=(height-58)/5,step=(width-nut-12)/count;
    const groups=[...svg.querySelectorAll('g[data-fret]')];
    svg.replaceChildren();svg.setAttribute('viewBox',`0 0 ${width} ${height}`);
    GuitarNeckSurface.draw(svg,{width,top,gap,head:nut-20,nut,count,first:open?1:first,animate:false});
    const set=(node,attrs)=>{for(const [key,value]of Object.entries(attrs))node.setAttribute(key,value);};
    for(const group of groups){
        const f=Number(group.dataset.fret),string=Number(group.dataset.string);
        const cy=top+(5-string)*gap,cx=f===0?nut-23:nut+(f-Math.max(first,1)+.5)*step;
        const cell=f===0?44:step,r=Math.min(17,gap/2-2,cell/2-2);
        set(group.querySelector('rect'),{x:cx-cell/2,y:cy-gap/2,width:cell,height:gap});
        set(group.querySelector('circle'),{cx,cy,r});
        set(group.querySelector('text'),{x:cx,y:cy+4,'font-size':Math.min(15,Math.max(12,r))});
        svg.append(group);
    }
}
new MutationObserver(fitBoard).observe(board, {childList:true});
new ResizeObserver(fitBoard).observe(board);
fitBoard();

// Local adapter for the shared quiz. Only pitch values cross the native bridge.
let micSequence = 0;
function micMessage() { return document.getElementById(currentPage === 'tuner' ? 'status' : 'mapMessage'); }
const micSwitch = document.getElementById('mapMic');
const bridge = window.webkit?.messageHandlers?.guitarMic;
micSwitch.checked = false;
function audioMode(type) {
    try { if (navigator.audioSession) navigator.audioSession.type = type; }
    catch (error) { console.warn('Audio session unavailable', error); }
}
window.PiMicrophone = {
    // Keep Pi tuning definitions, replacing its network services with native capture.
    guitarTunings: window.PiMicrophone.guitarTunings,
    remember() {},    midi: window.PiMicrophone.midi,
    noteName: window.PiMicrophone.noteName,
    load(select) {
        micMessage().textContent = 'Starting microphone…';
        if (!bridge) throw Error('Microphone requires the Guitar Lab app.');
        select.replaceChildren(new Option('Device microphone', 'local'));
        return { available:true };
    },
    listen(device, signal, report) {
        return new Promise((resolve, reject) => {
            const id = ++micSequence;
            let last = performance.now();
            const check = setInterval(() => {
                if (performance.now() - last > 30000) finish('Microphone paused. Turn Use mic back on.');
            }, 2000);
            function finish(error) {
                clearInterval(check);
                signal.removeEventListener('abort', stop);
                delete window.guitarInput;
                bridge.postMessage('0');
                audioMode('playback');
                if (error) { reject(Error(error)); }
                else resolve();
            }
            const stop = () => finish();
            signal.addEventListener('abort', stop, {once:true});
            window.guitarInput = (session, value) => {
                if (session !== id || signal.aborted) return;
                last = performance.now();
                if (value === -2) finish('Allow microphone access in Settings → Apps → Guitar Lab.');
                else if (value < -1) finish('Microphone unavailable. Try turning Use mic on again.');
                else if (value === -1) micMessage().textContent = 'Listening · Pluck one string at a time';
                else if (currentPage !== "tuner" || performance.now() > ignoreToneUntil) report(value / 100);
            };
            micMessage().textContent = 'Starting microphone…';
            audioMode('auto');
            bridge.postMessage(String(id));
        });
    }
};
