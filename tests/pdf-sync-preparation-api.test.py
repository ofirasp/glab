"""Prepare PDF sync on the Pi server using the real shared JavaScript matcher."""
import json,os,socket,subprocess,tempfile,time,urllib.request,urllib.error
from pathlib import Path
repo=Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory(prefix='glab-auto-sync-') as temporary:
 root=Path(temporary);sid='11111111-1111-1111-1111-111111111111';folder=root/'library'/sid.replace('-','');folder.mkdir(parents=True)
 saved=dict(id=sid,title='Practice',pages=1,pdfFile='original.pdf',pdfHash='pdf-v1',audioFile='original.mp3',duration=12,updated='2026-11-30T00:00:00Z',notes='Keep notes',cues=[dict(time=1,page=1,position=.3,zoom=1,label='Keep Follow')],chordAnalysis=dict(shift=0,changes=[dict(time=0,name='C'),dict(time=4,name='G')],corrected=True))
 metadata=folder/'song.json';metadata.write_text(json.dumps(saved));(folder/'original.pdf').write_bytes(b'%PDF-fixture');before=metadata.read_bytes()
 tools=root/'tools';tools.mkdir();extract=tools/'pdftotext';xml='<doc><page width="100" height="100"><word xMin="10" yMin="10" xMax="15" yMax="15">C</word><word xMin="30" yMin="10" xMax="35" yMax="15">G</word></page></doc>'
 extract.write_text('#!/usr/bin/env python3\nprint('+repr(xml)+')\n');extract.chmod(0o755)
 with socket.socket() as sock:sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
 env=dict(os.environ,GUITAR_SONG_LIBRARY=str(root/'library'),PATH=str(tools)+os.pathsep+os.environ['PATH'])
 with (root/'server.log').open('w') as log:
  process=subprocess.Popen([os.environ['GPL_TEST_DOTNET'],str(repo/'src/GuitarPracticeLab.Web/bin/Debug/net10.0/GuitarPracticeLab.Web.dll'),'--urls',f'http://127.0.0.1:{port}'],cwd=repo/'src/GuitarPracticeLab.Web',env=env,stdout=log,stderr=log)
  try:
   base=f'http://127.0.0.1:{port}/api/song-library/{sid}'
   def call(path,body=None,method='GET',expected=200):
    req=urllib.request.Request(base+path,data=json.dumps(body).encode() if body is not None else None,method=method,headers={'Content-Type':'application/json'})
    try:r=urllib.request.urlopen(req,timeout=30)
    except urllib.error.HTTPError as e:r=e
    with r:value=json.load(r);assert r.status==expected,(r.status,value);return value
   for _ in range(100):
    try:call('/pdf-sync?key=guitar-auto-pdf-test');break
    except urllib.error.URLError:time.sleep(.1)
   prepared=call('/prepare-pdf-sync',{},'POST');assert prepared==dict(saved=True,kept=False,total=2,aligned=2,toCheck=0)
   statefile=next(folder.glob('guitar-auto-pdf-*.json'));key=statefile.stem;state=call('/pdf-sync?key='+key);assert state['mode']=='auto' and state['anchors']=={}
   with urllib.request.urlopen(f'http://127.0.0.1:{port}/api/song-library') as response:browser_song=json.load(response)[0]
   browser_pages=call('/chords');browser_plan=json.loads(subprocess.check_output([os.environ['GUITAR_PDF_SYNC_NODE'],str(repo/'src/GuitarPracticeLab.Web/wwwroot/pdf-sync-runner.cjs')],input=json.dumps(dict(song=browser_song,pages=browser_pages)).encode()))
   assert browser_plan['key']==key,'Prepared sync must load under the exact identity used by the browser'
   assert metadata.read_bytes()==before
   state.update(anchors={'0':'1:0'},skips={'1':True},repeats=[dict(source=0,time=2)],mode='manual')
   call('/pdf-sync?key='+key,{'state':state},'PUT');assert call('/prepare-pdf-sync',{},'POST')==dict(saved=False,kept=True)
   assert call('/pdf-sync?key='+key)==state and metadata.read_bytes()==before
   saved['chordAnalysis']['changes'][0]['time']=.5;metadata.write_text(json.dumps(saved));assert call('/prepare-pdf-sync',{},'POST')['saved'];assert len(list(folder.glob('guitar-auto-pdf-*.json')))==2
   saved['chordAnalysis']=None;metadata.write_text(json.dumps(saved));assert 'Analyze chords' in call('/prepare-pdf-sync',{},'POST',400)['message']
   print('PASS server-run matching, browser-compatible persisted Auto state, manual-state preservation, analysis identity changes, no-analysis rejection and unchanged song metadata')
  finally:process.terminate();process.wait(timeout=10)
