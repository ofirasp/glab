"""PDF edits and generated versions use temporary local library data only."""
import hashlib,json,os,socket,subprocess,tempfile,time,urllib.request,urllib.error,urllib.parse
from pathlib import Path
repo=Path(__file__).resolve().parents[1]
def pdf(text):
 content=('BT /F1 18 Tf 40 100 Td ('+text+') Tj ET').encode()
 objects=[b'<< /Type /Catalog /Pages 2 0 R >>',b'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',b'<< /Length '+str(len(content)).encode()+b' >>\nstream\n'+content+b'\nendstream']
 data=b'%PDF-1.4\n';offsets=[0]
 for n,obj in enumerate(objects,1):offsets.append(len(data));data+=str(n).encode()+b' 0 obj\n'+obj+b'\nendobj\n'
 start=len(data);data+=b'xref\n0 6\n0000000000 65535 f \n'+b''.join(f'{o:010d} 00000 n \n'.encode() for o in offsets[1:])+f'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n{start}\n%%EOF\n'.encode();return data

with tempfile.TemporaryDirectory(prefix='edit-pdf-api-') as temporary:
 root=Path(temporary);library=root/'library';recordings=root/'recordings';recordings.mkdir()
 sid='11111111-1111-1111-1111-111111111111';folder=library/sid.replace('-','');folder.mkdir(parents=True)
 original=pdf('C original sheet');(folder/'original.pdf').write_bytes(original);audio=b'original recording';(folder/'audio.mp3').write_bytes(audio);(folder/'backing.mp3').write_bytes(b'backing recording')
 analysis=dict(shift=0,changes=[dict(time=0,name='C',pdfChordIndex=17),dict(time=3,name='Fmaj7',pdfChordIndex=19)],corrected=True)
 song=dict(id=sid,title='Fixture Song',pdfStem='',pdfFile='original.pdf',pdfHash=hashlib.sha256(original).hexdigest().upper(),pages=1,audioFile='audio.mp3',audioHash=hashlib.sha256(audio).hexdigest(),audioName='Fixture Song-original.mp3',backingFile='backing.mp3',backingName='Fixture Song-backing.mp3',duration=10,backingDuration=10,notes='Keep these notes',lessonUrl='https://example.com/lesson',chordAnalysis=analysis,rhythm=dict(bpm=120,meter='4/4',firstDownbeat=0),updated='2026-12-01T08:00:00Z',cues=[dict(time=1,page=1,position=.2)])
 (folder/'song.json').write_text(json.dumps(song));(folder/'supplied-lyrics.txt').write_text('The exact words\nAnother lyric line')
 old_simple=pdf('C easy sheet');(recordings/'Fixture Song-simple.pdf').write_bytes(old_simple)
 with socket.socket() as sock:sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
 env=dict(os.environ,GUITAR_SONG_LIBRARY=str(library),GUITAR_RECORDINGS_ROOT=str(recordings))
 with (root/'server.log').open('w') as log:
  process=subprocess.Popen([os.environ['GPL_TEST_DOTNET'],str(repo/'src/GuitarPracticeLab.Web/bin/Debug/net10.0/GuitarPracticeLab.Web.dll'),'--urls',f'http://127.0.0.1:{port}'],cwd=repo/'src/GuitarPracticeLab.Web',env=env,stdout=log,stderr=log)
  try:
   base=f'http://127.0.0.1:{port}/api/song-library'
   def call(path='',data=None):
    request=urllib.request.Request(base+path,data=data,headers={'Content-Type':'application/octet-stream'} if data is not None else {},method='POST' if data is not None else 'GET')
    with urllib.request.urlopen(request,timeout=20) as response:return json.load(response)
   for _ in range(100):
    try:call();break
    except urllib.error.URLError:time.sleep(.1)
   baseline=call()[0];analysis=baseline['chordAnalysis']
   assert call('/'+sid+'/pdf-variants')['simple']
   def upload(kind,data,revision):return call('/'+sid+'/pdf-variant?'+urllib.parse.urlencode(dict(variant=kind,expectedUpdated=revision)),data)
   for revision in ['', '2020-01-01T00:00:00Z']:
    try:upload('simple',pdf('D replacement'),revision);raise AssertionError('stale write accepted')
    except urllib.error.HTTPError as error:assert error.code==409
   assert (recordings/'Fixture Song-simple.pdf').read_bytes()==old_simple
   saved=upload('simple',pdf('D replacement'),song['updated'])['song']
   for field in ['chordAnalysis','notes','lessonUrl','rhythm','cues']:assert saved[field]==baseline[field],field
   assert (folder/'original.pdf').read_bytes()==original and (folder/'audio.mp3').read_bytes()==audio
   backups=list((folder/'pdf-backups').glob('*/simple.pdf'));assert len(backups)==1 and backups[0].read_bytes()==old_simple
   revision=saved['updated'];assert upload('simple',pdf('D replacement'),revision)['song']['updated']==revision
   context=call('/'+sid+'/edit-auto-pdf');assert context['song']['chordAnalysis']==analysis and context['text'].startswith('The exact words')
   before=(folder/'song.json').read_bytes();auto=call('/'+sid+'/edit-auto-pdf?'+urllib.parse.urlencode({'expectedUpdated':revision}),pdf('C auto words'))['autoSong']
   assert (folder/'song.json').read_bytes()==before and auto['pdfStem']=='Fixture Song-auto' and auto['chordAnalysis']=={**analysis,'changes':[{**c,'pdfChordIndex':None} for c in analysis['changes']]}
   assert auto['title']==song['title'],'Auto PDF must keep the song title without an auto suffix'
   child=library/auto['id'].replace('-','');metadata=json.loads((child/'song.json').read_text());assert (child/metadata['audioFile']).read_bytes()==audio
   assert (child/'supplied-lyrics.txt').read_text()==(folder/'supplied-lyrics.txt').read_text()
   regenerated=call('/'+sid+'/edit-auto-pdf?'+urllib.parse.urlencode({'expectedUpdated':revision}),pdf('C revised auto words'))['autoSong'];assert regenerated['id']==auto['id']
   assert len(list(child.glob('pdf-backups/*/auto.pdf')))==1
   assert (folder/'song.json').read_bytes()==before
   def rename(title,expected):
    request=urllib.request.Request(base+'/'+sid+'/title',method='PUT',headers={'Content-Type':'application/json'},data=json.dumps(dict(title=title,expectedUpdated=expected)).encode())
    with urllib.request.urlopen(request,timeout=20) as response:return json.load(response)
   for title,expected,status in [('',revision,400),('New song','2020-01-01T00:00:00Z',409)]:
    try:rename(title,expected);raise AssertionError('Invalid title edit accepted')
    except urllib.error.HTTPError as error:assert error.code==status
   renamed=rename('Renamed song',revision);revision=renamed['updated']
   assert renamed['title']=='Renamed song' and renamed['pdfStem']=='Fixture Song'
   assert renamed['chordAnalysis']==analysis and renamed['notes']==baseline['notes']
   assert json.loads((child/'song.json').read_text())['title']=='Renamed song'
   assert (child/metadata['audioFile']).read_bytes()==audio and (folder/'original.pdf').read_bytes()==original
   regenerated=call('/'+sid+'/edit-auto-pdf?'+urllib.parse.urlencode({'expectedUpdated':revision}),pdf('C renamed auto words'))['autoSong']
   assert regenerated['id']==auto['id'] and regenerated['title']=='Renamed song'
   # Main replacement uses the established reset policy and retains recovery files.
   saved=upload('main',pdf('D new main'),revision)['song'];assert saved['chordAnalysis'] is None
   for field in ['notes','lessonUrl','rhythm','cues']:assert saved[field]==baseline[field],field
   assert (folder/'original.pdf').read_bytes()==original and (folder/'audio.mp3').read_bytes()==audio
   assert list(folder.glob('pdf-backups/*/main.pdf'))
   assert len(call())==2
   print('PASS revision checks, Main/Simple replacement, identical-upload preservation, recovery copies, untouched audio/notes/main corrections, Auto PDF sibling creation/regeneration supplied-lyric retention, revision-checked title edits and linked-version display names')
  finally:process.terminate();process.wait(timeout=10)
