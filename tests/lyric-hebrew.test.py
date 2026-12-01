"""Hebrew uses logical RTL words and real bounds without shifting occurrences."""
import sys,json,tempfile,types,runpy,contextlib,io
from pathlib import Path
from unittest.mock import patch
root=Path(__file__).resolve().parents[1]/'tools/mac-song-studio';sys.path.insert(0,str(root))
from lyric_language import tokens,norm,language
from lyric_hebrew_pdf import extract
assert tokens('שָׁלוֹם עוֹלָם')==['שלום','עולם']
assert tokens('צ׳יפס צ’יפס')==['ציפס','ציפס']
assert tokens("Don't let it fade")==["DON'T",'LET','IT','FADE']
assert norm("don’t")==norm("DON'T")=="DONT"
assert language('C Am\nשלום')=='he' and language('C Am\nWORDS')=='en'
assert language('These are English lyrics with one Hebrew annotation הערה')=='en'
def w(text,x,y,width=25):return (x,y,x+width,y+12,text,0,0,0)
class Page:
 def get_text(self,kind):return [w('HEADER',50,5),w('כותרת',350,5),w('C',410,35),w('G',310,35),w('שלום',390,50,45),w('עולם',310,50,25),w('לכם',260,50,30),w('C',410,80),w('F',310,80),w('עוד',410,95),w('מילים',310,95),w('לשיר',260,95),w('G',410,125),w('Emadd11/A',310,125),w('עוד',410,140),w('מילים',310,140),w('לשיר',260,140),w('כותרת',410,230)]
class Document:
 def __enter__(self):return [Page()]
 def __exit__(self,*args):pass
fake=types.ModuleType('pymupdf');fake.open=lambda _:Document()
with patch.dict(sys.modules,{'pymupdf':fake}):lines,seq=extract('test.pdf',{'C','G','F'})
assert seq==['C','G','C','F','G']
assert len(lines)==3 and lines[0]['words']==['שלום','עולם','לכם']
assert [p['chord']['index'] for p in lines[0]['positions']]==[0,1,1]
assert [p['chord']['index'] for p in lines[2]['positions']]==[4,None,None]
with tempfile.TemporaryDirectory() as folder:
 job=Path(folder);(job/'vocals').mkdir();(job/'context.json').write_text(json.dumps({'sequence':seq}));(job/'pdf-sequence.json').write_text(json.dumps(seq));
 words=[{'word':word,'line':i} for i,line in enumerate(lines) for word in line['words']]
 (job/'vocals/alignment.json').write_text(json.dumps({'language':'he','lines':lines,'words':words}));
 comparison={'lines':[{'line':i,'consensusWords':[{'pdfWord':i*3+j,'word':word,'ctcTime':i+j*.1,'asrTime':i+j*.1+.1} for j,word in enumerate(line['words'])]} for i,line in enumerate(lines)]}
 (job/'comparison.json').write_text(json.dumps(comparison));pypdf=types.ModuleType('pypdf');pypdf.PdfReader=lambda _:None
 with patch.dict(sys.modules,{'pypdf':pypdf}),patch.object(sys,'argv',['lyric_map_pdf.py',folder]),contextlib.redirect_stdout(io.StringIO()):runpy.run_path(str(root/'lyric_map_pdf.py'),run_name='__main__')
 result=json.loads((job/'word-chord-hints.json').read_text());assert result['mapping']['exact'];assert [h['pdfChordIndex'] for h in result['hints']]==[0,1,1,2,3,3,4]
 assert result['hints'][0]['sectionStart'] and all(h['chord']==seq[h['pdfChordIndex']] for h in result['hints'])
print('PASS Hebrew letters/niqqud/apostrophes, unchanged English normalization, RTL word bounds, metadata exclusion, unsupported chord sentinel and exact hint occurrence mapping')

from lyric_pdf_sequence import ordered_hints
hints=[dict(pdfChordIndex=index,time=i,lyricLine=line) for i,(index,line) in enumerate([(0,0),(1,0),(4,1),(2,2),(3,2),(5,3)])]
kept,rejected=ordered_hints(hints)
assert rejected==[1,2] and [h['pdfChordIndex'] for h in kept]==[0,1,5]
assert ordered_hints(kept)==(kept,[])
print('PASS backwards PDF order discards both conflicting lines without reordering or changing unrelated matches')
