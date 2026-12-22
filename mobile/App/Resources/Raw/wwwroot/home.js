let menuGroup='main';
function menu(group) {
    menuGroup=group;
    $('practiceGuide').hidden=group!=='practice';
    for (const name of ['main','tool','practice']) $(name+'Tiles').hidden=group!==name;
    $('menuTitle').textContent={main:'Guitar Lab',tool:'Tools',practice:'Practice'}[group];
    $('menuBack').hidden=group==='main';
}
$('toolsTab').onclick=()=>menu('tool');
$('practiceTab').onclick=()=>menu('practice');
$('menuBack').onclick=()=>menu('main');
function showHome() {
    stopMetro();
    if (!mapScreen.hidden) {
        if (micSwitch.checked) {
            micSwitch.checked = false;
            micSwitch.dispatchEvent(new Event('change'));
        }
        $('explore').click(); // cancel pending quiz questions and note playback
    }
    currentPage = 'home';
    mapScreen.hidden = $('metro').hidden = true;
    $('homeMenu').hidden = false;
    window.scrollTo(0,0);
    window.resumePractice?.();
}
function openMap(mode) {
    currentPage = 'map';
    $('homeMenu').hidden = true;
    mapScreen.hidden = false;
    $(mode).click();
    fitBoard();
}
$('fretboardMap').onclick = () => openMap('explore');
$('openTuner').onclick = () => $('tunerTab').click();
$('mapBack').onclick = $('metroBack').onclick = showHome;
$('metroTab').onclick = () => {
    currentPage = 'metro';
    $('homeMenu').hidden = true;
    $('metro').hidden = false;
};

// Schedule the Pi's four-beat pattern on the audio clock. Render the pulse
// against the same timestamps, without using screen frames to time the clicks.
const bars = [...$('beats').children];
const ticks = new Set();
let run = 0, playing = false, scheduler, frame, nextClick, beatIndex;
const pulses = [];
function stopMetro() {
    run++;
    playing = false;
    clearInterval(scheduler);
    cancelAnimationFrame(frame);
    for (const osc of ticks) osc.stop();
    ticks.clear();
    pulses.length = 0;
    bars.forEach(bar => bar.classList.remove('on'));
    $('start').textContent = 'Start';
    $('start').classList.remove('playing');
}
function scheduleClicks() {
    const now = ctx.currentTime;
    if (nextClick < now) nextClick = now + .015; // never burst after a stall
    while (nextClick < now + .12) {
        const osc = ctx.createOscillator(), gain = ctx.createGain();
        osc.frequency.value = beatIndex === 0 ? 1200 : 800;
        gain.gain.setValueAtTime(0, nextClick);
        gain.gain.linearRampToValueAtTime(.15, nextClick + .005);
        gain.gain.exponentialRampToValueAtTime(.001, nextClick + .045);
        osc.connect(gain).connect(ctx.destination);
        ticks.add(osc);
        osc.onended = () => { ticks.delete(osc); osc.disconnect(); gain.disconnect(); };
        osc.start(nextClick);
        osc.stop(nextClick + .065);
        pulses.push({time:nextClick, index:beatIndex});
        nextClick += 60 / Number($('slider').value);
        beatIndex = (beatIndex + 1) % 4;
    }
}
function displayPulse() {
    const now = ctx.currentTime;
    while (pulses.length && pulses[0].time + .1 <= now) pulses.shift();
    const active = pulses.length && pulses[0].time <= now ? pulses[0].index : -1;
    bars.forEach((bar,i) => bar.classList.toggle('on',i === active));
    frame = requestAnimationFrame(displayPulse);
}
function tempo(value) {
    $('slider').value = Math.max(40,Math.min(220,value));
    $('tempo').textContent = $('slider').value;
}
$('slider').oninput = event => tempo(event.target.valueAsNumber);
$('minus').onclick = () => tempo($('slider').valueAsNumber - 5);
$('plus').onclick = () => tempo($('slider').valueAsNumber + 5);
$('start').onclick = async () => {
    if (playing) return stopMetro();
    const token = ++run;
    playing = true;
    try {
        await audio();
        if (token !== run) return;
        if (document.hidden || currentPage !== 'metro') return stopMetro();
        $('metroStatus').textContent = '4 beats per bar · accented first beat';
        $('start').textContent = 'Stop';
        $('start').classList.add('playing');
        beatIndex = 0;
        nextClick = ctx.currentTime + .05;
        scheduleClicks();
        scheduler = setInterval(scheduleClicks,25);
        displayPulse();
    } catch (error) {
        if (token === run) {
            stopMetro();
            $('metroStatus').textContent = 'Could not play audio: ' + error.message;
        }
    }
};
document.addEventListener('visibilitychange', () => { if (document.hidden) stopMetro(); });
window.addEventListener('pagehide', stopMetro);

$('openLicences').onclick=()=>{
    const licences=$('licencesDialog');
    licences.showModal();
    licences.scrollTop=0;
};
