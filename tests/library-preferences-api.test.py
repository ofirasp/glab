"""Persistent library favourites/history/order in an isolated temporary library."""
import concurrent.futures,json,os,socket,subprocess,tempfile,time,urllib.request,urllib.error
from pathlib import Path
repo=Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory(prefix='glab-library-prefs-') as tmp:
 root=Path(tmp);library=root/'library';ids=['11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222']
 original={}
 for i,sid in enumerate(ids):
  folder=library/sid.replace('-','');folder.mkdir(parents=True)
  metadata=folder/'song.json';metadata.write_text(json.dumps({'id':sid,'title':'Test '+str(i),'pdfFile':'original.pdf','audioFile':'original.mp3','duration':30,'pages':1,'notes':'Keep notes','cues':[{'time':0,'page':1,'position':.2}]}));original[sid]=metadata.read_bytes()
 with socket.socket() as s:s.bind(('127.0.0.1',0));port=s.getsockname()[1]
 base=f'http://127.0.0.1:{port}/api/song-library';env=dict(os.environ,GUITAR_SONG_LIBRARY=str(library));log=(root/'log').open('w')
 def start():
  p=subprocess.Popen([os.environ['GPL_TEST_DOTNET'],str(repo/'src/GuitarPracticeLab.Web/bin/Debug/net10.0/GuitarPracticeLab.Web.dll'),'--urls',f'http://127.0.0.1:{port}'],cwd=repo/'src/GuitarPracticeLab.Web',env=env,stdout=log,stderr=log)
  for _ in range(100):
   try:call('/preferences');return p
   except urllib.error.URLError:time.sleep(.1)
  raise AssertionError('Server did not start')
 def call(path,body=None,method='GET',expected=200,headers=None):
  req=urllib.request.Request(base+path,data=json.dumps(body).encode() if body is not None else (b'' if method=='POST' else None),method=method,headers={'Content-Type':'application/json',**(headers or {})})
  try:r=urllib.request.urlopen(req,timeout=10)
  except urllib.error.HTTPError as e:r=e
  with r:
   data=r.read();assert r.status==expected,(r.status,data);return json.loads(data) if data else None
 p=start()
 try:
  assert call('/preferences')['order']=='az'
  call('/'+ids[0]+'/favourite',{'favourite':True},'PUT')
  played=call('/'+ids[1]+'/played',method='POST');assert played['lastPlayed']
  call('/preferences/sort',{'order':'recent'},'PUT')
  value=call('/preferences');assert value['songs'][ids[0]]['favourite'] and value['songs'][ids[1]]['lastPlayed']==played['lastPlayed']
  with concurrent.futures.ThreadPoolExecutor() as pool:
   tasks=[pool.submit(call,'/'+ids[1]+'/favourite',{'favourite':True},'PUT'),pool.submit(call,'/'+ids[1]+'/played',None,'POST')]
   for task in tasks:task.result()
  use=call('/preferences')['songs'][ids[1]];assert use['favourite'] and use['lastPlayed']
  call('/'+ids[0]+'/favourite',{'favourite':False},'PUT');assert not call('/preferences')['songs'][ids[0]]['favourite']
  call('/preferences/sort',{'order':'invalid'},'PUT',400);call('/'+ids[0]+'/favourite',{},'PUT',400)
  call('/33333333-3333-3333-3333-333333333333/played',method='POST',expected=404)
  call('/'+ids[0]+'/favourite',{'favourite':True},'PUT',403,{'Origin':'https://other.invalid'})
  p.terminate();p.wait(timeout=10);p=start();value=call('/preferences');assert value['order']=='recent' and value['songs'][ids[1]]['favourite'] and value['songs'][ids[1]]['lastPlayed']
  for sid in ids:assert (library/sid.replace('-','')/'song.json').read_bytes()==original[sid]
  print('PASS persistent favourite set/unset, recent playback, remembered sort, concurrent updates, restart, invalid/cross-origin protection and unchanged song data')
 finally:p.terminate();p.wait(timeout=10);log.close()
