"""Exact user wording with separate, explicitly draft, audio timings."""
import difflib,json,math,re,unicodedata
from pathlib import Path
from lyric_language import tokens,language,norm

def clean(text):
 if not isinstance(text,str) or len(text)>50000:raise ValueError('Supplied lyrics are limited to 50,000 characters.')
 text=unicodedata.normalize('NFC',text).replace('\r\n','\n').replace('\r','\n').lstrip('\ufeff')
 text=''.join(c for c in text if c in '\n\t' or not unicodedata.category(c).startswith('C')).strip()
 if text and (len(tokens(text))<3 or len(tokens(text))>3000):raise ValueError('Supply between 3 and 3,000 lyric words.')
 return text

def lines(text):
 result=[];stanza=0
 for n,line in enumerate(clean(text).splitlines()):
  line=line.strip()
  if not line:stanza+=1;continue
  if line.startswith('[') and line.endswith(']'):stanza+=1;continue
  display=line.split();words=[];spans=[]
  for word in display:
   start=len(words);words.extend(tokens(word));spans.append([start,len(words)])
  if words:result.append(dict(pdfLine=n,section=str(stanza),stanza=stanza,text=line,words=words,displayWords=display,displaySpans=spans))
 return result

def stage(job,text):
 text=clean(text)
 if not text:return False
 job=Path(job);job.mkdir(parents=True,exist_ok=True)
 (job/'supplied-lyrics.txt').write_text(text,encoding='utf-8')
 (job/'lyrics.txt').write_text(text,encoding='utf-8')
 (job/'supplied-lines.json').write_text(json.dumps(lines(text),ensure_ascii=False),encoding='utf-8')
 return True

def recognized_text(job):
 """Keep ASR segment lines editable, without treating them as verified timings."""
 job=Path(job)
 if (job/'supplied-lines.json').exists() or not (job/'whisper.json').exists():return ''
 value=json.loads((job/'whisper.json').read_text())
 rows=[]
 for segment in value.get('segments',[]):
  text=segment.get('text')
  if not isinstance(text,str) or not text.strip():text=' '.join(str(w.get('word','')).strip() for w in segment.get('words',[]))
  if text.strip():rows.append(text.strip())
 if not rows and isinstance(value.get('text'),str):rows=[value['text']]
 try:return clean('\n'.join(rows))
 except ValueError:return ''

def transcript(alignment,source_lines):
 segments=[]
 for i,line in enumerate(source_lines):
  aligned=[w for w in alignment['words'] if w['line']==i]
  if len(aligned)!=len(line['words']):raise ValueError('Supplied lyric alignment is incomplete; your text has been kept.')
  output=[]
  for display,(a,b) in zip(line['displayWords'],line['displaySpans']):
   matched=aligned[a:b]
   if not matched:
    # Retain punctuation-only words in the display; they have no acoustic target.
    t=aligned[min(a,len(aligned)-1)]['start'];matched=[dict(start=t,end=t,score=0)]
   start=matched[0]['start'];end=matched[-1]['end']
   if not all(isinstance(t,(float,int)) and math.isfinite(t) for t in (start,end)):raise ValueError('Invalid supplied lyric timing.')
   score=min(w.get('score',0) for w in matched)
   if end-start>3:score=0
   output.append(dict(word=display,start=start,end=end,probability=score,sourceLine=i,stanza=line['stanza']))
  segments.append(dict(words=output))
 return dict(language=alignment.get('language',language(' '.join(l['text'] for l in source_lines))),source='supplied-lyrics',segments=segments)

def pdf_word_map(supplied,printed):
 """Only whole exact blocks with unique context may map to printed occurrences."""
 a=[norm(w['word']) for w in supplied];b=[norm(w) for line in printed for w in line['words']]
 result={}
 for block in difflib.SequenceMatcher(None,a,b,autojunk=False).get_matching_blocks():
  if block.size<3:continue
  phrase=a[block.a:block.a+block.size]
  if any(a[i:i+block.size]==phrase for i in range(len(a)-block.size+1) if i!=block.a):continue
  if any(b[i:i+block.size]==phrase for i in range(len(b)-block.size+1) if i!=block.b):continue
  result.update((block.a+k,block.b+k) for k in range(block.size))
 return result
