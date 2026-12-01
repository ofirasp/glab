"""Install the generated Pi updater using Song Studio's existing private login."""
import base64,hashlib,io,json,shlex,subprocess,tempfile,uuid,zipfile,urllib.request,urllib.error
from datetime import datetime
from pathlib import Path,PurePosixPath

COMMAND='Update Guitar Practice Lab.command'
ARCHIVE='GuitarLab-Update.zip'
PREFIX='GuitarLab-Chord-Update/'

def choose(resources,app_directory=None,explicit=None):
 resources=Path(resources)
 if explicit:
  path=Path(explicit).expanduser()
  if not path.is_file():raise ValueError('The selected update file is missing. Option-click Update Pi app to choose it again.')
  return path
 candidates=[]
 if app_directory:
  directory=Path(app_directory)
  candidates.extend(directory/name for name in (COMMAND,ARCHIVE))
  candidates.extend(directory.parent/name for name in (COMMAND,ARCHIVE))
 hint=resources/'update-source.json'
 if hint.is_file():
  folder=Path(json.loads(hint.read_text())['directory'])
  candidates.extend(folder/name for name in (COMMAND,ARCHIVE))
 available=[p for p in candidates if p.is_file()]
 if available:return max(available,key=lambda p:p.stat().st_mtime_ns)
 fallback=resources/ARCHIVE
 if fallback.is_file():return fallback
 raise ValueError('No Pi update found. Option-click Update Pi app and choose the latest update command.')

def payload(path):
 path=Path(path)
 if path.stat().st_size>100*1024*1024:raise ValueError('The update file is too large.')
 if path.suffix.lower()=='.command':
  try:data=base64.b64decode(path.read_text().split('\n__GPL_PAYLOAD__\n',1)[1],validate=False)
  except (ValueError,IndexError,UnicodeError) as error:raise ValueError('Choose a generated Guitar Practice Lab update command.') from error
 elif path.suffix.lower()=='.zip':data=path.read_bytes()
 else:raise ValueError('Choose the Guitar Practice Lab update command or ZIP.')
 try:
  with zipfile.ZipFile(io.BytesIO(data)) as archive:
   entries=archive.infolist();names=[e.filename for e in entries]
   if len(names)!=len(set(names)) or sum(e.file_size for e in entries)>150*1024*1024:raise ValueError('Invalid update archive.')
   for entry in entries:
    name=PurePosixPath(entry.filename)
    if not entry.filename.startswith(PREFIX) or name.is_absolute() or '..' in name.parts or '\\' in entry.filename or (entry.external_attr>>16)&0o170000==0o120000:raise ValueError('Unsafe path in update archive.')
   manifest=json.loads(archive.read(PREFIX+'manifest.json'))
   expected={PREFIX+name for name in ('install.sh','manifest.json','README.md')}
   for name,hashes in manifest.items():
    relative=PurePosixPath(name)
    if relative.is_absolute() or '..' in relative.parts or '\\' in name:raise ValueError('Unsafe update manifest.')
    target=PREFIX+'payload/'+name;expected.add(target)
    if hashlib.sha256(archive.read(target)).hexdigest()!=hashes['after']:raise ValueError('The update is incomplete or damaged: '+name)
   if set(names)!=expected:raise ValueError('Unexpected files in update archive.')
 except (zipfile.BadZipFile,KeyError,TypeError,json.JSONDecodeError) as error:raise ValueError('The update is incomplete or damaged. Choose a newly generated update.') from error
 return data

def release(data):
 with zipfile.ZipFile(io.BytesIO(data)) as archive:
  manifest=json.loads(archive.read(PREFIX+'manifest.json'))
  identity={'sources':{name:entry['after'] for name,entry in manifest.items()},'installer':hashlib.sha256(archive.read(PREFIX+'install.sh')).hexdigest()}
  release_id=hashlib.sha256(json.dumps(identity,sort_keys=True,separators=(',',':')).encode()).hexdigest()
  try:metadata=json.loads(archive.comment)
  except (ValueError,UnicodeError):metadata={}
  return {'releaseId':release_id,'builtAt':metadata.get('builtAt') if metadata.get('releaseId')==release_id else None}

