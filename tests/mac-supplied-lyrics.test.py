"""Supplied words remain separate from speech recognition and PDF occurrence timing."""
import contextlib,hashlib,io,json,os,subprocess,sys,tempfile
from pathlib import Path
from unittest.mock import patch
root=Path(__file__).resolve().parents[1]/'tools/mac-song-studio';sys.path.insert(0,str(root))
import supplied_lyrics as supplied,worker,auto_pdf

for text in ['Hello—world, again!\nAnother lyric line\n\nA final line.', 'השביל הזה מתחיל כאן\nבין סניף בנק למעין\n\nלך עליו...']:
 with tempfile.TemporaryDirectory() as temp:
  job=Path(temp);assert supplied.stage(job,text);source=json.loads((job/'supplied-lines.json').read_text());words=[];t=2
  for i,line in enumerate(source):
   for word in line['words']:words.append(dict(word=word,line=i,start=t,end=t+.3,score=.9));t+=.5
  aligned=dict(language='he' if 'השביל' in text else 'en',words=words)
  transcript=supplied.transcript(aligned,source)
  display=[w['word'] for s in transcript['segments'] for w in s['words']]
  assert display==text.split(),(display,text.split())
  assert [s['words'][0]['sourceLine'] for s in transcript['segments']]==list(range(len(source)))
  assert source[-1]['stanza']>source[0]['stanza']
  html,report=auto_pdf.build_html('Supplied',transcript,dict(changes=[dict(time=0,name='C'),dict(time=3,name='G')]),30)
  assert report['words']==len(text.split()) and 'TIMING DRAFT' not in html
  assert html.count('<table ' )>=len(source)
assert supplied.clean('\ufeffשלום\r\nעולם שוב')=='שלום\nעולם שוב'
for bad in ['only', 'x'*50001]:
 try:supplied.clean(bad);raise AssertionError('Invalid source accepted')
 except ValueError:pass
# Ambiguous repeated phrases without identifying context are never forced onto a PDF occurrence.
a=[dict(word=w) for w in 'ONE TWO THREE'.split()]
assert supplied.pdf_word_map(a,[dict(words='ONE TWO THREE ONE TWO THREE'.split())])=={}
a=[dict(word=w) for w in 'UNIQUE FIRST LINE SECOND LINE HERE'.split()]
assert supplied.pdf_word_map(a,[dict(words='UNIQUE FIRST LINE SECOND LINE HERE'.split())])==dict(enumerate(range(6)))

with tempfile.TemporaryDirectory() as temp:
 home=Path(temp);tools=home/'tools';job=home/'job';original=home/'original.mp3';original.write_bytes(b'exact audio');vocals=home/'vocals.wav';vocals.write_bytes(b'vocals')
 for name in ['lyric-libraries','auto-pdf-libraries']:
  folder=tools/name;folder.mkdir(parents=True);(folder/'.ready-v1').write_text('ready')
 class Connection:
  def send_audio_draft(self,*args):pass
  def remote(self,*args):return dict(audioSha256=hashlib.sha256(original.read_bytes()).hexdigest(),duration=20,analysis=dict(changes=[dict(time=0,name='C')]))
 calls=[]
 def run(command,**kwargs):
  calls.append(command)
  if str(root/'lyric_ctc.py') in command:
   source=json.loads((job/'supplied-lines.json').read_text());w=[];t=1
   for i,line in enumerate(source):
    for word in line['words']:w.append(dict(word=word,line=i,start=t,end=t+.4,score=.9));t+=.5
   (job/'vocals').mkdir();(job/'vocals/alignment.json').write_text(json.dumps(dict(language='en',words=w)))
  elif str(root/'auto_pdf.py') in command:
   output=Path(command[-1]);output.write_bytes(b'%PDF-draft')
  else:raise AssertionError(command)
  return subprocess.CompletedProcess(command,0)
 with patch.object(worker.subprocess,'run',side_effect=run),patch.object(worker,'recognize_auto_pdf',side_effect=AssertionError('Supplied lyrics were replaced with ASR')),contextlib.redirect_stdout(io.StringIO()):
  result=worker.create_auto_pdf(Connection(),'Test',original,vocals,job,tools,Path(sys.executable),os.environ,0,'My exact supplied line\n\nAnd another line')
 assert result.exists() and len(calls)==2
 assert json.loads((job/'supplied-transcript.json').read_text())['source']=='supplied-lyrics'
