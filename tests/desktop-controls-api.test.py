"""Real host and simulated desktop acknowledgements. Never closes browsers or powers off."""
import json,os,socket,subprocess,tempfile,threading,time,urllib.request,urllib.error
from pathlib import Path
repo=Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory(prefix='glab-desktop-controls-') as folder:
 root=Path(folder);bridge=root/'bridge';bridge.mkdir();session='ec682950-8449-43e8-826f-5b5fa3c2acbc';actions=[];stop=threading.Event()
 result=None
 def publish():
  temporary=bridge/'status.tmp'
  temporary.write_text(json.dumps(dict(heartbeat=time.time(),available=True,running=False,desktopControls=True,desktopSessionId=session,desktopResult=result)))
  temporary.replace(bridge/'status.json')
 def helper():
  global result
  seen=None
  while not stop.is_set():
   try:
    request=bridge/'request.json'
    if request.exists():
     value=json.loads(request.read_text())
     if value['id']!=seen:
      assert value['desktopSessionId']==session
      actions.append(value['action']);seen=value['id'];result=dict(id=seen,error='')
    publish()
   except FileNotFoundError:pass
   time.sleep(.05)
 publish();thread=threading.Thread(target=helper,daemon=True);thread.start()
 with socket.socket() as s:s.bind(('127.0.0.1',0));port=s.getsockname()[1]
 base=f'http://127.0.0.1:{port}'
 env=dict(os.environ,ASPNETCORE_ENVIRONMENT='Development',GUITAR_SONG_LIBRARY=str(root/'songs'),GUITAR_RECORDINGS_ROOT=str(root/'recordings'),GUITAR_LESSON_BROWSER=str(bridge))
 def request(path,method='GET',origin=None,host=None):
  headers={'Origin':base if origin is None else origin}
  if host:headers['Host']=host
  try:
   with urllib.request.urlopen(urllib.request.Request(base+path,method=method,headers=headers),timeout=10) as r:return r.status,r.read().decode()
  except urllib.error.HTTPError as e:return e.code,e.read().decode()
 def start(log):
  process=subprocess.Popen([os.environ['GPL_TEST_DOTNET'],str(repo/'src/GuitarPracticeLab.Web/bin/Debug/net10.0/GuitarPracticeLab.Web.dll'),'--urls',base],cwd=repo/'src/GuitarPracticeLab.Web',env=env,stdout=log,stderr=log)
  for _ in range(100):
   try:
    if request('/')[0]==200:return process
   except urllib.error.URLError:pass
   time.sleep(.1)
  process.terminate();raise RuntimeError('Desktop test host did not start')
 process=None
 try:
  with (root/'log').open('w') as log:
   process=start(log)
   code,html=request('/');assert code==200 and 'id="practiceFrame"' in html
   assert 'id="desktopAction"' not in html and '"type":"server"' not in html,'Kiosk wrapper must not require an interactive server circuit'
   rejected=request('/api/desktop/exit-desktop','POST',origin='http://evil.example');assert rejected[0]==403,rejected
   rejected=request('/api/desktop/exit-desktop','POST',host='glab.local');assert rejected[0]==403,rejected
   assert actions==[],'Rejected requests must not enqueue desktop actions'
   assert request('/api/desktop/exit-desktop','POST')[0]==200
   assert actions==['exit-desktop']
   subprocess.run([os.environ['GPL_TEST_NODE'],str(repo/'tests/desktop-controls-ui.test.cjs')],env=dict(env,GPL_DESKTOP_TEST_BASE=base),check=True,timeout=60)
   assert actions.count('exit-desktop')==2 and 'screen-sleep' in actions
   process.terminate();process.wait(timeout=10);process=start(log)
   assert request('/api/desktop/exit-desktop','POST')[0]==200,'Plain HTTP desktop action remains usable after server restart'
   assert actions.count('exit-desktop')==3 and 'poweroff' not in actions
   print('PASS static kiosk wrapper, same-origin/loopback restrictions, desktop acknowledgement and exit after web-service restart; no actual desktop termination')
 except Exception:
  print((root/'log').read_text()[-6000:])
  raise
 finally:
  stop.set();thread.join(timeout=2)
  if process is not None:process.terminate();process.wait(timeout=10)
