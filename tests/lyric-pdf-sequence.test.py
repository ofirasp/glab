"""PDF parser gaps must not crash lyric hints or shift occurrence indexes."""
import contextlib, importlib.util, io, json, runpy, sys, tempfile, types, unittest.mock as mock
from pathlib import Path
root=Path(__file__).resolve().parents[1]/'tools/mac-song-studio'
sys.path.insert(0,str(root))
spec=importlib.util.spec_from_file_location('lyric_pdf_sequence',root/'lyric_pdf_sequence.py');module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
match=module.occurrence_indices
assert match(['C','C','D'],['C','C','D'])=={0:0,1:1,2:2}
expected=['C','G','D','Am','Em','F']*19+['C','G','D','Am'];extracted=expected[:45]+expected[46:]
assert len(extracted)==117 and len(expected)==118
assert match(extracted,expected)=={i:i if i<45 else i+1 for i in range(117)}
prefix=['P'+str(i) for i in range(15)];suffix=['S'+str(i) for i in range(15)]
found=match(prefix+['D','D']+suffix,prefix+['D','D','D']+suffix)
assert 15 not in found and 16 not in found,'Repeated ambiguous chords must remain unmatched'
assert found[17]==18,'Known positions after the gap must use the expected PDF index'
assert match(['C','G']*15,['Am','Em']*15)=={}
assert match([],['C'])=={}
# End-to-end mapper fixture supplies the text events from a second PDF extractor.
class Page:
 def extract_text(self,visitor_text):
  font={'/BaseFont':'Courier','/Widths':[600]*95}
  for i,name in enumerate(extracted):
   visitor_text(name,[1,0,0,1,0,0],[1,0,0,1,10,10000-i*40],font,12)
   visitor_text('WORD',[1,0,0,1,0,0],[1,0,0,1,10,9985-i*40],font,12)
class Reader:
 def __init__(self,path):self.pages=[Page()]
with tempfile.TemporaryDirectory(prefix='lyric-pdf-gap-') as temporary:
 job=Path(temporary);(job/'vocals').mkdir();(job/'context.json').write_text(json.dumps({'sequence':expected}))
 (job/'vocals/alignment.json').write_text(json.dumps({'lines':[{'text':'WORD','section':'Verse'} for _ in extracted],'words':[{'line':i} for i in range(117)]}))
 (job/'comparison.json').write_text(json.dumps({'lines':[{'line':i,'consensusWords':[{'pdfWord':i,'word':'WORD','ctcTime':i+.1,'asrTime':i+.2}]} for i in range(117)]}))
 fake=types.ModuleType('pypdf');fake.PdfReader=Reader
 with mock.patch.dict(sys.modules,{'pypdf':fake,'lyric_pdf_sequence':module}),mock.patch.object(sys,'argv',['lyric_map_pdf.py',str(job)]),contextlib.redirect_stdout(io.StringIO()) as output:
  runpy.run_path(str(root/'lyric_map_pdf.py'),run_name='__main__')
 result=json.loads((job/'word-chord-hints.json').read_text());assert result['mapping']=={'extracted':117,'expected':118,'mapped':117,'skipped':0,'exact':False}
 assert [h['pdfChordIndex'] for h in result['hints']]==[i if i<45 else i+1 for i in range(117)]
 assert all(h['chord']==expected[h['pdfChordIndex']] for h in result['hints'])
 assert '117 / 118' in output.getvalue()
print('PASS exact PDF occurrences, 117/118 parser gap end-to-end, conservative repeated chords, unrelated/empty sequences and authoritative indexes after gaps')

from lyric_pdf_text import chord_row,printed_lyric_lines
for text in ['Em9/A Emadd11/A D','A7 Em9/A Emadd11/A Emadd9/A A7','Cmaj9/F# Dadd11 Bm11','F#m7b5 B7b9','A7sus2 G/D']:
 assert chord_row(text),text
for text in ['Come on, come on','Give a little bit','A home for me','Emunknown/A']:
 assert not chord_row(text),text