print('PASS exact English/Hebrew wording, punctuation and stanza/line retention, input limits, conservative PDF matching, supplied alignment before Auto PDF, and no ASR word replacement')
# Supplied line wrapping must not change which printed occurrence receives a hint.
import runpy,types
for lang in ['en','he']:
 with tempfile.TemporaryDirectory() as temp:
  job=Path(temp);(job/'vocals').mkdir();(job/'supplied-lines.json').write_text('[]')
  printed=[dict(words=values,text=' '.join(values),section='Verse') for values in (['ALPHA','BETA','GAMMA'],['DELTA','EPSILON','ZETA'])]
  if lang=='he':
   for line,values in zip(printed,[['השביל','הזה','מתחיל'],['כאן','עולה','ההר']]):line.update(words=values,text=' '.join(values))
   for i,line in enumerate(printed):line['positions']=[dict(word=w,chord=dict(index=i,name=['C','G'][i],page=1)) for w in line['words']]
   (job/'pdf-lines.json').write_text(json.dumps(printed));(job/'pdf-sequence.json').write_text('["C","G"]')
  class Page:
   def extract_text(self,visitor_text=None,**kwargs):
    if visitor_text is None:return 'C\nALPHA BETA GAMMA\nG\nDELTA EPSILON ZETA'
    for i,line in enumerate(printed):
     for text,y in [(['C','G'][i],100-i*40),(line['text'],85-i*40)]:visitor_text(text,[1,0,0,1,0,0],[1,0,0,1,10,y],{'/BaseFont':'Courier','/Widths':[600]*95},12)
  class Reader:
   def __init__(self,*args):self.pages=[Page()]
  fake=types.ModuleType('pypdf');fake.PdfReader=Reader
  words=[dict(word=w,line=0) for line in printed for w in line['words']]
  (job/'vocals/alignment.json').write_text(json.dumps(dict(language=lang,lines=[dict(section='Verse',text=' '.join(w['word'] for w in words))],words=words)))
  (job/'context.json').write_text('{"sequence":["C","G"]}')
  (job/'comparison.json').write_text(json.dumps(dict(lines=[dict(line=0,consensusWords=[dict(pdfWord=i,word=w['word'],ctcTime=i+.1,asrTime=i+.2) for i,w in enumerate(words)])])))
  with patch.dict(sys.modules,{'pypdf':fake}),patch.object(sys,'argv',['lyric_map_pdf.py',str(job)]),contextlib.redirect_stdout(io.StringIO()):runpy.run_path(str(root/'lyric_map_pdf.py'),run_name='__main__')
  hints=json.loads((job/'word-chord-hints.json').read_text())['hints'];assert [h['pdfChordIndex'] for h in hints]==[0,0,0,1,1,1]
  assert [h['lyricLine'] for h in hints]==[0,0,0,1,1,1]
from lyric_result import write_result,read_result
with tempfile.TemporaryDirectory() as temp:
 job=Path(temp);(job/'supplied-lines.json').write_text('[]')
 result=write_result(job,dict(lyricHintStatus='ready',lyricHintCount=9),[{}]*4)
 assert result['status']=='insufficient-evidence' and read_result(job)[0] is None and 'kept' in result['message']
print('PASS supplied line breaks map to the same English/Hebrew PDF occurrences, and weaker supplied results keep existing hints')
import remote_import
sid='11111111-1111-1111-1111-111111111111';calls=[]
def api(path,method,body,data):
 calls.append((path,method,body))
 if path.endswith('/supplied-lyrics'):return dict(song=dict(id=sid,updated='new'),message='Saved')
 return dict(id=sid,updated='settings-saved')
remote_import.execute(dict(action='supplied-lyrics-save',songId=sid,text='Exact supplied text'),api=api)
assert calls==[('/'+sid+'/supplied-lyrics','PUT',{'text':'Exact supplied text'})]
calls.clear();remote_import.execute(dict(action='edit',songId=sid,notes='Keep',suppliedLyrics='Exact supplied text',suppliedLyricsProvided=True),api=api)
assert calls[-1][0].endswith('/supplied-lyrics') and calls[-1][2]['expectedUpdated']=='settings-saved'
calls.clear();remote_import.execute(dict(action='edit',songId=sid,notes='Keep',suppliedLyricsProvided=False),api=api)
assert not any(c[0].endswith('/supplied-lyrics') for c in calls)
print('PASS supplied text save path, save-after-settings revision, and untouched source when no lyrics were chosen')
with tempfile.TemporaryDirectory() as temp:
 home=Path(temp);job_id='a'*32;incoming=home/'GuitarPracticeLab/incoming'/job_id;incoming.mkdir(parents=True);files=[]
 for name,data in [('source.pdf',b'%PDF-test'),('source-original.mp3',b'audio'),('source-backing.mp3',b'backing')]:p=incoming/name;p.write_bytes(data);files.append(p)
 calls=[]
 def upload_api(path,method,body,data):
  calls.append((path,method,body))
  if path.endswith('/supplied-lyrics'):
   assert body['text']=='מי הולך היום בשוק' and body['expectedUpdated']=='after-audio';return dict(song=dict(id=sid,updated='after-text'))
  return dict(id=sid,hasAudio=path.endswith('/audio?name=Song-original.mp3'),hasBacking=True,audioVersion='new',updated='after-audio')
 result=remote_import.execute(dict(action='publish',job=job_id,name='Song',hashes=[hashlib.sha256(f.read_bytes()).hexdigest() for f in files],analyze=False,suppliedLyrics='מי הולך היום בשוק',suppliedLyricsProvided=True),home=home,api=upload_api)
 assert result['imported'] and not result['warnings'] and any(p.endswith('/supplied-lyrics') for p,_,_ in calls)
print('PASS verified upload persists supplied text on the Pi independently of optional lyric-hint preparation')
