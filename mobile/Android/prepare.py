from pathlib import Path

source = Path('../App/Resources/Raw/wwwroot/index.html').read_text()
assert source.count('<head>') == 1
# Android WebView fetch cannot read file:///android_asset URLs.
pack = Path('obj/practice-pack.js')
practice = pack.read_text()
anchor = 'parent.fetch(new URL(path,parent.document.baseURI).href)'
assert practice.count(anchor) == 1, 'Check Android backing track asset routing'
pack.write_text(practice.replace(anchor, "parent.fetch('https://appassets.androidplatform.net/'+path)"))

source = source.replace('<head>', '<head><script src="android.js"></script>')
source = source.replace('Chord sheets, backing tracks and lessons', 'Follow chords and play with backing tracks')
source = source.replace(', such as <strong>iCloud Drive</strong>', ' using a provider that supports writable folders in Android Files')
source = source.replace('Makes the words follow the music.', 'Hebrew lyrics follow the singing. English timing is estimated.')
start = source.index('</form>', source.index('id="privacyDialog"')) + len('</form>')
end = source.index('</dialog>', start)
source = source[:start] + """
<h2>Android privacy</h2>
<p>Sharing, opening shared routine links and files, connecting storage and opening lesson links require adult approval. The date of birth check runs locally and is never saved or uploaded. Only share with trusted people. Keep personal details out of routine and song names. Parents can decline each request and disconnect sync in Settings.</p>
<p>Guitar Lab uses the microphone with your permission for tuning and practice feedback.
Google Play processes subscriptions. Payment details and subscription status stay out of your synced library. When you share a routine link, Guitar Lab sends the routine to bna.co.il. Anyone with the link can read it.
Audio is analyzed on this device. If you connect a shared folder, songs, notes, practice data (including My Progress) and settings are copied there. Anyone with folder access can read them.
You can choose images or use the camera to add a photo or scan a riff. Images and riffs are included in folder sync. Lesson links open outside Guitar Lab. Clearing app storage removes local copies and unsynced changes.</p>
""" + source[end:]
# Reuse the standard licence texts, without advertising iOS-only models.
start = source.index('<p>', source.index('id="licencesHeading"'))
end = source.index('</dialog>', start)
mit = source[source.index('Permission is hereby granted',start):source.index('</pre>',start)]
apache_start = source.index('Apache License\n',start)
apache = source[apache_start:source.index('</pre>',apache_start)]
spleeter = source.rindex('<details>',0,source.index('<strong>Spleeter</strong>',start))
spleeter = source[spleeter:source.index('</details>',spleeter)+len('</details>')]
assert 'Deezer SA' in spleeter and spleeter.count('Core ML') == 1
spleeter = spleeter.replace('Core ML','ONNX')
omni = source.rindex('<details>',0,source.index('<strong>Omnilingual ASR</strong>',start))
omni = source[omni:source.index('</details>',omni)+len('</details>')]
converted = 'converted to INT8 Core ML by aoiandroid'
assert 'Meta Platforms' in omni and omni.count(converted) == 1
omni = omni.replace(converted,'converted to ONNX by csukuangfj, then compressed for Guitar Lab')
source = source[:start] + spleeter + omni + f"""
<details><summary><strong>ONNX Runtime</strong><span>MIT</span></summary>
<p>Runs the vocal separation and lyric models on this device.</p><pre>MIT License

Copyright (c) Microsoft Corporation

{mit}</pre></details>
<details><summary><strong>NLayer</strong><span>MIT</span></summary>
<p>Decodes MP3 audio for offline analysis.</p><pre>MIT License

© Mark Heath 2026

{mit}</pre></details>
<details><summary><strong>PdfPig</strong><span>Apache 2.0</span></summary>
<p>Reads chord positions from PDF files. UglyToad and contributors.</p><pre>{apache}</pre></details>
""" + source[end:]
source = source.replace('Apple charges your account when you confirm.', 'Google Play charges your account when you confirm.').replace('at least 24 hours before renewal in App Store subscriptions.', 'before renewal in Google Play subscriptions.')
plans = Path('../App/Resources/Raw/wwwroot/plans.js').read_text()
plans = plans.replace('Checking with Apple', 'Checking with Google Play').replace('https://apps.apple.com/account/subscriptions','https://play.google.com/store/account/subscriptions?package=com.ofirasp.guitarlab').replace('https://www.apple.com/legal/internet-services/itunes/dev/stdeula/', 'https://play.google.com/about/play-terms/')
import sys
if sys.argv[1:2] == ['true']:
    anchor = "    $('planStatus').textContent="
    assert plans.count(anchor) == 1
    plans = plans.replace(anchor, Path('Preview/plan-switch.js').read_text() + '\n    return;\n' + anchor)
