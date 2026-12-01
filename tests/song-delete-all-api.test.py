"""Complete song deletion is revision-checked and does not remove another song's files."""
import json,os,socket,subprocess,tempfile,time,urllib.request,urllib.error
from pathlib import Path
repo=Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory(prefix='glab-delete-test-') as temp:
 root=Path(temp);library=root/'library';recordings=root/'recordings';recordings.mkdir();sid='11111111-1111-1111-1111-111111111111';other='22222222-2222-2222-2222-222222222222';updated='2026-11-30T08:00:00+00:00'
 folder=library/sid.replace('-','');folder.mkdir(parents=True);otherdir=library/other.replace('-','');otherdir.mkdir()
 metadata=dict(id=sid,title='Song',pdfStem='Song',pdfFile='original.pdf',audioName='Shared.mp3',backingName='Song-backing.mp3',updated=updated,pages=1)
 (folder/'song.json').write_text(json.dumps(metadata));(folder/'original.pdf').write_bytes(b'%PDF-test');(folder/'riff.pdf').write_bytes(b'%PDF-riff');(folder/'lyric-hints.json').write_text('{}');(folder/'sync-state.json').write_text('{}')
 (otherdir/'song.json').write_text(json.dumps(dict(id=other,title='Other',pdfStem='Other',pdfFile='original.pdf',audioName='Shared.mp3',updated=updated,pages=1)));(otherdir/'original.pdf').write_bytes(b'%PDF-other')
 files=['Song.pdf','Song-simple.pdf','Song-original.mp3','Song-backing.mp3','Shared.mp3','Other.pdf','Other-original.mp3']
 for name in files:(recordings/name).write_text(name)
 original_other=(otherdir/'song.json').read_bytes()
 with socket.socket() as sock:sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
 env=dict(os.environ,GUITAR_SONG_LIBRARY=str(library),GUITAR_RECORDINGS_ROOT=str(recordings))
 with (root/'server.log').open('w') as log:
  process=subprocess.Popen([os.environ['GPL_TEST_DOTNET'],str(repo/'src/GuitarPracticeLab.Web/bin/Debug/net10.0/GuitarPracticeLab.Web.dll'),'--urls',f'http://127.0.0.1:{port}'],cwd=repo/'src/GuitarPracticeLab.Web',env=env,stdout=log,stderr=log)
  try:
   base=f'http://127.0.0.1:{port}/api/song-library'
   for _ in range(100):
    try:
     with urllib.request.urlopen(base) as response:json.load(response)
     break
    except urllib.error.URLError:time.sleep(.1)
   def delete(revision):
    import urllib.parse
    request=urllib.request.Request(base+'/'+sid+'/all-data?'+urllib.parse.urlencode({'expectedUpdated':revision}),method='DELETE')
    with urllib.request.urlopen(request) as response:return json.load(response)
   for revision in ['', '2026-11-29T08:00:00Z']:
    try:delete(revision);raise AssertionError('Stale delete accepted')
    except urllib.error.HTTPError as error:assert error.code==409
   assert folder.exists() and len(list(recordings.iterdir()))==len(files)
   result=delete(updated);assert result['allDataDeleted'] and result['recordingFilesRemoved']==4 and result['sharedFilesKept']==1
   assert not folder.exists() and (otherdir/'song.json').read_bytes()==original_other
   assert sorted(p.name for p in recordings.iterdir())==['Other-original.mp3','Other.pdf','Shared.mp3']
   print('PASS full selected-song data deletion, stale/missing revision rejection, main/simple/original/backing cleanup, shared recording protection and unchanged other song')
  finally:process.terminate();process.wait(timeout=10)
