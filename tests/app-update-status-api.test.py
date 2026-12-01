"""The running build reports only its published release record; no Pi access."""
import json,os,socket,subprocess,tempfile,time,urllib.request,urllib.error
from pathlib import Path
repo=Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory(prefix='app-release-api-') as temporary:
 root=Path(temporary);record=root/'release.json'
 with socket.socket() as sock:sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
 env=dict(os.environ,GUITAR_SONG_LIBRARY=str(root/'songs'),GUITAR_RECORDINGS_ROOT=str(root/'recordings'),GUITAR_RELEASE_RECORD=str(record))
 with (root/'server.log').open('w') as log:
  process=subprocess.Popen([os.environ['GPL_TEST_DOTNET'],str(repo/'src/GuitarPracticeLab.Web/bin/Debug/net10.0/GuitarPracticeLab.Web.dll'),'--urls',f'http://127.0.0.1:{port}'],cwd=repo/'src/GuitarPracticeLab.Web',env=env,stdout=log,stderr=log)
  try:
   url=f'http://127.0.0.1:{port}/api/app-update'
   def get():
    try:
     with urllib.request.urlopen(url,timeout=3) as response:return response.status,json.load(response)
    except urllib.error.HTTPError as error:return error.code,error.read()
   for _ in range(100):
    try:code,_=get();break
    except urllib.error.URLError:time.sleep(.1)
   assert code==404
   expected=dict(releaseId='a'*64,builtAt='2026-12-01T10:00:00+00:00');record.write_text(json.dumps(expected))
   assert get()==(200,expected)
   record.write_text('incomplete');assert get()[0]==503
   record.write_text(json.dumps(expected));assert get()==(200,expected)
   print('PASS missing, valid, malformed and restored published-build records')
  finally:process.terminate();process.wait(timeout=10)