Path('obj/plans.js').write_text(plans)
source = source.replace('Audio is analyzed on this device.', 'Google Drive sync is optional. Sync uses files created by Guitar Lab. For imports, Android Files gives Guitar Lab access only to files you select. Disconnect in Settings to stop syncing. Your files stay in Drive. Audio is analyzed on this device.')
source = source.replace('Choose the same private cloud folder on each device. Guitar Lab creates a <strong>GuitarLab</strong> folder inside it or opens your existing library.', 'Connect the same Google account on each device to sync in <strong>My Drive / GuitarLab</strong>. Or choose a writable folder in Files.')
source = source.replace('<button id="cloudChoose">', '''<button id="cloudDrive">Connect Google Drive</button>
  <button id="driveDisconnect" hidden>Disconnect Google Drive</button>
  <button id="cloudChoose">''')
start=source.index('<button type="button" id="addPhone">')
end=source.index('<button type="button" id="addClose">', start)
source=source[:start]+"""<div id="fileHelp">
        <p>Select an MP3 from your phone or Google Drive.</p>
        <p>To include a chord sheet, lyrics or backing track, long-press the MP3 in Files, then select the matching PDF, TXT or backing MP3.</p>
        <p>For Song.mp3, use Song-backing.mp3 or backing.mp3.</p>
      </div>
      <button type="button" id="addPhone" aria-describedby="fileHelp"><svg aria-hidden="true" width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M3 18V5a1 1 0 0 1 1-1h6l2 3h7a1 1 0 0 1 1 1v2M3 19l3-9h17l-3 9H3Z"/></svg>Choose files</button>
      <button type="button" id="linkedImport" hidden>Browse synced folder</button>
      <p id="fileProgress" role="status" hidden></p>
      """+source[end:]
source=source.replace('id="importTitle">From my computer','id="importTitle">Browse synced folder')
source=source.replace('Choose a cloud folder you can also open on your computer using a provider that supports writable folders in Android Files','Choose a writable folder in Android Files')
source=source.replace('With cloud storage, you can also set up the folders and files on your PC. Cloud files can take a few minutes to arrive.', 'Cloud files can take a few minutes to arrive. To import from Google Drive, tap Choose files and select Drive in the Files menu.')
source=source.replace('Or choose a writable folder in Files.', 'Or choose a writable folder in Files. You can also add songs without syncing. In Songs, tap + and tap Choose files. Select Drive in the Files menu to import from Google Drive.')
source=source.replace('</head>', '''<style>
.cloudActions #driveDisconnect,.cloudActions #cloudChoose{background:#20354a;border-color:#49627c}
#songs #addSong #fileHelp p{font-size:14px;line-height:1.42;color:#bed0e4;margin:0 0 8px}
#songs #addSong #fileHelp p:first-child{font-size:16px;color:#eef5ff}
#songs #addSong #addStart #addPhone{display:flex;align-items:center;justify-content:center;gap:9px;min-height:50px;padding:10px 14px;background:#2465ac;border:1px solid #79baff;color:white;font-size:17px;font-weight:750}
#songs #addSong #addPhone>svg{margin:0;flex:none}
#songs #addSong #addStart #addPhone:active{background:#184a83}
#songs #addSong #addStart #addClose{background:transparent;border-color:#49627c}
#songs #addSong #linkedImport{background:none;border:none;color:#a8d3ff}
</style></head>''')
source=source.replace('<input id="addTitle"', '<p id="addBacking" hidden></p><input id="addTitle"')
add = Path('../App/Resources/Raw/wwwroot/add-song.js').read_text()
add = add.replace("audio=data;", "audio=data;note('addBacking',data.backing?'Backing track · '+data.backing:'');")
add = add.replace("el('addAudioName').textContent='Choose MP3';","note('addBacking','');el('addAudioName').textContent='Choose MP3';")
add = add.replace("el('addPhone').onclick=form;", """el('addPhone').onclick=()=>{
    clear();
    send('drivePick');
  };""").replace("el('addComputer').onclick=", "el('linkedImport').onclick=")
