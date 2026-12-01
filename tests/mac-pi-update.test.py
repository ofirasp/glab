"""Updater checks with temporary files and a simulated Pi; never deploys to the Pi."""
import base64,contextlib,hashlib,http.server,importlib.util,io,json,os,subprocess,sys,tempfile,threading,zipfile
from pathlib import Path
from unittest.mock import patch,MagicMock
ROOT=Path(__file__).resolve().parents[1]/'tools/mac-song-studio'
sys.path.insert(0,str(ROOT))
import pi_update as update
import worker

def archive(installer=b'#!/bin/bash\necho "Source compatibility checked."\necho "Installed. Backup: local-test"\n',extra=None):
 data=io.BytesIO();source=b'fixture'
 with zipfile.ZipFile(data,'w') as z:
  z.writestr(update.PREFIX+'install.sh',installer)
  z.writestr(update.PREFIX+'README.md','test')
  z.writestr(update.PREFIX+'manifest.json',json.dumps({'Program.cs':{'after':hashlib.sha256(source).hexdigest()}}))
  z.writestr(update.PREFIX+'payload/Program.cs',source)
  if extra:z.writestr(*extra)
 return data.getvalue()

with tempfile.TemporaryDirectory(prefix='studio-update-test-') as temporary:
 folder=Path(temporary);resources=folder/'resources';resources.mkdir();app=folder/'apps';app.mkdir()
 data=archive();fallback=resources/update.ARCHIVE;fallback.write_bytes(data)
 assert update.choose(resources,app)==fallback
 origin=folder/'updates';origin.mkdir();(resources/'update-source.json').write_text(json.dumps({'directory':str(origin)}))
 command=origin/update.COMMAND;command.write_text('#!/bin/bash\n__GPL_PAYLOAD__\n'+base64.encodebytes(data).decode())
 assert update.choose(resources,app)==command and update.payload(command)==data
 adjacent=app/update.ARCHIVE;adjacent.write_bytes(data);os.utime(adjacent,ns=(command.stat().st_mtime_ns+1000000,)*2)
 assert update.choose(resources,app)==adjacent
 assert update.choose(resources,app,command)==command
 for bad in [archive(extra=(update.PREFIX+'../escape','bad')),archive(extra=('outside','bad')),data[:-30]]:
  adjacent.write_bytes(bad)
  try:update.payload(adjacent);raise AssertionError('accepted damaged/unsafe archive')
  except ValueError:pass
 with zipfile.ZipFile(io.BytesIO(data)) as z:
  entries={n:z.read(n) for n in z.namelist()}
 entries[update.PREFIX+'payload/Program.cs']=b'changed'
 with zipfile.ZipFile(adjacent,'w') as z:
  for n,value in entries.items():z.writestr(n,value)
 try:update.payload(adjacent);raise AssertionError('accepted mismatched hash')
 except ValueError:pass

 # Run the real private-terminal channel and remote bootstrap locally. The
 # only sudo executable is this fixture, and the installer writes no app data.
 tools=folder/'bin';tools.mkdir();sudo=tools/'sudo'
 sudo.write_text('''#!/usr/bin/env python3
import hashlib,os,sys,termios,time
if '-n' in sys.argv:raise SystemExit(0)
fd=os.open('/dev/tty',os.O_RDWR)
attrs=termios.tcgetattr(fd);attrs[3]&=~termios.ECHO;termios.tcsetattr(fd,termios.TCSANOW,attrs)
os.write(fd,b'Pi update pass');time.sleep(.02);os.write(fd,b'word: ')
value=b''
while not value.endswith(b'\\n'):value+=os.read(fd,1)
os.write(fd,b'\\n')
raise SystemExit(0 if hashlib.sha256(value.rstrip(b'\\n')).hexdigest()==os.environ['EXPECTED_DIGEST'] else 1)
''');sudo.chmod(0o700)
 class Handler(http.server.BaseHTTPRequestHandler):
  def do_GET(self):self.send_response(200);self.end_headers();self.wfile.write(b'[]')
  def log_message(self,*args):pass
 server=http.server.HTTPServer(('127.0.0.1',0),Handler);thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
 secret="test-only ' Hebrew שלום"
 env={**os.environ,'PATH':str(tools)+os.pathsep+os.environ['PATH'],'EXPECTED_DIGEST':hashlib.sha256(secret.encode()).hexdigest()}
 bootstrap=update.REMOTE.replace('127.0.0.1:5080','127.0.0.1:'+str(server.server_port))
 try:
  for label,content,password,expected in [('valid',data,secret,True),('rejected',data,'wrong',False),('failed-install',archive(b'#!/bin/bash\nexit 13\n'),secret,False)]:
   job=folder/label;job.mkdir();zip_path=job/'update.zip';zip_path.write_bytes(content);lines=[]
   code,text,count=worker.terminal_auth([sys.executable,'-c',bootstrap,str(zip_path),hashlib.sha256(content).hexdigest()],password,env=env,timeout=15,on_line=lines.append)
   assert ('PI_UPDATE_READY' in text)==expected and (code==0)==expected,(label,text)
   assert count==1 and secret not in text and all(secret not in line for line in lines)
  job=folder/'bad-transfer';job.mkdir();zip_path=job/'update.zip';zip_path.write_bytes(data)
  code,text,_=worker.terminal_auth([sys.executable,'-c',bootstrap,str(zip_path),'0'*64],secret,env=env,timeout=15)
  assert code and not (job/'GuitarLab-Chord-Update').exists()
 finally:server.shutdown();server.server_close()

 # Verify transport uses the authenticated socket, does not place a password
 # in arguments, cleans its temporary ZIP and reports readiness only on success.
 connection=MagicMock(socket='/tmp/private/control',target='ofiras@glab.local',password=secret)
 events=[];commands=[];sent=[]
 def run(command,**kwargs):
  commands.append(command)
  if command[0].endswith('scp'):sent.append(Path(command[-2]));assert sent[-1].read_bytes()==data
  return subprocess.CompletedProcess(command,0)
 def terminal(command,password,**kwargs):
  commands.append(command);assert password==secret
  kwargs['on_line']('Installed. Backup: local-test')
  return 0,'PI_UPDATE_READY',1
 with patch.object(update.subprocess,'run',side_effect=run),contextlib.redirect_stdout(io.StringIO()):
  update.install(connection,data,lambda kind,**values:events.append((kind,values)),terminal)
 assert events[-1][0]=='complete' and all(not path.exists() for path in sent)
 assert all(secret not in ' '.join(command) for command in commands)
 assert all(any('/tmp/private/control' in arg for arg in command) for command in commands)
 with patch.object(update.subprocess,'run',side_effect=run):
  try:update.install(connection,data,lambda *a,**k:None,lambda *a,**k:(1,'Install failed',0));raise AssertionError('accepted failed update')
  except ValueError:pass
 # No song title, PDF, audio download or analysis is required for this action.
 assert worker.validate({'action':'update-app','target':'ofiras@glab.local'})['action']=='update-app'
 invalid=folder/'bad.command';invalid.write_text('invalid')
 with patch.object(worker,'SSH') as ssh:
  try:worker.run({'action':'update-app','target':'ofiras@glab.local','updateFile':str(invalid)});raise AssertionError('accepted malformed update')
  except ValueError:pass
  ssh.assert_not_called()
