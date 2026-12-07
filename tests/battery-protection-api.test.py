"""Power settings with a real web host and fake I²C. Never sends OS shutdown commands."""
import json,os,socket,subprocess,sys,tempfile,time,urllib.request,urllib.error
from pathlib import Path
repo=Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory(prefix='glab-battery-api-') as tmp:
 root=Path(tmp);bridge=root/'desktop';bridge.mkdir()
 backlight=root/'backlight'/'test-panel';backlight.mkdir(parents=True);(backlight/'brightness').write_text('255');(backlight/'max_brightness').write_text('255')
 (root/'smbus.py').write_text('''class SMBus:
 def __init__(self,bus):pass
 def read_i2c_block_data(self,address,register,length):
  word=(round(11.5/.004)<<3) if register==2 else (-100&65535)
  return [(word>>8)&255,word&255]
 def close(self):pass
''')
 with socket.socket() as sock:sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
 base=f'http://127.0.0.1:{port}';env=dict(os.environ,GUITAR_SONG_LIBRARY=str(root/'library'),GUITAR_RECORDINGS_ROOT=str(root/'recordings'),GUITAR_LESSON_BROWSER=str(bridge),GUITAR_UPS_PYTHON=sys.executable,PYTHONPATH=str(root),GUITAR_BACKLIGHT_ROOT=str(root/'backlight'))
 def request(method='GET',body=None,origin=None,path='protection'):
  headers={'Origin':base if origin is None else origin}
  if body is not None:headers['Content-Type']='application/json'
  req=urllib.request.Request(base+'/api/power/'+path,method=method,headers=headers,data=None if body is None else json.dumps(body).encode())
  try:
   with urllib.request.urlopen(req,timeout=6) as response:return response.status,json.load(response)
  except urllib.error.HTTPError as error:return error.code,error.read().decode()[:300]
 def start(log):
  p=subprocess.Popen([os.environ['GPL_TEST_DOTNET'],str(repo/'src/GuitarPracticeLab.Web/bin/Debug/net10.0/GuitarPracticeLab.Web.dll'),'--urls',base],cwd=repo/'src/GuitarPracticeLab.Web',env=env,stdout=log,stderr=log)
  for _ in range(100):
   try:request();return p
   except urllib.error.URLError:time.sleep(.1)
  p.terminate();raise Exception('Web host failed to start')
 with (root/'log').open('w') as log:
  process=start(log)
  try:
   code,value=request();assert code==200 and value['enabled'] and value['thresholdPercent']==15
   for _ in range(30):
    if value['idle'].get('checkedAt'):break
    time.sleep(.1);_,value=request()
   assert value['idle']['checkedAt'] and value['idle']['status']=='disabled','Hosted idle worker must execute, not just expose a default state'
   rejected=request('PUT',{'enabled':False,'thresholdPercent':20},'http://evil.example');assert rejected[0]==403,rejected
   assert request('PUT',{'enabled':False,'thresholdPercent':4})[0]==400
   assert request('PUT',{'enabled':False,'thresholdPercent':51})[0]==400
   code,value=request('PUT',{'enabled':False,'thresholdPercent':20});assert code==200 and value['thresholdPercent']==20 and not value['enabled']
   saved=json.loads((bridge/'power-settings.json').read_text());assert saved=={'enabled':False,'thresholdPercent':20,'idleShutdownEnabled':False,'idleMinutes':30,'idleOnBatteryOnly':True,'brightnessPercent':100,'dimOnLowBattery':False,'dimByPercent':30}
   for minutes in [0,4,181]:assert request('PUT',{'enabled':False,'thresholdPercent':20,'idleMinutes':minutes})[0]==400
   code,value=request('PUT',{'enabled':False,'thresholdPercent':20,'idleShutdownEnabled':True,'idleMinutes':45,'idleOnBatteryOnly':False,'brightnessPercent':80,'dimOnLowBattery':True,'dimByPercent':40});assert code==200 and value['idleShutdownEnabled'] and value['idleMinutes']==45 and not value['idleOnBatteryOnly']
   assert value['brightness']['available'] and int((backlight/'brightness').read_text())==204
   assert value['dimOnLowBattery'] and value['dimByPercent']==40
   for invalid in [4,101]:assert request('PUT',{'percent':invalid},path='brightness')[0]==400
   assert request('PUT',{'percent':75},origin='http://evil.example',path='brightness')[0]==403
   code,live=request('PUT',{'percent':75},path='brightness');assert code==200 and live['percent']==75 and int((backlight/'brightness').read_text())==191
   _,value=request();assert value['brightnessPercent']==75 and value['idleMinutes']==45 and value['dimOnLowBattery'] and value['dimByPercent']==40, 'Brightness-only changes must preserve all other preferences'
   assert not (bridge/'request.json').exists(),'Settings must not enqueue power commands'
  finally:process.terminate();process.wait(timeout=10)
  process=start(log)
  try:
   _,value=request();assert value['thresholdPercent']==20 and not value['enabled'] and value['idleShutdownEnabled'] and value['idleMinutes']==45 and not value['idleOnBatteryOnly'],'Settings survive restart'
   assert value['brightnessPercent']==75 and value['dimOnLowBattery'] and value['dimByPercent']==40
   assert not (bridge/'request.json').exists()
   for _ in range(30):
    if value['idle'].get('checkedAt'):break
    time.sleep(.1);_,value=request()
   assert value['idle']['checkedAt'] and value['idle']['status']=='desktop-unavailable','Missing watcher must be explicit in live status'
  finally:process.terminate();process.wait(timeout=10)
 print('PASS actual host, Power settings defaults/persistence/restart, invalid thresholds and cross-origin rejection; no power commands queued')
