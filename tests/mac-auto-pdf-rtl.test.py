"""Verify physical right alignment and paired chord/word positions in rendered PDFs."""
import sys,tempfile
from pathlib import Path
import pymupdf
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'tools/mac-song-studio'))
from auto_pdf import render
words=[];changes=[dict(time=0,name='D')]
for line in range(36):
 for offset,(word,chord) in enumerate([('ימין','C'),('מנגינה','G'),('שמאל','Am')]):
  time=4+line*6+offset;words.append(dict(start=time,end=time+.5,word=word,probability=.9));changes.append(dict(time=time,name=chord))
with tempfile.TemporaryDirectory() as temp:
 target=Path(temp)/'hebrew.pdf'
 render('RTL Preview',dict(language='he',segments=[dict(words=words)]),dict(changes=changes),230,target)
 with pymupdf.open(target) as doc:
  assert len(doc)>=2
  seen=0
  for page in doc:
   items=page.get_text('words')
   assert all(43<=w[0]<w[2]<=552 for w in items),'Text clipped horizontally'
   assert not [w for w in items if w[1]>=800],'No draft footer should remain'
   assert 'טיוטה' not in page.get_text() and 'draft' not in page.get_text().lower()
   assert not page.get_drawings(),'No uncertainty underlines should be drawn'
   for word in [w for w in items if w[4]=='ימין']:
    seen+=1;assert abs(word[2]-549)<3,'Hebrew line does not start at the right edge'
    left=next(w for w in items if w[4]=='שמאל' and abs(w[1]-word[1])<1)
    assert left[2]<word[0],'Hebrew words must read from right to left'
    chord=next(w for w in items if w[4]=='C' and 0<word[1]-w[1]<25)
    assert abs(chord[2]-word[2])<3,'Chord moved away from its word'
   if page.number==0:
    title=[w for w in items if w[4] in ['RTL','Preview']];assert abs(max(w[2] for w in title)-551)<1
  assert seen==36,'A lyric line was dropped during pagination'
  for previous,current in zip(list(doc),list(doc)[1:]):
   gap=previous.rect.height-max(w[3] for w in previous.get_text('words'))+min(w[1] for w in current.get_text('words'))
   assert 11.9<=gap<=12.1,'Continuous view must not include full-page top/bottom margins'
 english=Path(temp)/'english.pdf'
 render('English Preview',dict(language='en',segments=[dict(words=[dict(start=4,end=5,word='Hello',probability=.9),dict(start=5,end=6,word='world',probability=.9)])]),dict(changes=[dict(time=4,name='C'),dict(time=5,name='G')]),10,english)
 with pymupdf.open(english) as doc:
  hello=next(w for w in doc[0].get_text('words') if w[4]=='Hello');assert hello[0]<80,'English layout should stay left aligned'
print('PASS multi-page Hebrew right alignment, RTL reading order, chord/word pairing, compact page seams, title alignment and removed draft footer, no clipped text and unchanged English alignment')
