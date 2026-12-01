"""Generate an explicitly editable chord/lyric draft; no Pi writes or model claims."""
import argparse,bisect,html,itertools,json,math,re,os,tempfile
from pathlib import Path

def finite(value):return isinstance(value,(int,float)) and math.isfinite(value)

def build_html(title,transcript,analysis,duration):
 if not finite(duration) or not 0<duration<=900:raise ValueError('Auto PDF supports recordings up to 15 minutes.')
 words=[]
 for segment in transcript.get('segments',[]):
  if segment.get('no_speech_prob',0)>.8 or segment.get('avg_logprob',0)<-1.2:continue
  for w in segment.get('words',[]):
   if transcript.get('source')=='supplied-lyrics' and str(w.get('word','')).strip():
    if not all(finite(w.get(k)) for k in ('start','end')):raise ValueError('Supplied lyrics have invalid draft timings; the text was kept.')
    start=max(0,min(duration,w['start']));end=max(start,min(duration,w['end']))
    words.append(dict(w,word=str(w['word']).strip(),start=start,end=end,chords=[],probability=w.get('probability',0) if start==w['start'] and end==w['end'] else 0))
   elif all(finite(w.get(k)) for k in ('start','end')) and 0<=w['start']<=w['end']<=duration and str(w.get('word','')).strip():
    words.append(dict(w,word=str(w['word']).strip(),chords=[]))
 words.sort(key=lambda w:w['start']);starts=[w['start'] for w in words]
 changes=analysis.get('changes',[])
 if not changes or len(changes)>10000:raise ValueError('No usable chord draft was found for the Auto PDF.')
 if any(not finite(c.get('time')) or not 0<=c['time']<duration or not re.fullmatch(r'[A-G](?:#|b)?(?:m|maj|dim|aug|sus|add|M|[0-9#b()+-])*(?:/[A-G](?:#|b)?)?',str(c.get('name',''))) for c in changes):raise ValueError('Invalid Auto PDF chord draft.')
 if any(a['time']>=b['time'] for a,b in zip(changes,changes[1:])):raise ValueError('Auto PDF chord times must be ordered.')
 supplied=transcript.get('source')=='supplied-lyrics'
 groups=[list(items) for _,items in itertools.groupby(range(len(words)),key=lambda i:words[i].get('sourceLine'))] if supplied else []
 events=[]
 for index,c in enumerate(changes):
  j=bisect.bisect_left(starts,c['time']);near=[i for i in (j-1,j) if 0<=i<len(words)]
  chosen=min(near,key=lambda i:abs(words[i]['start']-c['time'])) if near else None
  supplied_group=next((group for group in groups if words[group[0]]['start']-1<=c['time']<=words[group[-1]]['end']+.35),None)
  if supplied_group is not None:chosen=min(supplied_group,key=lambda i:abs(words[i]['start']-c['time']))
  if chosen is not None and (supplied_group is not None or words[chosen]['start']-1<=c['time']<=words[chosen]['end']+.35):words[chosen]['chords'].append(dict(c,index=index))
  else:events.append(dict(time=c['time'],kind='chords',items=[dict(c,index=index)]))
 if supplied:
  for group in groups:
   line_words=[words[i] for i in group];events.append(dict(time=min([line_words[0]['start']]+[c['time'] for w in line_words for c in w['chords']]),kind='supplied-line',items=line_words))
 else:
  for w in words:events.append(dict(time=min([w['start']]+[c['time'] for c in w['chords']]),kind='word',word=w))
 events.sort(key=lambda e:e['time']);rows=[];line=[];width=0;last_end=None
 def flush():
  nonlocal line,width
  if line:rows.append(dict(kind='lyrics',items=line));line=[];width=0
 for event in events:
  if event['kind']=='chords':
   flush()
   if rows and rows[-1]['kind']=='chords' and len(rows[-1]['items'])<8:rows[-1]['items'].extend(event['items'])
   else:rows.append(dict(kind='chords',items=event['items']))
   continue
  if event['kind']=='supplied-line':
   flush()
   for w in event['items']:
    size=max(len(w['word']),sum(len(c['name'])+1 for c in w['chords']))+1
    if line and width+size>60:flush()
    line.append(w);width+=size
   flush();continue
  w=event['word'];size=max(len(w['word']),sum(len(c['name'])+1 for c in w['chords']))+1
  if line and (w.get('sourceLine')!=line[-1].get('sourceLine') or width+size>60 or transcript.get('source')!='supplied-lyrics' and last_end is not None and w['start']-last_end>1.5):flush()
  line.append(w);width+=size;last_end=w['end']
 flush()
 # Never silently reorder the audio progression while laying it above words.
 indices=[c['index'] for row in rows for c in (row['items'] if row['kind']=='chords' else [c for w in row['items'] for c in w['chords']])]
 if indices!=list(range(len(changes))):raise ValueError('Could not lay out the chord order reliably. Add a supplied PDF instead.')
 rtl=transcript.get('language')=='he';body=[]
 for row_number,row in enumerate(rows):
  if row['kind']=='chords':
   body.append('<p class="passage"'+(' style="direction:rtl;text-align:right"' if rtl else '')+'>'+('[קטע אקורדים]' if rtl else '[Chord passage]')+'</p><p class="chords" dir="ltr">'+' &nbsp; | &nbsp; '.join(html.escape(c['name']) for c in (row['items'][::-1] if rtl else row['items']))+'</p>')
  else:
   cells=row['items'][::-1] if rtl else row['items']
   widths=[max(len(w['word']),sum(len(c['name'])+1 for c in w['chords']))+1 for w in cells];total=sum(widths)
   # One table row keeps each word and the chord above it on the same page.
   content=[];has_chords=any(w['chords'] for w in cells)
   for w,size in zip(cells,widths):
    chord=html.escape('\u00a0'.join(c['name'] for c in (w['chords'][::-1] if rtl else w['chords'])))
    lyric='<span dir="'+('rtl' if rtl else 'ltr')+'">'+html.escape(w['word'])+'</span>'
    chord_line='<span class="chords">'+chord+'</span><br>' if has_chords else ''
    content.append('<td style="width:'+str(100*size/total)+'%;'+('text-align:right;' if rtl else '')+'">'+chord_line+lyric+'</td>')
   body.append('<table id="lyric-row-'+str(row_number)+'" width="100%"><tr>'+''.join(content)+'</tr></table>')
 css='''body{font-family:sans-serif;color:#18202b;font-size:10.5pt;line-height:1.3}h1{font-size:19pt;margin:0 0 6pt}table{width:100%;border-collapse:collapse;margin:0;page-break-inside:avoid}td{padding:1pt 3pt 1pt 0;vertical-align:bottom}.chords{font-family:monospace;color:#185675;font-weight:bold;direction:ltr}.chords td{white-space:nowrap}p.chords{margin:0 0 3pt}.passage{font-size:9pt;font-weight:bold;margin:6pt 0 2pt}'''
 if rtl:css+='h1,p.passage{direction:rtl;text-align:right}table{direction:ltr;margin-left:auto;margin-right:0}td{text-align:right;padding:1pt 0 1pt 3pt}.chords,.passage{text-align:right}'
 aligned=' style="direction:rtl;text-align:right"' if rtl else ''
 header='<h1'+aligned+'>'+html.escape(title)+'</h1>'
 return '<html lang="'+('he' if rtl else 'en')+'"><head><meta charset="utf-8"><style>'+css+'</style></head><body>'+header+''.join(body)+'</body></html>',dict(words=len(words),chords=len(changes),language=transcript.get('language','unknown'),draft=True)

