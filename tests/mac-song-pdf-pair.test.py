"""Title-named main/simple sheets share one song and require replacement consent."""
import contextlib,importlib.util,io,json,hashlib,os,shutil,sys,tempfile,subprocess
from pathlib import Path
from unittest.mock import patch
root=Path(__file__).resolve().parents[1]/'tools/mac-song-studio';sys.path.insert(0,str(root))
def load(name):
 spec=importlib.util.spec_from_file_location(name,root/(name+'.py'));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
remote=load('remote_import');worker=load('worker')
with tempfile.TemporaryDirectory() as temporary:
 home=Path(temporary);recordings=home/'GuitarPracticeLab/recordings';recordings.mkdir(parents=True);title='Artist - Song';sid='11111111-1111-1111-1111-111111111111'
 def stage_job(job,parts):
  incoming=home/'GuitarPracticeLab/incoming'/job;incoming.mkdir(parents=True)
  for name,data in zip(['source.pdf','source-original.mp3','source-backing.mp3','source-simple.pdf'],parts):(incoming/name).write_bytes(data)
  return dict(action='publish',name=title,job=job,hashes=[hashlib.sha256(data).hexdigest() for data in parts],hasSimple=len(parts)==4,analyze=False,replace=False)
 parts=[b'%PDF-main',b'original audio',b'backing audio',b'%PDF-simple'];config=stage_job('a'*32,parts);requests=[]
 def api(path,method,body,data):
  requests.append(path)
  if '/pdf?' in path:assert data==parts[0];return dict(id=sid,hasAudio=False,audioVersion='')
  if '/audio?' in path:
   assert data in parts[1:3];return dict(id=sid,hasBacking=True,audioVersion='audio-v1')
  raise AssertionError(path)
 result=remote.execute(config,home,api)
 expected=[title+'.pdf',title+'-original.mp3',title+'-backing.mp3',title+'-simple.pdf']
 assert result['files']==expected and [p.read_bytes() for p in [recordings/n for n in expected]]==parts
 assert sum('/pdf?' in path for path in requests)==1,'Simple sheet must not create a second song'
 folder=home/'GuitarPracticeLab/song-library'/sid;folder.mkdir(parents=True)
 metadata=dict(id=sid,title=title,pdfStem='Old filename',pdfHash='old-hash',pdfFile='original.pdf',notes='Keep notes',cues=[dict(time=1)])
 (folder/'song.json').write_text(json.dumps(metadata));(folder/'original.pdf').write_bytes(b'%PDF-old')
 checked=remote.execute(dict(action='check',name='artist - song',hasSimple=True,imported=True),home)
 assert checked['libraryExisting'] and title in checked['existingTitles'] and len(checked['existing'])==4
 replacement=stage_job('b'*32,[*parts[:3],b'%PDF-new simple'])
 try:remote.execute(replacement,home,api);raise AssertionError('Unconfirmed replacement accepted')
 except ValueError as error:assert 'Confirm replacement' in str(error)
 assert (recordings/expected[3]).read_bytes()==parts[3]
 replacement['replace']=True;requests.clear();remote.execute(replacement,home,api)
 assert requests[0].startswith('/'+sid+'/pdf?') and 'rename=true' in requests[0] and 'keepCues=true' in requests[0]
 backup=recordings/'.song-studio-backups'/('b'*32)
 assert (backup/expected[3]).read_bytes()==parts[3] and (backup/('song-'+sid+'.json')).exists()
 assert (recordings/expected[3]).read_bytes()==b'%PDF-new simple'
 # A missing fourth file/hash must be rejected before replacing any song files.
 broken=stage_job('c'*32,parts);broken['hashes']=broken['hashes'][:3];broken['replace']=True
 try:remote.execute(broken,home,api);raise AssertionError('Incomplete pair accepted')
 except ValueError as error:assert 'incomplete' in str(error)
 assert (recordings/expected[3]).read_bytes()==b'%PDF-new simple'
 # The Mac validates both file roles and never infers the title from either file.
 main=home/'Unrelated main filename.pdf';simple=home/'Other simple filename.pdf';main.write_bytes(parts[0]);simple.write_bytes(parts[3])
 valid=dict(action='check-upload',target='ofiras@glab.local',name=title,pdf=str(main),simplePdf=str(simple),url='https://www.youtube.com/watch?v=J9JOut9yh5g')
 assert worker.validate(dict(valid))['name']==title
 for bad in [dict(name=''),dict(simplePdf=str(main)),dict(simplePdf=str(home/'missing.pdf'))]:
  try:worker.validate({**valid,**bad});raise AssertionError('Invalid title/PDF pair accepted')
  except ValueError:pass
 # Check-only stops before downloading or separating audio.
 class Connection:
  def __init__(self,*args):pass
  def connect(self):pass
  def close(self):pass
  def remote(self,c):assert c['hasSimple'] and c['name']==title;return checked
 with patch.object(worker,'SSH',Connection),patch.object(worker,'load_helper') as models,contextlib.redirect_stdout(io.StringIO()) as out:
  models.return_value.is_youtube.side_effect=lambda value:value
  worker.run(dict(valid))
  assert not models.return_value.prepare_runtime.called and not models.return_value.download.called
 events=[json.loads(line[10:]) for line in out.getvalue().splitlines() if line.startswith('GPL_EVENT ')];assert events[-2]['type']=='upload-check' and events[-1]['type']=='complete'
 # Transfer role names are explicit even when both local PDFs have arbitrary filenames.
 with patch.object(worker.SSH,'connect'),patch.object(worker.subprocess,'run',return_value=subprocess.CompletedProcess([],0)) as run:
  connection=worker.SSH('ofiras@glab.local','');connection.send([main,home/'a.mp3',home/'b.mp3',simple],'d'*32)
  assert run.call_args_list[-1].args[0][-1].endswith('/source-simple.pdf')
  connection.temporary.cleanup()
print('PASS mandatory independent title, main/simple filename roles, both MP3 names, single-song import, early case-insensitive title warning, explicit replacement/backups, and incomplete-upload rejection')
