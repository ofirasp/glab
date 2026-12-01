"""Exercise generated hints against their actual local recording, without touching Pi data."""
import hashlib,json,os,socket,subprocess,tempfile,time,urllib.request,urllib.error
from pathlib import Path
from xml.sax.saxutils import escape
repo=Path(__file__).resolve().parents[1]
source=Path(os.environ['GPL_TEST_ORIGINAL_MP3']);pdf=Path(os.environ['GPL_TEST_PDF']);hints=json.loads(Path(os.environ['GPL_TEST_LYRIC_HINTS']).read_text());pages=json.loads(Path(os.environ['GPL_TEST_CHORDS']).read_text())
duration=float(subprocess.check_output(['ffprobe','-v','error','-show_entries','format=duration','-of','default=noprint_wrappers=1:nokey=1',str(source)]))
before=json.loads(Path(os.environ['GPL_TEST_BASELINE']).read_text());before['corrected']=True
sid='11111111-1111-1111-1111-111111111111'
with tempfile.TemporaryDirectory(prefix='glab-recording-hints-') as temporary:
 root=Path(temporary);folder=root/'library'/sid.replace('-','');folder.mkdir(parents=True)
 (folder/'original.mp3').symlink_to(source.resolve());(folder/'original.pdf').symlink_to(pdf.resolve())
 data=dict(id=sid,title='Recording test',pages=len(pages),pdfFile='original.pdf',audioFile='original.mp3',audioHash=hashlib.sha256(source.read_bytes()).hexdigest(),duration=duration,notes='Keep my notes',cues=[dict(time=1,page=1,position=.3,zoom=1,label='Keep Follow')],chordAnalysis=before,sourceChordAnalysis=before)
 (folder/'song.json').write_text(json.dumps(data));(folder/'sync-sentinel.json').write_text('keep PDF sync')
 tools=root/'tools';tools.mkdir();xml='<doc>'
 for page in pages:
  xml+='<page width="1000" height="1000">'
  for c in page['chords']:xml+=f'<word xMin="{c["x"]*1000}" yMin="{c["y"]*1000}" xMax="{(c["x"]+c["width"])*1000}" yMax="{(c["y"]+c["height"])*1000}">{escape(c["name"])}</word>'
  xml+='</page>'
 xml+='</doc>';extract=tools/'pdftotext';extract.write_text('#!/usr/bin/env python3\nprint('+repr(xml)+')\n');extract.chmod(0o755)
 with socket.socket() as sock:sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
 env=dict(os.environ,GUITAR_SONG_LIBRARY=str(root/'library'),PATH=str(tools)+os.pathsep+os.environ['PATH'])
 with (root/'server.log').open('w') as log:
  process=subprocess.Popen([os.environ['GPL_TEST_DOTNET'],str(repo/'src/GuitarPracticeLab.Web/bin/Debug/net10.0/GuitarPracticeLab.Web.dll'),'--urls',f'http://127.0.0.1:{port}'],cwd=repo/'src/GuitarPracticeLab.Web',env=env,stdout=log,stderr=log)
  try:
   def call(path='',body=None,method='GET'):
    req=urllib.request.Request(f'http://127.0.0.1:{port}/api/song-library'+path,data=json.dumps(body).encode() if body is not None else None,method=method,headers={'Content-Type':'application/json'})
    with urllib.request.urlopen(req,timeout=180) as response:return json.load(response)
   for _ in range(100):
    try:call();break
    except urllib.error.URLError:time.sleep(.1)
   context=call('/'+sid+'/analysis-context');assert context['audioSha256']==hints['audioSha256'] and context['sequenceSha256']==hints['sequenceSha256']
   result=call('/'+sid+'/lyric-hints',hints,'PUT');assert result['count']==len(hints['hints'])
   assert call()[0]['chordAnalysis']==before
   draft=call('/'+sid+'/analyze-chords',dict(shift=0,pdfGuided=True,useLyrics=True),'POST')
   assert [c['name'] for c in draft['changes'][:4]]==['G','C','G','D']
   another=call('/'+sid+'/analyze-chords',dict(shift=0,pdfGuided=True,useLyrics=False),'POST')
   recovered=call('/'+sid+'/restore-chord-analysis',dict(variant='',previous=another),'POST')
   assert recovered==before,'Repeated automatic drafts must not erase the earlier manual version'
   saved=call()[0];assert saved['notes']=='Keep my notes' and saved['cues'][0]['label']=='Keep Follow'
   assert (folder/'sync-sentinel.json').read_text()=='keep PDF sync'
   output=os.environ.get('GPL_TEST_DRAFT_OUTPUT')
   if output:Path(output).write_text(json.dumps(draft,indent=2))
   print(f'PASS {len(hints["hints"])} generated word hints with the actual recording, G-C-G-D opening, repeated-analysis/manual-version recovery, and preserved notes/Follow/sync.')
  finally:
   process.terminate()
   try:process.wait(timeout=5)
   except subprocess.TimeoutExpired:process.kill();process.wait()