def write_rtl_pdf(document,writer,box,area):
 # MuPDF ignores auto right margins on content-width tables. Place complete
 # word/chord blocks in explicit right-anchored rectangles instead of moving
 # their margins; that also keeps each line together when a new page starts.
 import pymupdf
 css=re.search(r'<style>(.*?)</style>',document,re.S).group(1)
 body=re.search(r'<body>(.*?)</body>',document,re.S).group(1)
 parts=re.findall(r'<h1\b.*?</h1>|<p\b.*?</p>|<table\b.*?</table>',body,re.S)
 blocks=[];i=0
 while i<len(parts):
  block=parts[i]
  if 'class="passage"' in block and i+1<len(parts):
   block+=parts[i+1];i+=1
  blocks.append(block);i+=1
 def make_story(block):
  return pymupdf.Story(html='<html><head><style>'+css+'</style></head><body style="margin:0"><div id="block-box">'+block+'</div></body></html>')
 device=None;cursor=area.y0;pages=0
 def close_page():
  if device is None:return
  writer.end_page()
 for block in blocks:
  story=make_story(block);positions={}
  more,filled=story.place(pymupdf.Rect(0,0,area.width,10000))
  if more:raise ValueError('An Auto PDF line is too large.')
  story.element_positions(lambda e:positions.__setitem__(e.id,pymupdf.Rect(e.rect)) if e.id else None)
  height=pymupdf.Rect(filled).height+1
  if height>area.height:raise ValueError('An Auto PDF line is too large.')
  width=area.width
  if block.startswith('<table'):
   table=next(rect for key,rect in positions.items() if key.startswith('lyric-row-'))
   width=min(area.width,table.width+1)
  if device is None or cursor+height>area.y1:
   close_page();pages+=1
   if pages>80:raise ValueError('Auto PDF layout exceeded its page limit.')
   device=writer.begin_page(box);cursor=area.y0
  story.reset()
  if story.place(pymupdf.Rect(area.x1-width,cursor,area.x1,cursor+height))[0]:raise ValueError('Could not place a complete Auto PDF line.')
  story.draw(device);cursor+=height
 close_page()

