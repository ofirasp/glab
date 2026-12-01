"""Saved lyric-hint readiness is read-only and tied to current audio/PDF."""
import json,os,socket,subprocess,tempfile,time,urllib.request,urllib.error
from pathlib import Path
repo=Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory(prefix='glab-lyric-status-api-') as temporary:
 root=Path(temporary);sid='11111111-1111-1111-1111-111111111111';folder=root/'library'/sid.replace('-','');folder.mkdir(parents=True)
 (folder/'original.pdf').write_bytes(b'%PDF-fixture');(folder/'original.mp3').write_bytes(b'unchanged audio')
 metadata=folder/'song.json';metadata.write_text(json.dumps(dict(id=sid,title='Test status',pages=1,pdfFile='original.pdf',audioFile='original.mp3',duration=12,notes='Keep notes',cues=[])))
 tools=root/'tools';tools.mkdir();extract=tools/'pdftotext';extract.write_text('#!/usr/bin/env python3\nprint(\'<doc><page width="100" height="100"><word xMin="10" yMin="10" xMax="20" yMax="15">C</word><word xMin="30" yMin="10" xMax="40" yMax="15">D</word></page></doc>\')\n');extract.chmod(0o755)
 with socket.socket() as s:s.bind(('127.0.0.1',0));port=s.getsockname()[1]
 env=dict(os.environ,GUITAR_SONG_LIBRARY=str(root/'library'),PATH=str(tools)+os.pathsep+os.environ['PATH'])
 with (root/'server.log').open('w') as log:
  process=subprocess.Popen([os.environ['GPL_TEST_DOTNET'],str(repo/'src/GuitarPracticeLab.Web/bin/Debug/net10.0/GuitarPracticeLab.Web.dll'),'--urls',f'http://127.0.0.1:{port}'],cwd=repo/'src/GuitarPracticeLab.Web',env=env,stdout=log,stderr=log)
  try:
   base=f'http://127.0.0.1:{port}/api/song-library/{sid}'
   def call(path,body=None):
    request=urllib.request.Request(base+path,data=json.dumps(body).encode() if body is not None else None,method='PUT' if body is not None else 'GET',headers={'Content-Type':'application/json'})
    with urllib.request.urlopen(request,timeout=20) as response:return json.load(response)
   for _ in range(100):
    try:context=call('/analysis-context');break
    except urllib.error.URLError:time.sleep(.1)
   assert context['lyricHintStatus']=='not-prepared' and context['lyricHintCount']==context['storedLyricHintCount']==0
   hints=[dict(time=i,pdfChordIndex=0,chord='C',ctcTime=i,asrTime=i) for i in [1,2,3]]
   call('/lyric-hints',dict(audioSha256=context['audioSha256'],sequenceSha256=context['sequenceSha256'],hints=hints))
   before=metadata.read_bytes();ready=call('/analysis-context');assert metadata.read_bytes()==before
   assert ready['lyricHintStatus']=='ready' and ready['lyricHintCount']==ready['storedLyricHintCount']==3
   for field in ['sequenceSha256','audioSha256']:
    data=json.loads(before);data['lyricHints'][field]='old';metadata.write_text(json.dumps(data));snapshot=metadata.read_bytes()
    stale=call('/analysis-context');assert stale['lyricHintStatus']=='outdated' and stale['lyricHintCount']==0 and stale['storedLyricHintCount']==3
    assert metadata.read_bytes()==snapshot and json.loads(snapshot)['notes']=='Keep notes'
   print('PASS no hints, current hints, changed PDF/audio and read-only status checks without modifying saved data')
  finally:process.terminate();process.wait(timeout=10)
