"""A temporary audio draft must not create or modify library songs."""
import hashlib,json,math,os,socket,struct,subprocess,tempfile,time,urllib.request,urllib.error,wave
from pathlib import Path
repo=Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory(prefix='glab-auto-api-') as temp:
 root=Path(temp);library=root/'library';library.mkdir();keep=library/'keep.txt';keep.write_text('saved song data')
 wav=root/'test.wav';rate=16000
 with wave.open(str(wav),'wb') as f:
  f.setparams((1,2,rate,0,'NONE','not compressed'))
  for notes in [(146.832,184.997,220),(130.813,164.814,195.998),(146.832,184.997,220)]:
   f.writeframes(b''.join(struct.pack('<h',int(6000*sum(math.sin(2*math.pi*freq*i/rate) for freq in notes)/3)) for i in range(2*rate)))
 mp3=root/'test.mp3';subprocess.run(['ffmpeg','-v','error','-i',str(wav),str(mp3)],check=True)
 with socket.socket() as sock:sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
 env=dict(os.environ,GUITAR_SONG_LIBRARY=str(library),GUITAR_RECORDINGS_ROOT=str(root/'recordings'))
 with (root/'server.log').open('w') as log:
  process=subprocess.Popen([os.environ['GPL_TEST_DOTNET'],str(repo/'src/GuitarPracticeLab.Web/bin/Debug/net10.0/GuitarPracticeLab.Web.dll'),'--urls',f'http://127.0.0.1:{port}'],cwd=repo/'src/GuitarPracticeLab.Web',env=env,stdout=log,stderr=log)
  try:
   base=f'http://127.0.0.1:{port}/api/song-library'
   for _ in range(100):
    try:
     with urllib.request.urlopen(base) as response:assert json.load(response)==[]
     break
    except urllib.error.URLError:time.sleep(.1)
   def draft(data,shift='0'):
    request=urllib.request.Request(base+'/auto-pdf-analysis?shift='+shift,data=data,method='POST',headers={'Content-Type':'application/octet-stream'})
    with urllib.request.urlopen(request,timeout=90) as response:return json.load(response)
   data=mp3.read_bytes();result=draft(data)
   assert result['audioSha256']==hashlib.sha256(data).hexdigest() and result['draft'] and 6<=result['duration']<6.3
   assert [c['name'] for c in result['analysis']['changes']]==['D','C','D'],result
   # Same recording: lower tuning produces higher written guitar shapes.
   # This is compensation, not a pitch change to the audio or an arbitrary key.
   lowered=draft(data,'-1')
   assert lowered['analysis']['shift']==-1 and [c['name'] for c in lowered['analysis']['changes']]==['Eb','C#','Eb'],lowered
   assert lowered['audioSha256']==result['audioSha256'] and lowered['duration']==result['duration']
   assert [c['time'] for c in lowered['analysis']['changes']]==[c['time'] for c in result['analysis']['changes']]
   assert [c['name'] for c in draft(data,'-2')['analysis']['changes']]==['E','D','E']
   assert [c['name'] for c in draft(data,'1')['analysis']['changes']]==['C#','B','C#']
   # Transpose the synthetic recording down one semitone: the -1 PDF must
   # recover the original written D/C/D shapes before rendering.
   down=root/'down.mp3';subprocess.run(['ffmpeg','-v','error','-i',str(mp3),'-af','asetrate=15102,aresample=16000',str(down)],check=True)
   compensated=draft(down.read_bytes(),'-1')
   assert [c['name'] for c in compensated['analysis']['changes']]==['D','C','D'],compensated
   for bad,shift in [(b'broken MP3','0'),(data,'13'),(data,'-13'),(data,'bad')]:
    try:draft(bad,shift);raise AssertionError('Invalid draft request accepted')
    except urllib.error.HTTPError as error:assert error.code==400,error.read()
   assert draft(data)['analysis']==result['analysis'],'A failed draft left the analysis gate locked'
   if os.environ.get('GPL_TEST_AUTO_RECORDING'):
    full=draft(Path(os.environ['GPL_TEST_AUTO_RECORDING']).read_bytes())
    Path(os.environ['GPL_TEST_AUTO_RESULT']).write_text(json.dumps(full))
    print('PASS local full-recording Auto PDF draft:',len(full['analysis']['changes']),'chord changes; editable draft, accuracy not measured')
   assert list(library.iterdir())==[keep] and keep.read_text()=='saved song data'
   print('PASS temporary audio draft detects synthetic D/C/D, binds exact audio bytes, supports negative tuning compensation before PDF generation, rejects invalid files/shifts, releases its gate after failure and leaves saved library data untouched')
  finally:process.terminate();process.wait(timeout=10)
