"""Real endpoint and embedded reader against a temporary fake SMBus; no live Pi writes."""
import json,os,socket,subprocess,sys,tempfile,time,urllib.request
from pathlib import Path
repo=Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory(prefix='glab-ups-api-') as tmp:
 root=Path(tmp);fixture=root/'sample.json';counter=root/'reads.txt'
 fixture.write_text(json.dumps(dict(voltage=10.448,current=-.594)))
 calibration=root/'calibration.json';calibration.write_text(json.dumps(dict(resistanceOhms=.3,measuredAt='2026-01-01T00:00:00Z',fullVoltage=12.4,fullMeasuredAt='2026-01-01T00:00:00Z')))
 (root/'smbus.py').write_text('''import os,json,time
from pathlib import Path
class SMBus:
 def __init__(self,bus):
  assert bus==1
  self.value=json.loads(Path(os.environ['GPL_TEST_UPS_SAMPLE']).read_text())
  if self.value.get('missing'):raise OSError('No device')
  if self.value.get('timeout'):time.sleep(10)
 def read_i2c_block_data(self,address,register,length):
  assert address==0x41 and register in (1,2) and length==2
  p=Path(os.environ['GPL_TEST_UPS_COUNT']);p.write_text(p.read_text()+'x' if p.exists() else 'x')
  word=(round(self.value['voltage']/.004)<<3) if register==2 else round(self.value['current']/.001)&65535
  return [(word>>8)&255,word&255]
 def close(self):pass
''')
 with socket.socket() as sock:sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
 env=dict(os.environ,GUITAR_SONG_LIBRARY=str(root/'library'),GUITAR_RECORDINGS_ROOT=str(root/'recordings'),GUITAR_UPS_PYTHON=sys.executable,PYTHONPATH=str(root),GPL_TEST_UPS_SAMPLE=str(fixture),GPL_TEST_UPS_COUNT=str(counter),GUITAR_UPS_CALIBRATION=str(calibration))
 with (root/'log').open('w') as log:
  process=subprocess.Popen([os.environ['GPL_TEST_DOTNET'],str(repo/'src/GuitarPracticeLab.Web/bin/Debug/net10.0/GuitarPracticeLab.Web.dll'),'--urls',f'http://127.0.0.1:{port}'],cwd=repo/'src/GuitarPracticeLab.Web',env=env,stdout=log,stderr=log)
  try:
   def read():
    with urllib.request.urlopen(f'http://127.0.0.1:{port}/api/power/ups',timeout=6) as response:
     assert response.headers['Cache-Control']=='no-store';return json.load(response)
   for _ in range(100):
    try:first=read();break
    except urllib.error.URLError:time.sleep(.1)
   assert first['available'] and first['state']=='discharging' and first['voltage']==10.448 and first['current']==-.594 and first['estimatedPercent']==40 and first['power']==6.21
   assert first['displayPercent']==48 and first['fullChargeCalibrated'] and first['loadCompensated'] and first['displayState']=='discharging','Presentation uses load-corrected full-charge reference while raw percent stays 40'
   count=counter.read_text();assert read()==first and counter.read_text()==count,'Cached requests must not poll hardware again'
   for value,expected in [(dict(voltage=10.868,current=1.33),'charging'),(dict(voltage=12.5,current=0.001),'idle'),(dict(missing=True),'unavailable'),(dict(voltage=0,current=0),'unavailable')]:
    fixture.write_text(json.dumps(value));time.sleep(5.1);state=read();assert state['state']==expected,(value,state)
    if expected=='unavailable':assert not state['available'] and state['estimatedPercent'] is None and state['voltage'] is None
   fixture.write_text(json.dumps(dict(timeout=True)));time.sleep(5.1);start=time.monotonic();assert not read()['available'];assert time.monotonic()-start<4.5
   print('PASS live endpoint and read-only SMBus protocol, signed charge/discharge, voltage/power conversion, approximate charge, shared caching, display-only calibration preserving raw readings, missing/invalid device and bounded timeout')
  finally:process.terminate();process.wait(timeout=10)
