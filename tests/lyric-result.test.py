"""An evidence check with no safe hints must not upload or erase saved hints."""
import contextlib,importlib.util,io,json,sys,tempfile
from pathlib import Path
root=Path(__file__).resolve().parents[1]/'tools/mac-song-studio';sys.path.insert(0,str(root))
from lyric_result import write_result,read_result
spec=importlib.util.spec_from_file_location('studio_worker',root/'worker.py');worker=importlib.util.module_from_spec(spec);spec.loader.exec_module(worker)
context=dict(audioSha256='audio',sequenceSha256='pdf')
with tempfile.TemporaryDirectory() as temporary:
 job=Path(temporary);(job/'lyric-hints.json').write_text('stale output')
 result=write_result(job,context,[{}]);assert result['status']=='insufficient-evidence' and not (job/'lyric-hints.json').exists()
 assert read_result(job)[0] is None
 class RefuseUpload:
  def remote(self,request):raise AssertionError('Uncertain hints must not be sent to the Pi')
 with contextlib.redirect_stdout(io.StringIO()) as log:worker.finish_lyrics(RefuseUpload(),job,'song')
 events=[json.loads(line[10:]) for line in log.getvalue().splitlines()]
 assert [e['type'] for e in events]==['complete'] and 'Existing lyric hints and chord edits were kept.' in events[0]['warnings']
 hints=[dict(time=i,word='TEST',reviewRequired=True) for i in range(3)]
 result=write_result(job,context,hints);assert result['status']=='prepared';doc,_=read_result(job);assert doc==dict(context,hints=hints)
 class Save:
  def remote(self,request):
   assert request==dict(action='lyrics-save',songId='song',document=doc);return dict(song={'id':'song'},message='Saved hints')
 with contextlib.redirect_stdout(io.StringIO()) as log:worker.finish_lyrics(Save(),job,'song')
 events=[json.loads(line[10:]) for line in log.getvalue().splitlines()]
 assert [e['type'] for e in events]==['progress','song','complete']
print('PASS insufficient evidence finishes clearly without Pi writes or stale output; reliable hints retain the normal save path')