def check_status(resources,app_directory=None,explicit=None,url='http://127.0.0.1:5081/api/app-update'):
 try:
  available=release(payload(choose(resources,app_directory,explicit)))
  try:
   with urllib.request.urlopen(url,timeout=6) as response:installed=json.load(response)
  except urllib.error.HTTPError as error:
   if error.code==404:return {'available':True,'needed':True,'reason':'older-pi-version'}
   raise
  if not installed.get('releaseId'):return {'available':False,'needed':False}
  needed=available['releaseId']!=installed['releaseId']
  if needed and installed.get('builtAt'):
   if not available.get('builtAt'):needed=False
   else:
    try:needed=datetime.fromisoformat(available['builtAt'])>datetime.fromisoformat(installed['builtAt'])
    except ValueError:return {'available':False,'needed':False}
  return {'available':True,'needed':needed}
 except (OSError,ValueError,KeyError,TypeError,urllib.error.URLError):return {'available':False,'needed':False}

# The ZIP is hash-checked before extraction. sudo reads its password from the
# private terminal; it is never included in a command, environment or file.
REMOTE=r'''import hashlib,os,pathlib,subprocess,sys,threading,time,urllib.request,zipfile
path=pathlib.Path(sys.argv[1]);digest=sys.argv[2]
if hashlib.sha256(path.read_bytes()).hexdigest()!=digest:raise SystemExit('Update transfer verification failed. No app files changed.')
folder=path.parent
with zipfile.ZipFile(path) as archive:archive.extractall(folder)
print('Update received and verified.',flush=True)
if subprocess.run(['sudo','-p','Pi update password: ','-v']).returncode:raise SystemExit('The Pi could not authorize the update. Reconnect with its administrator password.')
stop=threading.Event()
def keep_authorization():
 while not stop.wait(45):subprocess.run(['sudo','-n','-v'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
threading.Thread(target=keep_authorization,daemon=True).start()
try:
 result=subprocess.run(['bash',str(folder/'GuitarLab-Chord-Update/install.sh')])
 if result.returncode:raise SystemExit(result.returncode)
 print('Checking the updated Pi app…',flush=True)
 for attempt in range(45):
  try:
   with urllib.request.urlopen('http://127.0.0.1:5080/api/song-library',timeout=2) as response:
    if response.status==200:break
  except Exception:pass
  time.sleep(1)
 else:raise SystemExit('Update installed, but the Pi app did not respond. Open processing details before retrying.')
 print('PI_UPDATE_READY',flush=True)
finally:stop.set()
'''

def install(connection,data,event,terminal_auth):
 directory='GuitarPracticeLab/updates/song-studio-'+uuid.uuid4().hex
 base=['/usr/bin/ssh','-S',connection.socket,'-o','BatchMode=yes',connection.target]
 event('progress',stage='update',percent=8,message='Sending the verified update to the Pi…')
 subprocess.run(base+['mkdir -m 700 -p '+shlex.quote(directory)],check=True)
 with tempfile.TemporaryDirectory(prefix='glab-pi-update-') as temporary:
  archive=Path(temporary)/ARCHIVE;archive.write_bytes(data);archive.chmod(0o600)
  subprocess.run(['/usr/bin/scp','-o','BatchMode=yes','-o','ControlPath='+connection.socket,str(archive),connection.target+':'+directory+'/update.zip'],check=True)
 event('progress',stage='update',percent=15,estimated=True,message='Installing the Pi update; preparing a recovery copy…')
 def line(text):
  if text.strip()=='PI_UPDATE_READY':return
  print(text,flush=True)
  for fragment,percent,message in [
   ('Source compatibility checked.',22,'Checking required Pi tools…'),
   ('Determining projects to restore',40,'Building the updated Pi app…'),
   ('GuitarPracticeLab.Web ->',65,'Finishing the updated Pi app…'),
   ('Installed. Backup:',88,'Starting the updated Pi app…'),
   ('Checking the updated Pi app',95,'Checking that the Pi app is ready…')]:
   if fragment in text:event('progress',stage='update',percent=percent,estimated=True,message=message)
 command='python3 -c '+shlex.quote(REMOTE)+' '+shlex.quote(directory+'/update.zip')+' '+hashlib.sha256(data).hexdigest()
 code,text,_=terminal_auth(['/usr/bin/ssh','-tt','-S',connection.socket,'-o','BatchMode=yes',connection.target,command],connection.password,timeout=1800,on_line=line)
 if code or 'PI_UPDATE_READY' not in text:raise ValueError('Pi update did not finish. '+text[-2000:].strip())
 event('complete',message='Pi app updated and ready. Reload its browser to see the changes.')
