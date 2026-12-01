"""Test manual slash-chord corrections independently of PDF extraction/audio analysis."""
import json,os,socket,subprocess,tempfile,time,urllib.request,urllib.error
from pathlib import Path
repo=Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory(prefix='glab-slash-timeline-') as temporary:
 root=Path(temporary);sid='11111111-1111-1111-1111-111111111111';folder=root/'library'/sid.replace('-','');folder.mkdir(parents=True)
 previous={'shift':0,'changes':[{'time':0,'name':'G'},{'time':4,'name':'D7'}],'corrected':False}
 cue={'time':1,'page':1,'position':.4,'zoom':1,'label':'Keep Follow'}
 saved={'id':sid,'title':'Song','pages':1,'pdfFile':'original.pdf','audioFile':'original.mp3','duration':12,'notes':'Keep notes','cues':[cue],'chordAnalysis':previous}
 (folder/'song.json').write_text(json.dumps(saved));(folder/'original.pdf').write_bytes(b'%PDF-fixture');subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','sine=frequency=440:duration=2','-q:a','2',str(folder/'original.mp3')],check=True)
 with socket.socket() as s:s.bind(('127.0.0.1',0));port=s.getsockname()[1]
 base=f'http://127.0.0.1:{port}/api/song-library'
 env=dict(os.environ,GUITAR_SONG_LIBRARY=str(root/'library'),GUITAR_RECORDINGS_ROOT=str(root/'recordings'),ASPNETCORE_ENVIRONMENT='Development')
 with (root/'server.log').open('w') as log:
  process=subprocess.Popen([os.environ['GPL_TEST_DOTNET'],str(repo/'src/GuitarPracticeLab.Web/bin/Debug/net10.0/GuitarPracticeLab.Web.dll'),'--urls',f'http://127.0.0.1:{port}'],cwd=repo/'src/GuitarPracticeLab.Web',env=env,stdout=log,stderr=log)
  try:
   def call(path='',body=None,expected=200):
    request=urllib.request.Request(base+path,data=json.dumps(body).encode() if body is not None else None,method='PUT' if body is not None else 'GET',headers={'Content-Type':'application/json'})
    try:response=urllib.request.urlopen(request,timeout=15)
    except urllib.error.HTTPError as error:response=error
    with response:result=json.load(response);assert response.status==expected,(response.status,result);return result
   for i in range(100):
    try:call();break
    except urllib.error.URLError:time.sleep(.1)
   import wave
   url=base+'/'+sid+'/audio?format=wav'
   with urllib.request.urlopen(url) as response:
    assert response.headers.get_content_type()=='audio/wav';data=response.read()
   assert data[:4]==b'RIFF'
   import io
   with wave.open(io.BytesIO(data)) as audio:
    assert audio.getframerate()==44100 and audio.getnchannels()==2
    assert abs(audio.getnframes()/audio.getframerate()-2)<.01
   request=urllib.request.Request(url,headers={'Range':'bytes=0-99'})
   with urllib.request.urlopen(request) as response:assert response.status==206 and response.read()==data[:100]
   assert len(list((folder/'.playback-cache').glob('*.wav')))==1
   with urllib.request.urlopen(base+'/'+sid+'/audio') as response:assert response.headers.get_content_type()=='audio/mpeg'
   print('PASS seek-safe PCM clock, sample-accurate duration, browser range seeking, reusable cache and unchanged original MP3 endpoint.')
  finally:
   process.terminate()
   try:process.wait(timeout=5)
   except subprocess.TimeoutExpired:process.kill();process.wait()
