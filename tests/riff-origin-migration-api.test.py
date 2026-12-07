"""Test retroactive beat origins on a temporary library, never live songs."""
import copy,json,os,socket,subprocess,tempfile,time,urllib.request,urllib.error
from pathlib import Path
repo=Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory(prefix='glab-riff-origin-') as tmp:
 root=Path(tmp);library=root/'library';sid='11111111-1111-1111-1111-111111111111'
 folder=library/sid.replace('-','');folder.mkdir(parents=True)
 legacy=dict(id='22222222-2222-2222-2222-222222222222',name='Legacy',file='riff.pdf',pages=1,start=28.64,end=33.78,bpm=74.5,beatsPerBar=4,revision=7,reviewed=False,draftVersion=3,extractionMessage='Keep diagnostic',futureField={'keep':True},notes=[dict(beat=b,string=i+1,fret=i,length=.25,technique='hammer' if i==1 else '',spot=dict(page=1,x=.1,y=.2,width=.03,height=.04)) for i,b in enumerate([2.5,2.5,3,4.25])])
 zero=dict(copy.deepcopy(legacy),id='33333333-3333-3333-3333-333333333333',notes=[dict(legacy['notes'][0],beat=0)])
 empty=dict(copy.deepcopy(legacy),id='44444444-4444-4444-4444-444444444444',notes=[])
 metadata=dict(id=sid,title='Keep title',pdfFile='main.pdf',pages=1,audioFile='original.mp3',duration=60,updated='2026-12-01T00:00:00Z',notes='Keep notes',cues=[dict(time=3,page=1,position=.2)],riffs=[legacy,zero,empty],futureSongField={'keep':[1,2]})
 path=folder/'song.json';original=json.dumps(metadata,ensure_ascii=False,indent=3).encode();path.write_bytes(original)
 (folder/'riff.pdf').write_bytes(b'%PDF-reference');(folder/'main.pdf').write_bytes(b'%PDF-main');(folder/'original.mp3').write_bytes(b'audio')
 with socket.socket() as sock:sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
 env=dict(os.environ,GUITAR_SONG_LIBRARY=str(library),GUITAR_RECORDINGS_ROOT=str(root/'recordings'))
 with (root/'log').open('w') as log:
  process=subprocess.Popen([os.environ['GPL_TEST_DOTNET'],str(repo/'src/GuitarPracticeLab.Web/bin/Debug/net10.0/GuitarPracticeLab.Web.dll'),'--urls',f'http://127.0.0.1:{port}'],cwd=repo/'src/GuitarPracticeLab.Web',env=env,stdout=log,stderr=log)
  try:
   def call(suffix='',body=None,method='GET'):
    req=urllib.request.Request(f'http://127.0.0.1:{port}/api/song-library'+suffix,method=method,data=json.dumps(body).encode() if body is not None else None,headers={'Content-Type':'application/json'})
    with urllib.request.urlopen(req,timeout=10) as response:return json.load(response)
   for _ in range(100):
    try:call();break
    except urllib.error.URLError:time.sleep(.1)
   assert len(call())==1,'Recovery copies must not appear as duplicate songs'
   saved=json.loads(path.read_text());part=saved['riffs'][0]
   assert [n['beat'] for n in part['notes']]==[0,0,.5,1.75]
   assert part['revision']==8
   restored=copy.deepcopy(part);restored['revision']=legacy['revision']
   for note,old in zip(restored['notes'],legacy['notes']):note['beat']=old['beat']
   assert restored==legacy,'Only beats and revision may change in the riff'
   assert saved['riffs'][1:]==[zero,empty]
   for key in metadata:
    if key not in ('riffs','updated'):assert saved[key]==metadata[key],key
   backups=list(folder.glob('riff-origin-backups/*/song.json.before'));assert len(backups)==1 and backups[0].read_bytes()==original
   snapshot=path.read_bytes()
   for _ in range(2):assert call('/riffs/start-at-zero',{},'POST')==dict(songs=0,riffs=0,notes=0,skipped=[])
   assert path.read_bytes()==snapshot and len(list(folder.glob('riff-origin-backups/*/song.json.before')))==1
   try:call('/'+sid+'/riffs/'+legacy['id'],legacy,'PUT');raise AssertionError('Stale edit accepted')
   except urllib.error.HTTPError as error:assert error.code==409
   assert (folder/'riff.pdf').read_bytes()==b'%PDF-reference'
   print('PASS retroactive migration: 2.5→0, simultaneous notes, relative spacing, exact recovery copy, unknown fields, A–B/tempo/lengths/techniques/highlights, untouched zero/empty riffs, stale revision protection and repeated no-op runs')
  finally:process.terminate();process.wait(timeout=10)
