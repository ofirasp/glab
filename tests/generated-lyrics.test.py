"""Recognized wording is editable without replacing supplied text or timing edits."""
import contextlib,hashlib,io,json,sys,tempfile
from pathlib import Path
from unittest.mock import patch
root=Path(__file__).resolve().parents[1]/'tools/mac-song-studio';sys.path.insert(0,str(root))
import worker,supplied_lyrics,remote_import
sid='11111111-1111-1111-1111-111111111111';audio_hash=hashlib.sha256(b'fixture audio').hexdigest()
with tempfile.TemporaryDirectory() as temporary:
 job=Path(temporary);(job/'context.json').write_text(json.dumps(dict(audioSha256=audio_hash)))
 rows=['First generated lyric line.','עוד שורה שניתן לתקן']
 (job/'whisper.json').write_text(json.dumps(dict(segments=[dict(text=' '+rows[0]+' '),dict(text=rows[1])]),ensure_ascii=False))
 assert supplied_lyrics.recognized_text(job)=='\n'.join(rows)
 calls=[];events=[]
 class Connection:
  def remote(self,c):
   calls.append(c);return dict(song=dict(id=sid,title='Fixture',updated='new'),text=c['text'],kept=False)
 with patch.object(worker,'event',side_effect=lambda kind,**v:events.append((kind,v))):
  result=worker.save_generated_lyrics(Connection(),sid,job,expected_updated='before')
 assert calls==[dict(action='supplied-lyrics-save',songId=sid,text='\n'.join(rows),onlyIfEmpty=True,audioSha256=audio_hash,expectedUpdated='before')]
 assert events[-1][0]=='lyrics-source' and events[-1][1]['text']=='\n'.join(rows)
 # Lack of reliable hint matches must not discard the editable recognized words.
 (job/'lyric-result.json').write_text(json.dumps(dict(status='insufficient-evidence',message='No reliable hints')))
 with patch.object(worker,'event'),contextlib.redirect_stdout(io.StringIO()):assert worker.finish_lyrics(Connection(),job,sid)=='No reliable hints'
 assert len(calls)==2
 # Existing saved/manual wording wins even if it differs from the recognition.
 class Existing:
  def remote(self,c):return dict(song=dict(id=sid,title='Fixture',updated='same'),text='My corrected saved wording',kept=True)
 with patch.object(worker,'event',side_effect=lambda kind,**v:events.append((kind,v))):worker.save_generated_lyrics(Existing(),sid,job)
 assert events[-1][1]['text']=='My corrected saved wording'
 supplied_lyrics.stage(job,'Manual words must stay')
 with patch.object(worker,'event'):assert worker.save_generated_lyrics(Connection(),sid,job) is None
 assert len(calls)==2
# Automatic saves require a Pi that understands the atomic keep-existing flag.
for supported in [False,True]:
 calls=[]
 def api(path,method,body,data):
  calls.append((method,body))
  return dict(supportsGeneratedLyrics=supported) if method=='GET' else dict(kept=False)
 try:
  remote_import.execute(dict(action='supplied-lyrics-save',songId=sid,text='Generated source lyric',onlyIfEmpty=True,audioSha256=audio_hash),api=api)
  assert supported
 except ValueError as error:assert not supported and 'latest Pi updater' in str(error)
 assert [m for m,_ in calls]==(['GET','PUT'] if supported else ['GET'])
 if supported:assert calls[-1][1]['onlyIfEmpty'] is True and calls[-1][1]['audioSha256']==audio_hash
print('PASS generated English/Hebrew text, segment lines, insufficient-hint persistence, manual-source protection, exact saved wording, recording binding and safe refusal on older Pi versions')
