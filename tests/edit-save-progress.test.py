"""Edit progress covers selected work, streams model output and never completes early."""
import contextlib,io,json,os,subprocess,sys,tempfile
from pathlib import Path
root=Path(__file__).resolve().parents[1]/'tools/mac-song-studio';sys.path.insert(0,str(root))
from edit_progress import EditProgress,stream_process

with tempfile.TemporaryDirectory(prefix='edit-save-progress-') as temporary:
 small=Path(temporary)/'intro.pdf';large=Path(temporary)/'solo.pdf'
 small.write_bytes(b'%PDF-small');large.write_bytes(b'%PDF-'+b'x'*1048576)
 for hints,pdf in [(False,False),(True,False),(False,True),(True,True)]:
  progress=EditProgress(dict(riffPdfs=[str(small),str(large)],prepareEditLyrics=hints,generateAutoPdf=pdf));values=[]
  assert ('lyrics' in progress.bounds)==hints and ('auto' in progress.bounds)==pdf
  for phase in progress.bounds:
   progress.phase=phase
   for percent in [0,50,20,100]:values.append(progress.values(dict(percent=percent,message=phase)))
  assert all(v['estimated'] for v in values)
  assert [v['percent'] for v in values]==sorted(v['percent'] for v in values)
  assert values[0]['percent']==0 and values[-1]['percent']==99
  assert progress.file_percent('riff',str(small))<10
  assert progress.file_percent('riff',str(large))==100
  assert progress.file_percent('riff',str(large))==100,'Repeated acknowledgement must not inflate progress'
 # Child progress is remapped into one selected save phase. A child completion
 # marker is logged rather than being allowed to finish the whole save.
 progress=EditProgress(dict(prepareEditLyrics=True,generateAutoPdf=True));progress.phase='lyrics';events=[]
 script="""import json
for value in [0,50,20,100]:print('GPL_EVENT '+json.dumps(dict(type='progress',stage='separate',percent=value,message='Model work')))
print('GPL_EVENT '+json.dumps(dict(type='complete',message='Child done')))
"""
 with contextlib.redirect_stdout(io.StringIO()) as log:
  stream_process([sys.executable,'-u','-c',script],os.environ.copy(),lambda **value:events.append(progress.values(value)))
 assert len(events)==4 and events[-1]['percent']<99
 assert [e['percent'] for e in events]==sorted(e['percent'] for e in events)
 assert '  GPL_EVENT ' in log.getvalue(),'Child completion must not become a Mac completion event'
 progress.phase='auto';events=[]
 with contextlib.redirect_stdout(io.StringIO()):
  stream_process([sys.executable,'-u','-c',"print('50%|a| 1it/s',flush=True)"],os.environ.copy(),lambda **value:events.append(progress.values(value)),kind='separate',progress_range=(18,50))
 assert len(events)==1 and progress.bounds['auto'][0]<events[0]['percent']<progress.bounds['auto'][1]
 try:
  with contextlib.redirect_stdout(io.StringIO()):stream_process([sys.executable,'-c',"print('GPL_EVENT {\"type\":\"progress\",\"percent\":50}');raise SystemExit(7)"],os.environ.copy(),lambda **value:events.append(progress.values(value)))
  raise AssertionError('Failed processing was accepted')
 except subprocess.CalledProcessError as error:assert error.returncode==7
 assert all(e['percent']<100 for e in events)
print('PASS optional phase weights, byte-weighted file acknowledgements, monotonic estimates, streamed child/model progress, no premature completion and failed-tool handling')