# Update visibility is based on build identity and release order, not Mac version.
with tempfile.TemporaryDirectory(prefix='studio-update-status-') as temporary:
 resources=Path(temporary)
 def stamped(installer,date):
  data=archive(installer);record=update.release(data);record['builtAt']=date
  buffer=io.BytesIO(data)
  with zipfile.ZipFile(buffer,'a') as z:z.comment=json.dumps(record).encode()
  return buffer.getvalue(),record
 current,local=stamped(b'#!/bin/bash\necho new\n','2026-12-01T10:00:00+00:00')
 (resources/update.ARCHIVE).write_bytes(current)
 for installed,needed in [(local,False),({'releaseId':'older','builtAt':'2026-12-01T09:00:00+00:00'},True),({'releaseId':'newer','builtAt':'2026-12-01T11:00:00+00:00'},False)]:
  with patch.object(update.urllib.request,'urlopen',return_value=io.BytesIO(json.dumps(installed).encode())):
   assert update.check_status(resources)==dict(available=True,needed=needed)
 missing=update.urllib.error.HTTPError('http://test',404,'old Pi',None,None)
 with patch.object(update.urllib.request,'urlopen',side_effect=missing):assert update.check_status(resources)['needed']
 with patch.object(update.urllib.request,'urlopen',side_effect=update.urllib.error.URLError('offline')):assert update.check_status(resources)==dict(available=False,needed=False)
 with patch.object(worker,'SSH') as ssh,patch.object(update,'check_status',return_value=dict(available=True,needed=False)),contextlib.redirect_stdout(io.StringIO()) as log:
  worker.run({'action':'update-status','target':'ofiras@glab.local'})
  ssh.assert_not_called();assert '"needed": false' in log.getvalue()
 # Execute only the installer's release-record writer, never the installer.
 parent=resources/'received';parent.mkdir();(parent/'update.zip').write_bytes(current)
 with zipfile.ZipFile(io.BytesIO(current)) as z:z.extractall(parent)
 stage=resources/'publish';stage.mkdir()
 text=(ROOT.parent/'chord-update/install.sh').read_text();code=text.split("<<'RELEASE_RECORD'\n",1)[1].split('\nRELEASE_RECORD',1)[0]
 env={**os.environ,'CHORD_STAGE':str(stage),'CHORD_INSTALLER':str(parent/'GuitarLab-Chord-Update/install.sh'),'CHORD_MANIFEST':str(parent/'GuitarLab-Chord-Update/manifest.json')}
 subprocess.run([sys.executable,'-c',code],env=env,check=True)
 assert json.loads((stage/'pi-app-release.json').read_text())==local
print('PASS update visibility for matching/newer/older/offline Pi builds, private read-only status check and installed release record')
print('PASS latest/fallback update selection, archive/path/hash checks, actual private sudo terminal, rejected login, installer failure, transfer verification, readiness check, progress, secret-free transport and temporary cleanup')
