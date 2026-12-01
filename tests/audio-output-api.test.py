"""Audio settings control the Pi session; tests use fake audio commands, never the Pi."""
import json,os,socket,subprocess,tempfile,time,urllib.request,urllib.error,sys
from pathlib import Path
repo=Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory(prefix='glab-output-test-') as temp:
 root=Path(temp);state=root/'state.json';logfile=root/'commands.jsonl';speaker='bluez_output.04_21_44_EF_1F_0C.1';builtin='alsa_output.stereo'
 original=dict(default=builtin,sinks=[dict(name=builtin,description='Built-in Audio',mute=False),dict(name=speaker,description='SRS-XB43',mute=True)],streams=[dict(index=17)],volume=82)
 state.write_text(json.dumps(original))
 pulse=root/'pactl';pulse.write_text('#!'+sys.executable+'\n'+'''import json,os,sys
from pathlib import Path
p=Path(os.environ['AUDIO_TEST_STATE']);s=json.loads(p.read_text());a=sys.argv[1:]
with open(os.environ['AUDIO_TEST_LOG'],'a') as f:f.write(json.dumps(a)+'\\n')
if s.get('fail'):sys.exit(1)
if a==['-f','json','list','sinks']:print(json.dumps(s['sinks']))
elif a==['-f','json','list','sink-inputs']:print(json.dumps(s['streams']))
elif a==['get-default-sink']:print(s['default'])
elif a[0]=='set-default-sink':s['default']=a[1]
elif a[0]=='set-sink-mute':next(x for x in s['sinks'] if x['name']==a[1])['mute']=a[2]!='0'
elif a[0]=='move-sink-input':s['moved']=[a[1],a[2]]
else:sys.exit(2)
p.write_text(json.dumps(s))
''');pulse.chmod(0o755)
 play=root/'paplay';play.write_text('#!'+sys.executable+'\n'+'''import sys,wave,struct,json,os
with wave.open(sys.argv[-1]) as w:
 data=w.readframes(w.getnframes());peak=max(abs(x) for x in struct.unpack('<'+'h'*(len(data)//2),data));assert w.getframerate()==48000 and peak<=1311
with open(os.environ['AUDIO_TEST_LOG'],'a') as f:f.write(json.dumps(['played',sys.argv[1],sys.argv[-1]])+'\\n')
''');play.chmod(0o755)
 with socket.socket() as sock:sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
 env=dict(os.environ,GUITAR_PACTL=str(pulse),GUITAR_PAPLAY=str(play),AUDIO_TEST_STATE=str(state),AUDIO_TEST_LOG=str(logfile),GUITAR_SONG_LIBRARY=str(root/'library'))
 with (root/'server.log').open('w') as log:
  server=subprocess.Popen([os.environ['GPL_TEST_DOTNET'],str(repo/'src/GuitarPracticeLab.Web/bin/Debug/net10.0/GuitarPracticeLab.Web.dll'),'--urls',f'http://127.0.0.1:{port}'],cwd=repo/'src/GuitarPracticeLab.Web',env=env,stdout=log,stderr=log)
  try:
   base=f'http://127.0.0.1:{port}/api/audio/outputs'
   def call(method='GET',body=None,suffix='',expected=200):
    req=urllib.request.Request(base+suffix,method=method,data=json.dumps(body).encode() if body else None,headers={'Content-Type':'application/json'})
    try:r=urllib.request.urlopen(req,timeout=15)
    except urllib.error.HTTPError as error:r=error
    with r:value=json.load(r);assert r.status==expected,(r.status,value);return value
   for _ in range(100):
    try:call();break
    except urllib.error.URLError:time.sleep(.1)
   initial=call();assert initial['selected']==builtin and initial['outputs'][1]['bluetooth'] and initial['outputs'][1]['muted']
   changed=call('PUT',dict(id=speaker));assert changed['selected']==speaker and not changed['outputs'][1]['muted']
   saved=json.loads(state.read_text());assert saved['moved']==['17',speaker] and saved['volume']==82 and call()['selected']==speaker
   before=state.read_bytes();call('PUT',dict(id='missing; malicious argument'),expected=400);assert state.read_bytes()==before
   assert call('POST',dict(id=speaker),'/test')['played'];commands=[json.loads(l) for l in logfile.read_text().splitlines()];played=next(c for c in commands if c[0]=='played');assert played[1]=='--device='+speaker and not Path(played[2]).exists()
   assert not any(c[0]=='set-default-source' for c in commands),'Microphone settings must remain unchanged'
   saved=json.loads(state.read_text());saved['sinks']=[];state.write_text(json.dumps(saved));assert call()['outputs']==[];call('PUT',dict(id=speaker),expected=400)
   saved['fail']=True;state.write_text(json.dumps(saved));assert 'unavailable' in call(expected=503)['message'].lower()
   print('PASS output listing, Bluetooth labeling, default/unmute/live-stream switching, unchanged volume/input, fresh-device validation, quiet Pi-only test tone, temporary-file cleanup and unavailable-audio handling')
  finally:server.terminate();server.wait(timeout=10)
