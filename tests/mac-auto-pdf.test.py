"""Automatic sheets are finished before publication; supplied PDFs keep their path."""
import contextlib,hashlib,importlib.util,io,json,os,shutil,subprocess,sys,tempfile
from pathlib import Path
from unittest.mock import patch
root=Path(__file__).resolve().parents[1]/'tools/mac-song-studio';sys.path.insert(0,str(root))
import worker,auto_pdf,remote_import

with tempfile.TemporaryDirectory() as temp:
 home=Path(temp);source=home/'source.mp3';source.write_bytes(b'original fixture');calls=[]
 class Helper:
  def is_youtube(self,value):return value
  def prepare_runtime(self,*args):return Path(sys.executable)
  def download(self,*args):return source
  def audio_info(self,*args):return {'format':{'duration':10}}
  def encode_pair(self,original,vocals,pair):
   a=pair/'original.mp3';b=pair/'backing.mp3';shutil.copy2(original,a);shutil.copy2(vocals,b);return a,b
 class Connection:
  def __init__(self,*args):pass
  def connect(self):pass
  def close(self):pass
  def send(self,files,job):
   calls.append('send');assert files[0].read_bytes()==b'%PDF-auto';assert files[0].name=='Test Song.pdf'
  def remote(self,config):
   calls.append(config['action'])
   if config['action']=='check':assert config['pdfHash']=='';return dict(existing=[],libraryExisting=False)
   if config['action']=='publish':return dict(imported=False,warnings=[])
   raise AssertionError(config)
 def separate(command,**kwargs):
  folder=Path(command[command.index('--out')+1])/'htdemucs/source';folder.mkdir(parents=True)
  (folder/'no_vocals.wav').write_bytes(b'backing');(folder/'vocals.wav').write_bytes(b'vocals')
 def generate(connection,title,original,vocals,job,*args):
  calls.append('auto');assert args[3]==-1;assert vocals.is_file() and original.read_bytes()==source.read_bytes();job.mkdir()
  for name in ['audio-draft.json','whisper.json']: (job/name).write_text('{}')
  pdf=job/(title+'.pdf');pdf.write_bytes(b'%PDF-auto');pdf.with_suffix('.draft.json').write_text('{}');return pdf
 config=dict(action='create',name='Test Song',pdf='',simplePdf='',capo=-1,url='https://www.youtube.com/watch?v=J9JOut9yh5g',target='ofiras@glab.local',prepareLyrics=False,analyze=False)
 with patch.object(worker,'SSH',Connection),patch.object(worker,'load_helper',return_value=Helper()),patch.object(worker.shutil,'which',return_value='/tools/ffmpeg'),patch.object(worker.Path,'home',return_value=home),patch.dict(os.environ,{'GPL_TOOLS_DIR':str(home/'tools')}),patch.object(worker,'run_upload_process',side_effect=separate),patch.object(worker.subprocess,'run',side_effect=separate),patch.object(worker,'create_auto_pdf',side_effect=generate),contextlib.redirect_stdout(io.StringIO()):
  worker.run(config)
  assert calls==['check','auto','send','publish']
  calls.clear()
  with patch.object(worker,'create_auto_pdf',side_effect=ValueError('No draft')):
   try:worker.run(config);raise AssertionError('Failed generation published a song')
   except ValueError:pass
  assert calls==['check']
 # An orphan simple PDF is not silently promoted to the main role.
 simple=home/'simple.pdf';simple.write_bytes(b'%PDF-test')
 try:worker.validate(dict(config,simplePdf=str(simple)));raise AssertionError('Orphan simple accepted')
 except ValueError:pass
 job='a'*32;incoming=home/'GuitarPracticeLab/.song-studio-incoming'/job;incoming.mkdir(parents=True);(incoming/'auto-original.mp3').write_bytes(b'audio')
 def api(path,method,body,data):assert path=='/auto-pdf-analysis?shift=2' and data==b'audio';return dict(draft=True)
 assert remote_import.execute(dict(action='auto-analysis',job=job,capo=2),home,api)['draft'] and not incoming.exists()
 # Negative settings must reach the temporary audio draft before rendering.
 for shift in [-12,-2,-1,0,1,12]:
  incoming.mkdir(parents=True);(incoming/'auto-original.mp3').write_bytes(b'audio')
  def negative_api(path,method,body,data):assert path=='/auto-pdf-analysis?shift='+str(shift) and data==b'audio';return dict(draft=True)
  assert remote_import.execute(dict(action='auto-analysis',job=job,capo=shift),home,negative_api)['draft']
  assert worker.validate(dict(config,capo=shift))['capo']==shift
 for shift in [-13,13,True,1.5]:
  try:worker.validate(dict(config,capo=shift));raise AssertionError('Invalid shift accepted')
  except ValueError:pass
 # Formatting must preserve every chord in order, including instrumental gaps.
 words=[dict(start=2,end=2.5,word='First',probability=.9),dict(start=3,end=3.5,word='line',probability=.4)]
 transcript=dict(language='en',segments=[dict(words=words)])
 analysis=dict(changes=[dict(time=0,name='D'),dict(time=2,name='C'),dict(time=3,name='D'),dict(time=7,name='G')])
 doc,report=auto_pdf.build_html('A < Song',transcript,analysis,10)
 assert 'A &lt; Song' in doc and report['words']==2 and report['chords']==4 and 'DRAFT' not in doc
 assert doc.index('>D<')<doc.index('>C<') and 'uncertain' not in doc and 'underline' not in doc
 transcript['language']='he';words[0]['word']='כאן';words[1]['word']='עכשיו'
 doc,report=auto_pdf.build_html('בדיקה',transcript,analysis,10);assert report['language']=='he' and 'dir="rtl"' in doc
multi=dict(changes=[dict(time=1.6,name='G'),dict(time=1.8,name='Em'),dict(time=2,name='Am')])
doc,_=auto_pdf.build_html('בדיקה',dict(language='he',segments=[dict(words=[dict(start=2,end=3,word='כאן',probability=.9)])]),multi,10)
assert 'Am\u00a0Em\u00a0G' in doc,'Multiple chords above a Hebrew word must also read right to left'
print('PASS optional main PDF, automatic generation before publication, no publication on failure, recording identity, temporary Pi-job cleanup, title escaping and ordered English/Hebrew draft layout')
