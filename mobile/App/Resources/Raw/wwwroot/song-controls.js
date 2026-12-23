(() => {
  const paths={
    sharePdf:'M12 15V2M7 7l5-5 5 5M7 10H4v11h16V10h-3',
    trash:'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7',
    importSong:'M12 5v14M5 12h14',
    info:'M12 2a10 10 0 1 1-.01 0M12 11v6M12 7v.5',
    bar:'M4 3v18M8 6v12M14 9v6M20 9v6',
    done:'M3 12l6 6L21 5', palette:'M12 3a9 9 0 1 0 0 18c5 0-3-7 4-7s5-11-4-11ZM7 11v.5M11 7v.5M16 9v.5',
    chords:'M3 4h18v16H3zM9 4v16M15 4v16M3 12h18M6 7v1M12 15v1',
    up:'M4 12h16M12 4v16',down:'M4 12h16',
    expand:'M5 9l7 7 7-7', collapse:'M5 15l7-7 7 7',
    edit:'M3 6h18M3 12h18M3 18h18M8 4v4M16 10v4M10 16v4',
    back:'M20 12H4M11 5l-7 7 7 7',
    folder:'M2 7V5h8l2 2h10v13H2V7ZM2 10h20',
    sync:'M21 10a9 9 0 0 0-16-4L3 9m0-6v6h6m-6 5a9 9 0 0 0 16 4l2-3m0 6v-6h-6',
    neck:'M3 3h18v18H3zM8 3v18M16 3v18M3 9h18M3 15h18M12 11v2',
    sheet:'M5 2h10l4 4v16H5zM9 10h6M9 14h6M9 18h4',
    notes:'M14 3H5v18h14v-9M9 8h3M9 12h2M9 16h4M14 9l6-6 2 2-6 6-3 1z',
    play:'M6 3l14 9-14 9z', pause:'M7 4v16M17 4v16',
    follow:'M12 2v4m0 12v4M2 12h4m12 0h4M12 5a7 7 0 1 1-.01 0M12 11v2',
    soloVoice:'M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0zM5 10v1a7 7 0 0 0 14 0v-1M12 18v4M8 22h8',
    mic:'M11 6a3 3 0 1 1-6 0 3 3 0 1 1 6 0M2 21v-3a6 6 0 0 1 12 0v3M18 7a2 2 0 0 1 4 0v4a2 2 0 0 1-4 0zM16 10v2a4 4 0 0 0 8 0v-2M20 16v5M17 21h6',
    match:'M4 3h12v17H4zM8 3v17M12 3v10M4 8h12M4 13h9M15 17l3 3 5-6M8 9v2',
    start:'M4 5v14M20 5L8 12l12 7z',
    reverse:"M22 5L12 12l10 7zM12 5L2 12l10 7z",
    fast:'M2 5l10 7-10 7zM12 5l10 7-10 7z',
    sound:'M3 9h4l5-5v16l-5-5H3zM16 8q4 4 0 8m3-11q6 7 0 14',
    timer:'M12 5a8.5 8.5 0 1 1-.01 0M9 2h6M12 5V2m0 7v5l3 1',
    close:'M5 5l14 14M5 19L19 5',
    skip:'M4 5l12 7-12 7zM19 5v14',
    loop:'M4 10V7h15l-3-3m3 3-3 3m4 4v3H5l3 3m-3-3 3-3',
    rewind:'M4 10a8.5 8.5 0 1 1 1 7M4 4v6h6'
  };
  window.songIcon=(id,key,label,off=false,badge='')=>{
    const button=document.getElementById(id);
    if (button.title===label && button.querySelector('svg')) return;
    button.title=label;button.setAttribute('aria-label',label);
    button.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+paths[key]+'"/>'+
      (off?'<path stroke="#ffb18a" d="M3 3l18 18"/>':'')+
      (badge?'<text x="12" y="16" text-anchor="middle">'+badge+'</text>':'')+'</svg>';
  };
  for(const args of [
    ['songBack','back','Back'],['songImport','importSong','Add song'],['importInfo','info','How to add files'],
    ['notesButton','notes','Notes'],['follow','follow','Follow sheet'],['restart','start','Restart'],['chordMatch','match','Chord match'],
    ['countCancel','close','Cancel countdown'],['rewind','fast','Back five seconds'],
    ['forwardSong','fast','Forward five seconds']
  ]) songIcon(...args);
})();
(() => {
  const byId=id=>document.getElementById(id);
  for(const args of [
    ['songGuide','info','Song controls'],['guideClose','close','Close guide'],
    ['sharePdf','sharePdf','Share PDF'],['chordListButton','chords','Song chords'],['paperColor','palette','Toggle PDF colors'],

    ['closeNotes','close','Close notes']
  ]) songIcon(...args);
  const guide=byId('iconGuide'), rows=byId('guideRows');
  function group(title,items){
    const heading=document.createElement('h3');
    heading.textContent=title;rows.append(heading);
    for(const [key,description] of items){
      const line=document.createElement('div'), icon=document.createElement('span');
      icon.id='guide-'+key;
      line.append(icon,description);rows.append(line);
      songIcon(icon.id,key,description);
    }
  }
  group('Song & notes',[
    ['info','Open this guide. Some tools depend on the song.'],
    ['back','Return to the library.'],['notes','Open notes, images and riffs. In Riffs, tap the view button to cycle views, the pencil to edit, or + to add a tab or image.'],
    ['done','Finish editing or confirm a saved bar.'],['edit','Edit chords and timing.'],
    ['neck','Show Chord Focus.'],['sheet','Return to the PDF. Use the title dropdown to switch available versions.'],
    ['expand','Tap the handle at the top of the PDF or lyrics to show timing and sheet tools.'],['collapse','Hide the tools.'],['close','Close the panel or cancel the countdown.']
  ]);
  group('Timing & PDF',[
    ['bar','Allow timing changes, then tap on beat 1. After a minute without tapping, confirm again. Hold to restore original bar timing.'],['chords','See the chords in this song.'],
    ['sharePdf','Share the displayed PDF file with Pro.'],
    ['palette','Switch between original and lyric colors.'],['timer','Toggle the five-second count-in.'],
    ['loop','Tap to set A, tap again to set B, then tap to clear the loop.'],
    ['sheet','Pinch to zoom. Drag to scroll.'],['follow','Follow playback on a timed sheet.']
  ]);
  group('Playback',[
    ['match','Check played chords using the microphone. During playback, tap to pause and return to the start, then press Play.'],['start','Restart the song.'],
    ['reverse','Go back five seconds.'],['play','Play the song or riff.'],
    ['pause','Pause playback.'],['fast','Go forward five seconds.'],
    ['mic','Cycle through Original, Backing Track and Vocals Only. Reprocess older songs to add vocals.'],
    ['sound','Mute or unmute. Adjust volume with the slider.']
  ]);
  rows.append('Drag the time slider to seek. Use 1× to change speed.');
  byId('songGuide').onclick=()=>{guide.showModal();rows.scrollTop=0;};
  byId('guideClose').onclick=()=>guide.close();
})();
