"""One Edit save carries notes/title, images, riff changes and optional processing."""
import base64,contextlib,io,json,sys,tempfile
from pathlib import Path
from unittest.mock import patch
root=Path(__file__).resolve().parents[1]/'tools/mac-song-studio';sys.path.insert(0,str(root))
import worker,remote_import
sid='11111111-1111-1111-1111-111111111111';rid='22222222-2222-2222-2222-222222222222'
with tempfile.TemporaryDirectory(prefix='shared-edit-save-') as temporary:
 folder=Path(temporary);first=folder/'Intro.pdf';second=folder/'Solo.pdf'
 first.write_bytes(b'%PDF-intro');second.write_bytes(b'%PDF-solo');image=folder/'image.jpg';image.write_bytes(b'jpg')
 config=dict(action='edit',songId=sid,title='New title',notes='Practice notes',lessonUrl='',images=[str(image)],riffPdfs=[str(first),str(second)],removeRiffs=[rid],target='ofiras@glab.local',expectedUpdated='old',baseline=dict(notes='',lessonUrl='',title='Old title'),prepareEditLyrics=True,generateAutoPdf=True)
 calls=[];options=[]
 song=dict(id=sid,title='Old title',updated='old',notes='',lessonUrl='',riffs=[])
 class SSH:
  def __init__(self,*a):pass
  def connect(self):pass
  def close(self):pass
  def remote(self,c):
   calls.append(c)
   if c['action']=='edit':song.update(title=c['title'],notes=c['notes'],updated='new')
   if c['action']=='riff':assert base64.b64decode(c['data']) in [first.read_bytes(),second.read_bytes()]
   return dict(song=dict(song))
 def convert(command,**kwargs):Path(command[-1]).write_bytes(b'converted jpg');return type('Result',(),{'returncode':0})()
 def process(connection,received):
  assert [c['action'] for c in calls]==['edit','image','riff-delete','riff','riff']
  assert received['prepareEditLyrics'] and received['generateAutoPdf'];options.append(True)
  return 'Selected options finished.',None,[]
 with patch.object(worker,'SSH',SSH),patch.object(worker.subprocess,'run',side_effect=convert),patch.object(worker,'process_edit_options',side_effect=process),contextlib.redirect_stdout(io.StringIO()) as log:worker.run(dict(config))
 events=[json.loads(line[10:]) for line in log.getvalue().splitlines() if line.startswith('GPL_EVENT ')]
 assert [e['riffUploaded'] for e in events if 'riffUploaded' in e]==[str(first),str(second)]
 assert [e['riffRemoved'] for e in events if 'riffRemoved' in e]==[rid]
 assert events[-1]['type']=='complete' and options and calls[0]['title']=='New title'
 progress=[e['percent'] for e in events if e['type']=='progress']
 assert progress[0]==0 and progress[-1]==99 and progress==sorted(progress) and all(value<100 for value in progress)
 assert any(e['type']=='progress' and 'Riff PDF saved' in e.get('message','') for e in events)
 assert worker.EDIT_PROGRESS is None,'Edit progress must not leak into later jobs'

 # A failed second upload must acknowledge only completed changes, retaining
 # the remaining PDF in the Mac's pending list for retry.
 events=[];calls=[]
 class FailingSSH(SSH):
  def remote(self,c):
   if c['action']=='riff' and c['name']=='Solo.pdf':raise ValueError('Upload interrupted')
   return super().remote(c)
 with patch.object(worker,'SSH',FailingSSH),patch.object(worker.subprocess,'run',side_effect=convert),patch.object(worker,'process_edit_options') as processing,contextlib.redirect_stdout(io.StringIO()) as log:
  try:worker.run(dict(config));raise AssertionError('failed upload accepted')
  except ValueError as error:assert 'still pending' in str(error)
  processing.assert_not_called()
 events=[json.loads(line[10:]) for line in log.getvalue().splitlines() if line.startswith('GPL_EVENT ')]
 assert [e['riffUploaded'] for e in events if 'riffUploaded' in e]==[str(first)]
 assert not any(e['type']=='complete' for e in events)
 assert all(e.get('percent',0)<100 for e in events) and worker.EDIT_PROGRESS is None
 for extra in [dict(riffPdfs=[str(image)]),dict(removeRiffs=['../escape']),dict(title='')]:
  with patch.object(worker,'SSH') as ssh:
   try:worker.run({**config,**extra});raise AssertionError('invalid save accepted')
   except ValueError:pass
   ssh.assert_not_called()
 # The bridge uses the post-save revision when renaming, retaining genuine
 # title conflicts instead of silently adopting a concurrent rename.
 requests=[];latest=dict(song,title='Old title',notes='',lessonUrl='',updated='latest')
 def api(path,method,body,data):
  if method=='GET':return [latest]
  requests.append((path,body))
  if path.endswith('/title'):return dict(latest,title=body['title'],updated='renamed')
  return dict(latest,updated='saved-notes')
 remote_import.execute(config,api=api)
 assert requests[0][1]['expectedUpdated']=='latest' and requests[1][1]==dict(title='New title',expectedUpdated='saved-notes')
 latest['title']='Concurrent title';requests=[];remote_import.execute(config,api=api);assert requests[0][1]['expectedUpdated']=='old'
 # An old Pi must be rejected before any metadata write, keeping all pending edits.
 writes=[]
 def old_pi(path,method,body,data):
  if method=='GET':raise ValueError('HTTP 404')
  writes.append(path)
 try:remote_import.execute(config,api=old_pi);raise AssertionError('Old Pi accepted title save')
 except ValueError as error:assert 'Pending edits were kept' in str(error)
 assert not writes
print('PASS unified Edit save ordering, riff additions/removals, partial retry acknowledgements, validation before writes, title save revision and concurrent-title protection')
