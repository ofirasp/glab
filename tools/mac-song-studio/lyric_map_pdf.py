"""Map consensus word candidates to printed chord occurrences; not chord-change times."""
import json,re,statistics,sys
from pathlib import Path
from pypdf import PdfReader
from lyric_pdf_sequence import occurrence_indices,ordered_hints
from lyric_pdf_text import chord_row,printed_lyric_lines
from lyric_language import WORDPAT,norm,language
root=Path(sys.argv[1])
comparison=json.loads((root/'comparison.json').read_text());aligned=json.loads((root/'vocals/alignment.json').read_text())

wordpat=WORDPAT
supported=set(json.loads((root/'context.json').read_text())['sequence'])
rows=[];sequence=[];lineptr=0;locations={}
supplied=(root/'supplied-lines.json').exists()
printed=aligned['lines']
if supplied:printed=json.loads((root/'pdf-lines.json').read_text()) if (root/'pdf-lines.json').exists() else printed_lyric_lines('\n'.join(p.extract_text(extraction_mode='layout') for p in PdfReader(root/'source.pdf').pages))
if (root/'pdf-sequence.json').exists():
 sequence=json.loads((root/'pdf-sequence.json').read_text())
 locations={i:line['positions'] for i,line in enumerate(printed)}
else:
 for pageNo,page in enumerate(PdfReader(root/'source.pdf').pages,1):
  chunks=[]
  def visit(text,cm,tm,font,size):
   if not text.strip():return
   widths=font.get('/Widths',[]) if font else [];positive=[float(w) for w in widths if float(w)>0];width=statistics.median(positive)/1000 if positive else .6
   fixed=bool(positive and max(positive)-min(positive)<=1) or bool(font and any(n in str(font.get('/BaseFont','')) for n in ['Courier','Menlo','Mono']))
   chunks.append(dict(fixed=fixed,text=text,x=tm[4]*cm[0]+tm[5]*cm[2]+cm[4],y=tm[4]*cm[1]+tm[5]*cm[3]+cm[5],advance=abs(cm[0]*tm[0]+cm[2]*tm[1])*size*width))
  page.extract_text(visitor_text=visit)
  grouped=[]
  for c in sorted(chunks,key=lambda c:(-c['y'],c['x'])):
   if not grouped or abs(c['y']-grouped[-1][0]['y'])>.1:grouped.append([])
   grouped[-1].append(c)
  pending=[]
  for group in grouped:
   text=' '.join(c['text'].strip() for c in group)
   if text.startswith('['):pending=[];continue
   if chord_row(text):
    pending=[]
    for c in group:
     for match in re.finditer(r'\S+',c['text']):

      name=match.group();index=len(sequence) if name in supported else None
      # An unsupported symbol still occupies space on the row. Do not attach
      # words beneath it to the preceding supported chord.
      pending.append(dict(index=index,name=name,x=c['x']+match.start()*c['advance'],page=pageNo))
      if index is not None:sequence.append(name)
    continue
   candidates=[i for i in range(lineptr,len(printed)) if norm(printed[i]['text'])==norm(text)]
   if not candidates:continue
   li=candidates[0];lineptr=li+1;positions=[]
   for c in group:
    for match in wordpat.finditer(c['text'].upper().replace('’',"'")):
     if not c['fixed']:continue
     x=c['x']+match.start()*c['advance'];before=[h for h in pending if h['x']<=x+1]
     active=before[-1] if before else (pending[0] if pending else None)
     positions.append(dict(word=match.group(),x=x,chord=active))
   locations[li]=positions
expected=json.loads((root/'context.json').read_text())['sequence']
indices=occurrence_indices(sequence,expected)
mapping=dict(extracted=len(sequence),expected=len(expected),mapped=len(indices),skipped=len(sequence)-len(indices),exact=sequence==expected)
if not mapping['exact']:
 print(f"PDF text extractors found {len(sequence)} / {len(expected)} chord entries; using {len(indices)} unambiguous occurrences, skipping {mapping['skipped']} uncertain positions.",flush=True)
flat=[]
for li,line in enumerate(printed):
 count=len(line['words']) if supplied else sum(w['line']==li for w in aligned['words'])
 for local in range(count):flat.append((li,local))
if supplied:
 from supplied_lyrics import pdf_word_map
 word_mapping=pdf_word_map(aligned['words'],printed)
else:word_mapping={i:i for i in range(len(aligned['words']))}
anchors=[]
for row in comparison['lines']:
 li=row['line'];linewords=[i for i,w in enumerate(aligned['words']) if w['line']==li]
 for consensus in row['consensusWords']:
  if not linewords:continue
  mapped=word_mapping.get(consensus['pdfWord'])
  if mapped is None or not 0<=mapped<len(flat):continue
  printed_li,local=flat[mapped]
  if printed_li not in locations or not 0<=local<len(locations[printed_li]):continue
  pos=locations[printed_li][local];hit=pos['chord']
  if hit is not None and hit['index'] in indices:
   section_start=local==0 and (printed_li==0 or printed[printed_li-1]['section']!=printed[printed_li]['section'])
   anchors.append(dict(sectionStart=section_start,pdfWord=consensus['pdfWord'],word=consensus['word'],time=(consensus['ctcTime']+consensus['asrTime'])/2,ctcTime=consensus['ctcTime'],asrTime=consensus['asrTime'],pdfChordIndex=indices[hit['index']],chord=hit['name'],page=hit['page'],lyricLine=printed_li,reviewRequired=True,meaning='Expected chord occurrence near this sung word; not an exact change boundary'))
anchors,rejected=ordered_hints(anchors)
if rejected:
 mapping['orderRejectedLines']=rejected
 print(f'Skipped {len(rejected)} lyric lines with conflicting timing/PDF order; other matches are unchanged.',flush=True)
(root/'word-chord-hints.json').write_text(json.dumps(dict(status='experimental-unverified',mapping=mapping,hints=anchors),indent=2))
print(len(anchors),'candidate word/chord-position hints for',len(set(h['pdfChordIndex'] for h in anchors)),'printed chord occurrences')
for a in anchors[:8]:print(a['word'],round(a['time'],2),a['chord'],a['pdfChordIndex'])