printed=printed_lyric_lines('[Verse]\nEm9/A Emadd11/A D\nWORDS TO SING\nA7 Emadd9/A Emadd11/A\nMORE WORDS')
assert [line['text'] for line in printed]==['WORDS TO SING','MORE WORDS']
assert all(line['section']=='Verse' for line in printed)
fixture=json.loads((Path(__file__).parent/'fixtures/lyrics/give-a-little-bit-chord-rows.json').read_text());expected=fixture['expected']
class ChordRowPage:
 def extract_text(self,visitor_text):
  font={'/BaseFont':'Courier','/Widths':[600]*95}
  for i,row in enumerate(fixture['rows']):
   for chunk in row:visitor_text(chunk['text'],[1,0,0,1,0,0],[1,0,0,1,chunk['x'],10000-i*40],font,12)
   visitor_text('MATCH WORD HERE',[1,0,0,1,0,0],[1,0,0,1,10,9985-i*40],font,12)
class ChordRowReader:
 def __init__(self,path):self.pages=[ChordRowPage()]
with tempfile.TemporaryDirectory(prefix='lyric-extended-row-') as temporary:
 job=Path(temporary);(job/'vocals').mkdir();(job/'context.json').write_text(json.dumps({'sequence':expected}))
 count=len(fixture['rows']);lines=[{'text':'MATCH WORD HERE','section':'Test'} for _ in range(count)]
 (job/'vocals/alignment.json').write_text(json.dumps({'lines':lines,'words':[{'line':i} for i in range(count) for _ in range(3)]}))
 (job/'comparison.json').write_text(json.dumps({'lines':[{'line':i,'consensusWords':[{'pdfWord':3*i+j,'word':word,'ctcTime':i+.1+j*.1,'asrTime':i+.2+j*.1} for j,word in enumerate(['MATCH','WORD','HERE'])]} for i in range(count)]}))
 fake=types.ModuleType('pypdf');fake.PdfReader=ChordRowReader
 with mock.patch.dict(sys.modules,{'pypdf':fake,'lyric_pdf_sequence':module}),mock.patch.object(sys,'argv',['lyric_map_pdf.py',str(job)]),contextlib.redirect_stdout(io.StringIO()):runpy.run_path(str(root/'lyric_map_pdf.py'),run_name='__main__')
 result=json.loads((job/'word-chord-hints.json').read_text())
 assert result['mapping']==dict(extracted=166,expected=166,mapped=166,skipped=0,exact=True)
 assert result['hints'] and all(h['chord']==expected[h['pdfChordIndex']] for h in result['hints'])
# Unsupported chord positions must block inheritance from a supported neighbor.
class UnsupportedPage:
 def extract_text(self,visitor_text):
  font={'/BaseFont':'Courier','/Widths':[600]*95}
  for i in range(3):
   visitor_text('C Emadd11/A D',[1,0,0,1,0,0],[1,0,0,1,10,1000-i*40],font,12)
   visitor_text('WORD',[1,0,0,1,0,0],[1,0,0,1,32,985-i*40],font,12)
class UnsupportedReader:
 def __init__(self,path):self.pages=[UnsupportedPage()]
with tempfile.TemporaryDirectory() as temporary:
 job=Path(temporary);(job/'vocals').mkdir();(job/'context.json').write_text(json.dumps({'sequence':['C','D']*3}))
 (job/'vocals/alignment.json').write_text(json.dumps({'lines':[{'text':'WORD','section':'Test'} for _ in range(3)],'words':[{'line':i} for i in range(3)]}))
 (job/'comparison.json').write_text(json.dumps({'lines':[{'line':i,'consensusWords':[{'pdfWord':i,'word':'WORD','ctcTime':i,'asrTime':i}]} for i in range(3)]}))
 fake=types.ModuleType('pypdf');fake.PdfReader=UnsupportedReader
 with mock.patch.dict(sys.modules,{'pypdf':fake,'lyric_pdf_sequence':module}),mock.patch.object(sys,'argv',['lyric_map_pdf.py',str(job)]),contextlib.redirect_stdout(io.StringIO()):runpy.run_path(str(root/'lyric_map_pdf.py'),run_name='__main__')
 result=json.loads((job/'word-chord-hints.json').read_text());assert result['mapping']['mapped']==6 and result['hints']==[]
print('PASS extended chord rows stay out of lyric text; reported 140/166 mismatch maps all 166 exact PDF occurrences without relaxing confidence or ambiguity checks')
