"""Exercise Hebrew CTC blank/separator IDs and the unchanged consensus gate."""
import contextlib,io,json,runpy,sys,tempfile
from pathlib import Path
import numpy as np
root=Path(__file__).resolve().parents[1]/'tools/mac-song-studio';sys.path.insert(0,str(root))
labels=['|']+list('אבגדהוזחטיךכלםמןנסעףפץצקרשת')+['[UNK]','[PAD]'];blank=29;lookup={c:i for i,c in enumerate(labels)}
with tempfile.TemporaryDirectory() as temporary:
 job=Path(temporary);(job/'vocals').mkdir();words=[];frames=[blank]*10
 for index,word in enumerate(['שלום','חבר','יקר']):
  start=len(frames)*.02
  for char in word:frames.extend([lookup[char]]*2+[blank])
  words.append(dict(word=word,line=0,start=start,end=len(frames)*.02,score=.9));frames.extend([lookup['|']]*2+[blank]*4)
 frames.extend([blank]*10);emission=np.full((len(frames),len(labels)),-15,dtype=np.float32)
 for i,token in enumerate(frames):emission[i,token]=-.001
 np.savez_compressed(job/'vocals/emissions.npz',emission=emission,times=np.arange(len(frames))*.02,labels=labels,blank=blank,language='he')
 (job/'vocals/alignment.json').write_text(json.dumps(dict(language='he',duration=len(frames)*.02,words=words,lines=[dict(text='שלום חבר יקר',words=[w['word'] for w in words],section='Verse',start=words[0]['start'],end=words[-1]['end'])])))
 (job/'whisper.json').write_text(json.dumps(dict(segments=[dict(words=[dict(word=w['word'],start=w['start'],end=w['end'],probability=.95) for w in words])])))
 def compare():
  with contextlib.redirect_stdout(io.StringIO()):
   sys.argv=['lyric_compare.py',str(job)];runpy.run_path(str(root/'lyric_compare.py'),run_name='__main__')
  return json.loads((job/'comparison.json').read_text())
 result=compare();assert result['consensusWords']==3 and result['candidateLines']==1
 assert all(abs(w['ctcTime']-w['asrTime'])<=.5 for w in result['lines'][0]['consensusWords'])
 asr=json.loads((job/'whisper.json').read_text());asr['segments'][0]['words'][1]['word']='אחר';(job/'whisper.json').write_text(json.dumps(asr));result=compare();assert result['consensusWords']==0 and result['candidateLines']==0
print('PASS real Hebrew CTC operations with blank 29/separator 0, exact independent three-word chain, timing agreement and rejection of broken recognition chains (synthetic evidence, not an accuracy benchmark)')
