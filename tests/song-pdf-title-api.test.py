"""Renaming an identical replacement PDF updates its title/stem without resetting edits."""
import json,os,socket,subprocess,tempfile,time,urllib.request,urllib.error,hashlib
from pathlib import Path
repo=Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory(prefix='glab-title-pdf-') as temporary:
 root=Path(temporary);sid='11111111-1111-1111-1111-111111111111';folder=root/'library'/sid.replace('-','');folder.mkdir(parents=True);pdf=b'%PDF-fixture';(folder/'original.pdf').write_bytes(pdf)
 analysis=dict(shift=0,corrected=True,changes=[dict(time=0,name='C')]);cue=dict(time=1,page=1,position=.2,zoom=1,label='Keep Follow')
 metadata=folder/'song.json';metadata.write_text(json.dumps(dict(id=sid,title='Legacy title',pdfStem='Legacy filename',pdfHash=hashlib.sha256(pdf).hexdigest().upper(),pdfFile='original.pdf',pages=1,duration=20,notes='Keep notes',cues=[cue],chordAnalysis=analysis)))
 tools=root/'tools';tools.mkdir();info=tools/'pdfinfo';info.write_text('#!/bin/sh\necho "Pages: 1"\n');info.chmod(0o755)
 with socket.socket() as sock:sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
 env=dict(os.environ,GUITAR_SONG_LIBRARY=str(root/'library'),GUITAR_RECORDINGS_ROOT=str(root/'recordings'),PATH=str(tools)+os.pathsep+os.environ['PATH'])
 with (root/'server.log').open('w') as log:
  process=subprocess.Popen([os.environ['GPL_TEST_DOTNET'],str(repo/'src/GuitarPracticeLab.Web/bin/Debug/net10.0/GuitarPracticeLab.Web.dll'),'--urls',f'http://127.0.0.1:{port}'],cwd=repo/'src/GuitarPracticeLab.Web',env=env,stdout=log,stderr=log)
  try:
   base=f'http://127.0.0.1:{port}/api/song-library'
   for _ in range(100):
    try:
     with urllib.request.urlopen(base) as response:baseline=json.load(response)[0]
     break
    except urllib.error.URLError:time.sleep(.1)
   request=urllib.request.Request(base+'/'+sid+'/pdf?name=New%20Song%20Title.pdf&rename=true&keepCues=true',data=pdf,method='POST',headers={'Content-Type':'application/octet-stream'})
   with urllib.request.urlopen(request) as response:song=json.load(response)
   assert song['id']==sid and song['title']==song['pdfStem']=='New Song Title'
   saved=json.loads(metadata.read_text());assert song['chordAnalysis']==baseline['chordAnalysis'] and song['cues']==baseline['cues'] and saved['notes']=='Keep notes' and saved['pdfFile']=='original.pdf'
   assert len(list((root/'library').iterdir()))==1
   print('PASS title/stem replacement keeps the existing song identity, identical PDF, manual chord corrections, notes and Follow cues')
  finally:process.terminate();process.wait(timeout=10)