def compact_page_margins(output,padding=6):
 # Generated text sheets are read as one continuous page on the Pi. Remove
 # unused page margins here so concatenation cannot insert an A4-sized gap.
 # Flatten into pages with the compact dimensions, rather than setting only
 # CropBox, so PDF renderers and text extraction agree on the visible area.
 import pymupdf
 output=Path(output)
 with tempfile.TemporaryDirectory(prefix='auto-pdf-layout-',dir=output.parent) as temporary:
  target=Path(temporary)/'compact.pdf'
  with pymupdf.open(output) as original,pymupdf.open() as compact:
   for page in original:
    words=page.get_text('words')
    if not words:continue
    top=0 if len(compact)==0 else max(0,min(word[1] for word in words)-padding)
    bottom=min(page.rect.height,max(word[3] for word in words)+padding)
    clip=pymupdf.Rect(page.rect.x0,top,page.rect.x1,bottom)
    if clip.is_empty:continue
    result=compact.new_page(width=clip.width,height=clip.height)
    result.show_pdf_page(result.rect,original,page.number,clip=clip)
   if not len(compact):raise ValueError('The Auto PDF is empty.')
   compact.set_metadata(original.metadata)
   compact.save(target,garbage=3,deflate=True)
  os.replace(target,output)

def render(title,transcript,analysis,duration,output):
 import pymupdf
 document,report=build_html(title,transcript,analysis,duration)
 box=pymupdf.Rect(0,0,595,842);area=pymupdf.Rect(44,44,551,798)
 writer=pymupdf.DocumentWriter(str(output))
 try:
  if report['language']=='he':write_rtl_pdf(document,writer,box,area)
  else:
   story=pymupdf.Story(html=document)
   for _ in range(80):
    device=writer.begin_page(box);more,_=story.place(area);story.draw(device);writer.end_page()
    if not more:break
   else:raise ValueError('Auto PDF layout exceeded its page limit.')
 finally:writer.close()
 compact_page_margins(output)
 with pymupdf.open(output) as pdf:
  if not pdf.page_count or not any(p.get_text().strip() for p in pdf):raise ValueError('The Auto PDF is empty.')
 Path(output).with_suffix('.draft.json').write_text(json.dumps(report,ensure_ascii=False,indent=2))
 return report

if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('--job',type=Path,required=True);p.add_argument('--title',required=True);p.add_argument('--output',type=Path,required=True);a=p.parse_args()
 draft=json.loads((a.job/'audio-draft.json').read_text());transcript=json.loads((a.job/('supplied-transcript.json' if (a.job/'supplied-transcript.json').exists() else 'whisper.json')).read_text())
 print(json.dumps(render(a.title,transcript,draft['analysis'],draft['duration'],a.output)))
