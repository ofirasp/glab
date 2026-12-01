"""Upload options order local lyrics before Pi analysis/sync, without real device writes."""
import contextlib,importlib.util,io,json,os,shutil,subprocess,sys,tempfile,hashlib
from pathlib import Path
from unittest.mock import patch
root=Path(__file__).resolve().parents[1]/'tools/mac-song-studio';sys.path.insert(0,str(root))
spec=importlib.util.spec_from_file_location('upload_worker',root/'worker.py');worker=importlib.util.module_from_spec(spec);spec.loader.exec_module(worker)
sid='11111111-1111-1111-1111-111111111111'
with tempfile.TemporaryDirectory() as temp:
 home=Path(temp);source=home/'recording.mp3';source.write_bytes(b'original fixture');pdf=home/'source.pdf';pdf.write_bytes(b'%PDF-fixture')
 class Helper:
  def is_youtube(self,value):return value
  def prepare_runtime(self,*args):return Path(sys.executable)
  def download(self,*args):return source
  def audio_info(self,*args):return {'format':{'duration':10}}
  def encode_pair(self,original,vocals,pair):
   a=pair/'original.mp3';b=pair/'backing.mp3';shutil.copy2(original,a);shutil.copy2(vocals,b);return a,b
 for number,options in enumerate([{},dict(prepareLyrics=False,syncPdf=False),dict(analyze=False),dict(imported=False),dict(lyricsFail=True),dict(analysisFail=True),dict(syncFail=True)]):
  calls=[];out=io.StringIO();config=dict(action='create',name='Song '+str(number),url='https://www.youtube.com/watch?v=J9JOut9yh5g',pdf=str(pdf),target='ofiras@glab.local',password='',capo=2,analyze=True,prepareLyrics=True,syncPdf=True,replace=False)
  config.update({k:v for k,v in options.items() if k in config});config['import']=options.get('imported',True)
  class SSH:
   def __init__(self,*args):pass
   def connect(self):pass
   def close(self):pass
   def send(self,*args):calls.append('send')
   def remote(self,value):
    action=value['action'];calls.append(action)
    if action=='check':return dict(existing=[],libraryExisting=False)
    if action=='publish':assert value['analyze'] is False;return dict(imported=config['import'],songId=sid,warnings=[])
    if action=='analyze-upload':
     assert value['capo']==2
     return dict(warnings=['Chord analysis: test failure'] if options.get('analysisFail') else [],pdfSyncPending=config['syncPdf'] and not options.get('analysisFail'))
    if action=='sync-pdf':
     if options.get('syncFail'):raise ValueError('test sync failure')
     return dict(saved=True,toCheck=1)
    raise AssertionError(action)
  def separate(command,**kwargs):
   assert 'demucs' in command;calls.append('demucs');destination=Path(command[command.index('--out')+1])/'htdemucs'/source.stem;destination.mkdir(parents=True)
   for name in ['vocals.wav','no_vocals.wav']:(destination/name).write_bytes(b'stem')
   return subprocess.CompletedProcess(command,0)
  def lyrics(connection,song_id,original,vocals,job,*args):
   calls.append('lyrics');assert song_id==sid and original.read_bytes()==source.read_bytes() and vocals.is_file()
   if options.get('lyricsFail'):raise ValueError('test lyric failure')
   return 'Lyric hints saved on Pi.'
  with patch.object(worker,'SSH',SSH),patch.object(worker,'load_helper',return_value=Helper()),patch.object(worker,'prepare_upload_lyrics',side_effect=lyrics),patch.object(worker,'run_upload_process',side_effect=separate),patch.object(worker.subprocess,'run',side_effect=separate),patch.object(worker.shutil,'which',return_value='/test/tool'),patch.object(Path,'home',return_value=home),patch.dict(os.environ,{'GPL_TOOLS_DIR':str(home/'tools')}),contextlib.redirect_stdout(out):worker.run(config)
  assert calls.count('demucs')==1
  assert ('lyrics' in calls)==(config['import'] and config['prepareLyrics'])
  assert ('analyze-upload' in calls)==(config['import'] and config['analyze'])
  assert ('sync-pdf' in calls)==(config['import'] and config['analyze'] and config['syncPdf'] and not options.get('analysisFail'))
  if 'lyrics' in calls and 'analyze-upload' in calls:assert calls.index('lyrics')<calls.index('analyze-upload')
  if 'sync-pdf' in calls:assert calls.index('analyze-upload')<calls.index('sync-pdf')
  events=[json.loads(l[10:]) for l in out.getvalue().splitlines() if l.startswith('GPL_EVENT ')];assert sum(e['type']=='complete' for e in events)==1
  if options.get('lyricsFail') or options.get('syncFail') or options.get('analysisFail'):assert events[-1]['warnings']
 # Exercise the real upload lyric helper: it must reuse the exact original's vocals.
 tools=home/'lyric-tools';deps=tools/'lyric-libraries';deps.mkdir(parents=True);(deps/'.ready-v1').write_text('ready')
 vocals=home/'vocals.wav';vocals.write_bytes(b'cached vocals');job=home/'lyrics-job';sha=hashlib.sha256(source.read_bytes()).hexdigest();calls=[]
 class LyricsSSH:
  socket='/test/control';target='ofiras@glab.local'
  def remote(self,c):
   calls.append(c['action'])
   if c['action']=='lyrics-context':return dict(audioSha256=sha,sequenceSha256='sequence',sequence=['C'])
   assert c['document']['audioSha256']==sha;return dict(message='Lyric hints saved on Pi.')
 class Model:
  def __init__(self,command,**kwargs):
   assert (job/'separated/htdemucs/source/vocals.wav').resolve()==vocals.resolve()
   assert (job/'vocal-source.sha256').read_text()==sha and (job/'source.mp3').read_bytes()==source.read_bytes()
   (job/'lyric-hints.json').write_text(json.dumps(dict(audioSha256=sha,hints=[{}, {}, {}])))
   self.stdout=['GPL_EVENT '+json.dumps(dict(type='progress',stage='separate',percent=55,message='Aligning lyrics'))+'\n']
  def __enter__(self):return self
  def __exit__(self,*args):pass
  def wait(self):return 0
 def download(command,**kwargs):assert command[0]=='/usr/bin/ssh';kwargs['stdout'].write(pdf.read_bytes());return subprocess.CompletedProcess(command,0)
 with patch.object(worker.subprocess,'Popen',Model),patch.object(worker.subprocess,'run',side_effect=download),contextlib.redirect_stdout(io.StringIO()) as logs:
  assert 'saved' in worker.prepare_upload_lyrics(LyricsSSH(),sid,source,vocals,job,tools,Path(sys.executable),os.environ).lower()
 assert calls==['lyrics-context','lyrics-save'];events=[json.loads(l[10:]) for l in logs.getvalue().splitlines() if l.startswith('GPL_EVENT ')]
 assert all(e['stage']=='lyrics' for e in events) and not any(e['type']=='complete' for e in events)
print('PASS checkbox combinations, lyrics-before-analysis-before-Pi-sync, single vocal separation, cached vocal/audio identity, no early completion, and clear failures with uploaded files preserved')
spec=importlib.util.spec_from_file_location('upload_remote',root/'remote_import.py');remote=importlib.util.module_from_spec(spec);spec.loader.exec_module(remote)
calls=[]
def corrected_api(path,method,body,data):
 calls.append(path)
 if path=='':return[dict(id=sid,chordAnalysis=dict(corrected=True),rhythm=dict(bpm=96))]
 raise AssertionError('Saved manual analysis/rhythm must not be rerun')
kept=remote.execute(dict(action='analyze-upload',songId=sid,syncPdf=True),api=corrected_api)
assert kept['pdfSyncPending'] and len(kept['warnings'])==2 and calls==['']
def old_pi(*args):raise ValueError('Pi request failed (HTTP 404).')
try:remote.execute(dict(action='sync-pdf',songId=sid),api=old_pi);raise AssertionError('missing endpoint ignored')
except ValueError as error:assert 'latest Pi updater' in str(error)
print('PASS existing corrected chords/rhythm are kept and an older Pi reports the required update clearly')
