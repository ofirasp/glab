"""Edit options use a simulated Pi and mocked ML processes, without model downloads."""
import base64,contextlib,hashlib,io,json,os,sys,tempfile
from pathlib import Path
from unittest.mock import patch,MagicMock
root=Path(__file__).resolve().parents[1]/'tools/mac-song-studio';sys.path.insert(0,str(root))
import worker,remote_import,auto_pdf
sid='11111111-1111-1111-1111-111111111111';audio=b'saved original recording'
analysis=dict(shift=0,changes=[dict(time=0,name='C/B'),dict(time=4,name='Gsus4'),dict(time=7,name='Fmaj7')],corrected=True)
source=dict(id=sid,title='Fixture Song',duration=10,chordAnalysis=analysis,updated='2026-12-01T08:00:00Z')

with tempfile.TemporaryDirectory(prefix='mac-edit-options-') as temporary:
 folder=Path(temporary);pdf=folder/'sheet.pdf';pdf.write_bytes(b'%PDF-fixture')
 config=dict(action='song-pdf',songId=sid,editPdf=str(pdf),pdfVariant='simple',expectedUpdated=source['updated'],target='ofiras@glab.local')
 worker.validate(config)
 for bad in [{**config,'pdfVariant':'auto'},{**config,'expectedUpdated':''},{**config,'songId':'../escape'}]:
  try:worker.validate(bad);raise AssertionError('invalid PDF edit accepted')
  except ValueError:pass
 calls=[]
 def api(path,method,body,data):
  calls.append((path,method,body,data))
  assert 'variant=simple' in path and data==pdf.read_bytes()
  return dict(song=source,message='Simple saved')
 class SSH:
  socket='/tmp/fake/control';target='ofiras@glab.local'
  def __init__(self,*a):pass
  def connect(self):pass
  def close(self):pass
  def remote(self,c):return remote_import.execute(c,api=api)
 with patch.object(worker,'SSH',SSH),contextlib.redirect_stdout(io.StringIO()) as output:worker.run(dict(config))
 assert 'Simple saved' in output.getvalue() and len(calls)==1
 assert worker.process_edit_options(MagicMock(),{})==('',None,[])
 for prepare,generate,fail_hints,generated in [(True,False,False,False),(False,True,False,False),(True,True,False,False),(True,True,True,False),(False,True,False,True)]:
  calls=[];events=[];created=[];current=dict(source)
  class Connection:
   socket='/tmp/fake/control';target='ofiras@glab.local'
   def remote(self,c):
    calls.append(c)
    if c['action']=='edit-auto-context':return dict(song=current,text='' if generated else 'Exact supplied words\nNext lyric line',audioSha256=hashlib.sha256(audio).hexdigest())
    if c['action']=='lyrics-context':return dict(audioSha256=hashlib.sha256(audio).hexdigest(),sequence=['C','G'])
    if c['action']=='supplied-lyrics-save':
     assert generated and c['onlyIfEmpty'] and c['expectedUpdated']==source['updated'] and c['audioSha256']==hashlib.sha256(audio).hexdigest()
     current.update(updated='after-generated-lyrics');return dict(song=current,text=c['text'],kept=False)
    if c['action']=='edit-auto-save':
     assert c['expectedUpdated']==current['updated'] and base64.b64decode(c['data'])==b'%PDF-auto-fixture'
     return dict(song=source,message='Auto PDF saved')
    raise AssertionError(c)
  def run(command,**kwargs):
   if command[0].endswith('ssh'):
    kwargs['stdout'].write(audio if Path(kwargs['stdout'].name).name=='source.mp3' else b'%PDF-source')
   elif 'demucs' in command:
    vocals=Path(command[command.index('--out')+1])/'htdemucs/source/vocals.wav';vocals.parent.mkdir(parents=True,exist_ok=True);vocals.write_bytes(b'vocals')
   elif str(root/'lyric_hints.py') in command:
    if fail_hints:raise ValueError('No reliable word matches')
    job=Path(command[command.index('--job')+1]);vocals=job/'separated/htdemucs/source/vocals.wav';vocals.parent.mkdir(parents=True);vocals.write_bytes(b'vocals')
   else:raise AssertionError(command)
  def create(connection,title,original,vocals,job,tools,python,environment,**kwargs):
   assert kwargs['draft']['analysis']==analysis and kwargs['supplied_text']==('' if generated else 'Exact supplied words\nNext lyric line')
   assert kwargs['render_title']=='Fixture Song' and original.read_bytes()==audio and vocals.exists()
   if generated:(job/'whisper.json').write_text(json.dumps(dict(segments=[dict(text='Automatically recognized lyric words')])) )
   created.append(1);document=job/'Auto PDF.pdf';document.write_bytes(b'%PDF-auto-fixture');return document
  config=dict(songId=sid,prepareEditLyrics=prepare,generateAutoPdf=generate)
  with patch.dict(os.environ,{'GPL_TOOLS_DIR':str(folder)}),patch.object(worker,'load_helper',return_value=MagicMock(prepare_runtime=lambda *a:Path(sys.executable))),patch.object(worker,'lyric_environment',side_effect=lambda t,p,e:e),patch.object(worker.subprocess,'run',side_effect=run),patch.object(worker,'finish_lyrics',return_value='Lyric hints saved') as finish,patch.object(worker,'create_auto_pdf',side_effect=create),patch.object(worker,'event',side_effect=lambda kind,**kw:events.append(kind)):
   message,output,warnings=worker.process_edit_options(Connection(),config)
  assert bool(created)==generate and bool(output)==generate and bool(warnings)==fail_hints
  assert finish.call_count==int(prepare and not fail_hints)
  if finish.called:assert finish.call_args.kwargs['complete'] is False
  assert 'complete' not in events
  if generated:assert events.count('lyrics-source')==1 and next(i for i,c in enumerate(calls) if c['action']=='supplied-lyrics-save')<next(i for i,c in enumerate(calls) if c['action']=='edit-auto-save')
  assert all(c['action']!='auto-analysis' for c in calls),'Saved chord timeline must not be reanalyzed'
  if generate:assert (Path(output)/'Auto PDF.pdf').exists()
 # The existing renderer keeps extended/slash chords and exact supplied wording.
 transcript=dict(language='en',source='supplied-lyrics',segments=[dict(words=[dict(word='Exact',start=1,end=2,sourceLine=0,stanza=0,probability=.9),dict(word='words',start=4,end=5,sourceLine=0,stanza=0,probability=.9)])])
 html,report=auto_pdf.build_html('Fixture',transcript,analysis,10)
 for chord in ['C/B','Gsus4','Fmaj7']:assert chord in html
 assert report['chords']==3 and 'Exact' in html and 'words' in html
print('PASS independent Main/Simple upload, edit-option combinations, reused saved/manual chord timeline, supplied lyrics, continued Auto PDF after hint failure, retained Mac draft and no premature completion')
