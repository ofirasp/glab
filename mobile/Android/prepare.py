from pathlib import Path

source = Path('../App/Resources/Raw/wwwroot/index.html').read_text()
assert source.count('<head>') == 1
source = source.replace('<head>', '<head><script src="android.js"></script>')
source = source.replace('Chord sheets, backing tracks and lessons', 'Follow chords and play with backing tracks')
source = source.replace(', such as <strong>iCloud Drive</strong>', ' using a provider that supports writable folders in Android Files')
source = source.replace('Makes the words follow the music.', 'Hebrew lyrics follow the singing. English timing is estimated.')
start = source.index('</form>', source.index('id="privacyDialog"')) + len('</form>')
end = source.index('</dialog>', start)
source = source[:start] + """
<h2>Android privacy</h2>
<p>Guitar Lab uses the microphone with your permission for tuning and practice feedback.
Google Play processes subscriptions. Payment details and subscription status stay out of your synced library. When you share a routine link, Guitar Lab sends the routine to bna.co.il. Anyone with the link can read it.
Audio is analyzed on this device. If you connect a shared folder, songs, notes, practice data and settings are copied there. Anyone with folder access can read them.
You can choose images or use the camera to add a photo or scan a riff. Images and riffs are included in folder sync. Lesson links open outside Guitar Lab. Clearing app storage removes local copies and unsynced changes.</p>
""" + source[end:]
source = source.replace('Choose the same private cloud folder on each device.', 'Choose the same private cloud folder on each device. In Android Files, choose a provider that lets you create and rename files. A local folder stays on this device.')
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
Path('obj/plans.js').write_text(plans)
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
