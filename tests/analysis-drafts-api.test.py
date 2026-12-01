"""Test manual slash-chord corrections independently of PDF extraction/audio analysis."""
import json,os,socket,subprocess,tempfile,time,urllib.request,urllib.error
from pathlib import Path
repo=Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory(prefix='glab-slash-timeline-') as temporary:
 root=Path(temporary);sid='11111111-1111-1111-1111-111111111111';folder=root/'library'/sid.replace('-','');folder.mkdir(parents=True)
 previous={'shift':0,'changes':[{'time':0,'name':'Dadd11'},{'time':4,'name':'A6'},{'time':8,'name':'G'}],'corrected':False}
 cue={'time':1,'page':1,'position':.4,'zoom':1,'label':'Keep Follow'}
 saved={'id':sid,'title':'Song','pages':1,'pdfFile':'original.pdf','audioFile':'original.mp3','duration':12,'notes':'Keep notes','cues':[cue],'chordAnalysis':previous}
 recordings=root/'recordings';recordings.mkdir();simple=recordings/'Song-simple.pdf';simple.write_bytes(b'%PDF-fixture');ticks=621355968000000000+simple.stat().st_mtime_ns//100
 saved.update({'simpleAnalysisRevision':f'simple-{ticks}-{simple.stat().st_size}','simpleChordAnalysis':{'shift':0,'changes':[{'time':0,'name':'D'},{'time':4,'name':'A6'},{'time':8,'name':'G'}]},'sourceSimpleChordAnalysis':previous,'simpleExtractionRules':{'Dadd11':'D'}})
 (folder/'song.json').write_text(json.dumps(saved));(folder/'original.pdf').write_bytes(b'%PDF-fixture')
 import wave,math,struct
 with wave.open(str(folder/'original.mp3'),'wb') as audio:
  audio.setnchannels(1);audio.setsampwidth(2);audio.setframerate(16000)
  audio.writeframes(b''.join(struct.pack('<h',int(sum(math.sin(2*math.pi*(440*2**((note-69)/12))*i/16000) for note in ([50,54,55] if i<6*16000 else [50,54,57]))*3500)) for i in range(12*16000)))
 tools=root/'tools';tools.mkdir();extract=tools/'pdftotext'
 extract.write_text('#!/usr/bin/env python3\nimport sys\nname=\'D\' if \'simple\' in sys.argv[-2] else \'Dadd11\'\nprint(\'<doc><page width="100" height="100"><word xMin="10" yMin="10" xMax="20" yMax="15">\'+name+\'</word><word xMin="30" yMin="10" xMax="40" yMax="15">D</word></page></doc>\')\n');extract.chmod(0o755)
 with socket.socket() as s:s.bind(('127.0.0.1',0));port=s.getsockname()[1]
 base=f'http://127.0.0.1:{port}/api/song-library'
 env=dict(os.environ,GUITAR_SONG_LIBRARY=str(root/'library'),GUITAR_RECORDINGS_ROOT=str(root/'recordings'),ASPNETCORE_ENVIRONMENT='Development',PATH=str(tools)+os.pathsep+os.environ['PATH'])
 with (root/'server.log').open('w') as log:
  process=subprocess.Popen([os.environ['GPL_TEST_DOTNET'],str(repo/'src/GuitarPracticeLab.Web/bin/Debug/net10.0/GuitarPracticeLab.Web.dll'),'--urls',f'http://127.0.0.1:{port}'],cwd=repo/'src/GuitarPracticeLab.Web',env=env,stdout=log,stderr=log)
  try:
   def call(path='',body=None,expected=200,method=None):
    request=urllib.request.Request(base+path,data=json.dumps(body).encode() if body is not None else None,method=method or ('PUT' if body is not None else 'GET'),headers={'Content-Type':'application/json'})
    try:response=urllib.request.urlopen(request,timeout=15)
    except urllib.error.HTTPError as error:response=error
    with response:result=json.load(response);assert response.status==expected,(response.status,result);return result
   for i in range(100):
    try:call();break
    except urllib.error.URLError:time.sleep(.1)
   regular_before=call()[0]['chordAnalysis']
   for pdf_start in [-1,12,13]:
    call('/'+sid+'/analyze-chords',{'shift':0,'pdfStart':pdf_start},method='POST',expected=400)
    assert call()[0]['chordAnalysis']==regular_before,'Invalid PDF start must preserve the saved draft'
   generated=call('/'+sid+'/analyze-chords',{'shift':0,'variant':'simple'},method='POST')
   assert generated['changes'] and all(c['name']=='D' for c in generated['changes'])
   assert call()[0]['simpleExtractionRules']=={'Dadd11':'D'}
   assert call()[0]['chordAnalysis']==regular_before,'Simple analysis must not simplify the regular version'
   current=call()[0];path='/'+sid+'/extraction-rules'
   assert current['simpleChordAnalysis']['changes'][0]['name']=='D'
   original_time=current['updated'];rules={'Dadd11':'D','A6':'A'}
   changed=call(path,{'expectedUpdated':original_time,'rules':rules})
   assert [c['name'] for c in changed['chordAnalysis']['changes']]==['D','A','G']
   assert [c['time'] for c in changed['chordAnalysis']['changes']]==[0,4,8]
   assert changed['extractionRules']==rules and changed['simpleChordAnalysis']['changes'][0]['name']=='D'
   call(path,{'expectedUpdated':original_time,'rules':{}},expected=409)
   draft={**changed['chordAnalysis'],'changes':[{'time':0,'name':'D'},{'time':4,'name':'A'},{'time':8,'name':'Em'}]}
   call('/'+sid+'/chord-timeline',{'audioVersion':'original.mp3','previous':changed['chordAnalysis'],'analysis':draft})
   latest=call()[0];restored=call(path,{'expectedUpdated':latest['updated'],'rules':{}})
   assert [c['name'] for c in restored['chordAnalysis']['changes']]==['Dadd11','A6','Em']
   assert restored['simpleChordAnalysis']['changes'][0]['name']=='D','automatic simple rule must stay simple-only'
   assert restored['notes']=='Keep notes' and restored['cues'][0]['label']=='Keep Follow'
   assert (folder/'original.pdf').read_bytes()==b'%PDF-fixture'
   call(path,{'expectedUpdated':restored['updated'],'rules':{'A':'D','D':'A'}},expected=400)
   call(path,{'expectedUpdated':restored['updated'],'rules':{'Cunknown':'D'}},expected=400)
   assert call()[0]['extractionRules']=={}
   context=call('/'+sid+'/analysis-context')
   assert context['sequence']==['Dadd11','D'] and len(context['audioSha256'])==64
   hints=[{'time':t,'pdfChordIndex':0,'ctcTime':t,'asrTime':t,'chord':'Dadd11'} for t in (1,2,3)]
   hints[0]['sectionStart']=True
   document={'audioSha256':context['audioSha256'],'sequenceSha256':context['sequenceSha256'],'hints':hints}
   call('/'+sid+'/lyric-hints',dict(document,audioSha256='0'*64),expected=409)
   invalid=json.loads(json.dumps(document));invalid['hints'][0]['asrTime']=8
   call('/'+sid+'/lyric-hints',invalid,expected=400)
   before=call()[0]['chordAnalysis']
   call('/'+sid+'/lyric-hints',document)
   assert call()[0]['chordAnalysis']==before,'Loading words must not overwrite existing edits'
   assert call('/'+sid+'/analysis-context')['lyricHintCount']==3
   assert call('/'+sid+'/analysis-context')['lyricSectionStarts']==1
   sync=folder/'pdf-sync-sentinel.json';sync.write_text('keep sync corrections')
   generated=call('/'+sid+'/analyze-chords',{'shift':0,'pdfGuided':True,'useLyrics':True},method='POST')
   assert generated['changes'][0]['name']=='Dadd11'
   assert call('/'+sid+'/analysis-context')['canRestore']
   restored=call('/'+sid+'/restore-chord-analysis',{'variant':'','previous':generated},method='POST')
   assert restored==before,'Restore must recover manual names, times and corrected flag'
   assert sync.read_text()=='keep sync corrections' and call()[0]['cues'][0]['label']=='Keep Follow'
   call('/'+sid+'/restore-chord-analysis',{'variant':'','previous':generated},method='POST',expected=409)
   assert call()[0]['notes']=='Keep notes'
   print('PASS guided analysis, recording-bound lyric hints, rejected invalid hints, no timeline overwrite on import, previous-draft restore, stale-edit protection, and preserved Follow/sync/notes.')
  finally:
   process.terminate()
   try:process.wait(timeout=5)
   except subprocess.TimeoutExpired:process.kill();process.wait()
