"""Supplied text persists independently of speech hints; no live Pi writes."""
import hashlib,json,os,socket,subprocess,tempfile,time,urllib.request,urllib.error
from pathlib import Path
repo=Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory(prefix='glab-supplied-lyrics-') as temp:
 root=Path(temp);folder=root/'library'/'11111111111111111111111111111111';folder.mkdir(parents=True)
 sid='11111111-1111-1111-1111-111111111111';metadata=dict(id=sid,title='Test',pdfFile='original.pdf',pages=1,updated='2026-11-30T08:00:00Z',notes='Keep notes',audioFile='original.mp3',audioName='original.mp3',duration=10,cues=[dict(time=1,page=1,position=.1)],chordAnalysis=dict(changes=[dict(time=0,name='D')],corrected=True),rhythm=dict(bpm=90,meter='4/4'))
 (folder/'original.mp3').write_bytes(b'fixture audio');audio_hash=hashlib.sha256(b'fixture audio').hexdigest();(folder/'song.json').write_text(json.dumps(metadata));(folder/'original.pdf').write_bytes(b'%PDF-test');(folder/'guitar-auto-pdf-saved.json').write_text('{"anchors":{"0":"1:2"}}');baseline=(folder/'guitar-auto-pdf-saved.json').read_bytes()
 with socket.socket() as sock:sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
 env=dict(os.environ,GUITAR_SONG_LIBRARY=str(root/'library'),GUITAR_RECORDINGS_ROOT=str(root/'recordings'))
 with (root/'server.log').open('w') as log:
  p=subprocess.Popen([os.environ['GPL_TEST_DOTNET'],str(repo/'src/GuitarPracticeLab.Web/bin/Debug/net10.0/GuitarPracticeLab.Web.dll'),'--urls',f'http://127.0.0.1:{port}'],cwd=repo/'src/GuitarPracticeLab.Web',env=env,stdout=log,stderr=log)
  try:
   base=f'http://127.0.0.1:{port}/api/song-library/{sid}/supplied-lyrics'
   def call(method='GET',body=None):
    request=urllib.request.Request(base,method=method,data=json.dumps(body).encode() if body is not None else None,headers={'Content-Type':'application/json'})
    with urllib.request.urlopen(request,timeout=5) as r:return json.load(r)
   for _ in range(100):
    try:call();break
    except urllib.error.URLError:time.sleep(.1)
   assert call()['text']==''
   with urllib.request.urlopen(base.rsplit('/',2)[0],timeout=5) as response:before=json.load(response)[0]
   text='מי הולך היום בשוק\nבסמטאות הצוננות\n\nיד ביד עם אהבה ראשונה'
   saved=call('PUT',dict(text=text,expectedUpdated=metadata['updated']));assert call()['text']==text and saved['song']['notes']=='Keep notes'
   value=json.loads((folder/'song.json').read_text())
   for key in ['cues','chordAnalysis','rhythm','notes']:assert saved['song'][key]==before[key],key
   assert 'lyricHints' not in value or value['lyricHints'] is None
   assert (folder/'guitar-auto-pdf-saved.json').read_bytes()==baseline
   first_manual_guard=call('PUT',dict(text='An automatic first generation',onlyIfEmpty=True,audioSha256=audio_hash))
   assert first_manual_guard['kept'] and first_manual_guard['text']==text and first_manual_guard['song']['updated']==saved['song']['updated']
   revision=value['updated'];again=call('PUT',dict(text=text,expectedUpdated=revision));assert again['song']['updated']==saved['song']['updated']
   for invalid,status in [(dict(text='new',expectedUpdated=metadata['updated']),409),(dict(text='x'*50001),400)]:
    try:call('PUT',invalid);raise AssertionError('Invalid source save accepted')
    except urllib.error.HTTPError as error:assert error.code==status
   assert call()['text']==text
   call('PUT',dict(text='',expectedUpdated=revision));assert call()['text']=='' and not (folder/'supplied-lyrics.txt').exists()
   assert call()['supportsGeneratedLyrics'] is True
   try:call('PUT',dict(text='Generated lyric words',onlyIfEmpty=True,audioSha256='wrong'));raise AssertionError('Stale recording accepted')
   except urllib.error.HTTPError as error:assert error.code==409
   generated=call('PUT',dict(text='Generated lyric words\nAnother editable line',onlyIfEmpty=True,audioSha256=audio_hash));assert generated['kept'] is False
   generated_revision=generated['song']['updated'];kept=call('PUT',dict(text='A different automatic draft',onlyIfEmpty=True,audioSha256=audio_hash));assert kept['kept'] and kept['text']==generated['text'] and kept['song']['updated']==generated_revision
   manual=call('PUT',dict(text='My manually corrected words',expectedUpdated=generated_revision));assert manual['text']=='My manually corrected words'
   preserved=call('PUT',dict(text='Another automatic recognition',onlyIfEmpty=True,audioSha256=audio_hash));assert preserved['kept'] and preserved['text']==manual['text'] and preserved['song']['updated']==manual['song']['updated']
   assert (folder/'guitar-auto-pdf-saved.json').read_bytes()==baseline
   print('PASS supplied text saves without timing hints, exact Hebrew stanza retention, idempotent saves, stale/oversized rejection, explicit clear generated-text fill, manual correction preservation, recording binding and preserved chords/rhythm/cues/notes/PDF sync')
  finally:p.terminate();p.wait(timeout=10)
