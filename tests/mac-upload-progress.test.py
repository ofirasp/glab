"""Stage estimates and measured tool output must never move backwards or finish early."""
import contextlib,io,json,os,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'tools/mac-song-studio'))
import worker
worker.UPLOAD=True;worker.UPLOAD_LAST=0;worker.UPLOAD_AUTO=True
with contextlib.redirect_stdout(io.StringIO()) as output:
 worker.stage('connect','Connecting');worker.stage('download','Downloading');worker.stage('separate','Separating')
 worker.run_upload_process([sys.executable,'-u','-c',"print('10%| processing\\r50%| processing\\r100%| done')"],env=os.environ.copy())
 worker.event('progress',stage='separate',percent=58,overall=True,message='Recognizing')
 worker.run_upload_process([sys.executable,'-u','-c',"print('[00:00.000 --> 00:05.000] words\\n[00:05.000 --> 00:10.000] words')"],env=os.environ.copy(),kind='recognize',duration=10,begin=58,end=64)
 worker.stage('send','Sending');worker.stage('import','Importing');worker.stage('lyrics','Aligning')
 for p in [18,50,98]:worker.event('progress',stage='lyrics',percent=p,message='Hints')
 worker.stage('analyze','Analysis');worker.stage('sync','Syncing')
 events=[json.loads(line[10:]) for line in output.getvalue().splitlines() if line.startswith('GPL_EVENT ')]
 values=[e['percent'] for e in events];assert values==sorted(values) and values[-1]<100 and len(set(values))>10
 assert all(e['estimated'] for e in events) and any(18<p<55 for p in values) and any(58<p<64 for p in values)
worker.UPLOAD=False
with contextlib.redirect_stdout(io.StringIO()) as output:
 worker.event('progress',stage='send',percent=23,message='Backup')
 assert json.loads(output.getvalue()[10:])['percent']==23
print('PASS monotonic overall estimates through download/backing/Auto PDF/send/import/lyrics/analysis/sync, measured subprogress, no early 100%, and unchanged backup percentage')