add = add.replace("'On this '+AddSong.device", "'Review song'")
add = add.replace("start(){clear();show('start');},", """start(){clear();el('fileProgress').hidden=true;show('start');},
    review(files){
      form();
      for(const file of files)this.receive(file);
    },""")
add = add.replace("else show('start');", "else {clear();show('start');}")
add = add.replace("if(waiting)e.preventDefault();", "if(waiting||el('addPhone').disabled)e.preventDefault();")
assert "review(files)" in add and "send('drivePick')" in add
Path('obj/add-song.js').write_text(add)
songs = Path('../App/Resources/Raw/wwwroot/songs.js').read_text()
def patch_song(anchor, replacement):
    global songs
    assert songs.count(anchor)==1, anchor
    songs=songs.replace(anchor,replacement)
patch_song("let choosingCloud=false,cloudFolder='';", "let choosingCloud=false,cloudFolder='';\n"+Path('drive.js').read_text())
patch_song("['cloudChoose','cloudLater']", "['cloudDrive','driveDisconnect','cloudChoose','cloudLater']")
patch_song("cloudPractice.connect(linked?data.library:'');", "driveState(data);cloudPractice.connect(linked?data.library:'');")
patch_song("el('addPhoneName').textContent='On this '+AddSong.device;", "el('linkedImport').hidden=!linked||data.drive;")
patch_song("Choose a cloud folder you can also open on your computer.", "Choose a writable folder in Android Files.")
patch_song("if(type==='cloudState'){", """if(type==='fileLoading'||type==='fileFailure'){
      fileProgress(type==='fileLoading',data);
      return;
    }
    if(type==='driveFiles'){
      fileProgress(false,'');
      if(adding.open)adding.review(data);
      return;
    }
    if(type==='cloudState'){""")
assert 'My Drive / GuitarLab' in source and 'From my computer' not in source and 'id="cloudDrive"' in source
Path('obj/songs.js').write_text(songs)
Path('obj/index.html').write_text(source)
neck = Path('../../src/GuitarPracticeLab.Web/wwwroot/guitar-neck-surface.js').read_text()
Path('obj/guitar-neck-surface.js').write_text(neck.replace('/guitar-art/', 'guitar-art/'))

# Render the fixed demo PDFs once, without depending on the device PDF renderer.
import os
import subprocess
import tempfile
import zipfile
with tempfile.TemporaryDirectory() as tmp, zipfile.ZipFile('obj/sheets.zip','w') as sheets:
    env = os.environ.copy()
    if Path('/System/Library/Fonts').exists() and not env.get('FONTCONFIG_FILE'):
        config = Path(tmp)/'fonts.conf'
        config.write_text(f'<fontconfig><dir>/System/Library/Fonts/Supplemental</dir><cachedir>{tmp}</cachedir></fontconfig>')
        env['FONTCONFIG_FILE'] = str(config)
    for pdf in Path('../App/DemoSongs').glob('*/v1/chords.pdf'):
        song = pdf.parent.parent.name
        subprocess.run(['pdftoppm','-scale-to','2000','-jpeg','-jpegopt','quality=92',
                        str(pdf),str(Path(tmp)/song)],check=True,env=env)
        pages = sorted(Path(tmp).glob(song+'-*.jpg'))
        assert pages
        for page in pages:
            number = int(page.stem.split('-')[-1])
            sheets.write(page, f'{song}/{number}.jpg')
