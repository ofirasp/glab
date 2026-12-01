"""Local experiment: align supplied PDF lyric text; does not modify the Pi library."""
import argparse,itertools,json,re,subprocess,time,os,hashlib
from pathlib import Path
from lyric_progress import progress
from lyric_pdf_text import printed_lyric_lines
from lyric_language import language
from lyric_models import load_ctc
import numpy as np
import torch,torchaudio
p=argparse.ArgumentParser();p.add_argument('audio');p.add_argument('lyrics');p.add_argument('output');args=p.parse_args()
torch.set_num_threads(3)
out=Path(args.output);out.mkdir(parents=True,exist_ok=True)
raw=subprocess.check_output(['ffmpeg','-v','error','-i',args.audio,'-f','f32le','-ac','1','-ar','16000','pipe:1'])
x=torch.from_numpy(np.frombuffer(raw,dtype=np.float32).copy());duration=len(x)/16000
source=Path(args.lyrics).read_text();lang=language(source)
lines=json.loads((out.parent/'supplied-lines.json').read_text()) if (out.parent/'supplied-lines.json').exists() else json.loads((out.parent/'pdf-lines.json').read_text()) if lang=='he' else printed_lyric_lines(source)
words=[w for line in lines for w in line['words']];text='|'.join(words)
(out/'lyrics.json').write_text(json.dumps(lines,indent=2))
model,labels,blank,feature_extractor=load_ctc(lang)
lookup={c:i for i,c in enumerate(labels)}
cache=out/'emissions.npz'
with Path(args.audio).open('rb') as stream:audio_hash=hashlib.file_digest(stream,'sha256').hexdigest()
if cache.exists() and str(np.load(cache).get('audioSha256',''))==audio_hash and str(np.load(cache).get('language','en'))==lang:
 d=np.load(cache);emission=torch.from_numpy(d['emission']);times=d['times']
else:
 all_e=[];all_t=[]
 with torch.inference_mode():
  for start in range(0,len(x),16*16000):
   core_end=min(start+16*16000,len(x));left=max(0,start-2*16000);right=min(len(x),core_end+2*16000)
   if lang=='he':
    inputs=feature_extractor(x[left:right].numpy(),sampling_rate=16000,return_tensors='pt');e=model(**inputs).logits
   else:e,_=model(x[left:right].unsqueeze(0))
   e=e[0].log_softmax(-1).cpu()
   t=(left+np.arange(len(e))*320+199.5)/16000;mask=(t>=start/16000)&(t<core_end/16000)
   all_e.append(e[mask]);all_t.append(t[mask]);progress(55+19*core_end/len(x),'Aligning printed lyrics…');print(f'Audio evidence {core_end/16000:.1f}/{duration:.1f}s',flush=True)
 emission=torch.cat(all_e);times=np.concatenate(all_t);np.savez_compressed(cache,emission=emission.numpy(),times=times,audioSha256=audio_hash,labels=labels,blank=blank,language=lang)
# Independent recognition is kept beside forced output: forced text alone can
# look convincing even when the recording and printed lyrics disagree.
ids=emission.argmax(-1).tolist();greedy=[]
for token,group in itertools.groupby(enumerate(ids),key=lambda pair:pair[1]):
 positions=[i for i,_ in group]
 if token!=blank:greedy.append(dict(char=labels[token],start=float(times[positions[0]]),end=float(times[positions[-1]]+.02)))
transcript=''.join(g['char'] for g in greedy).replace('|',' ')
(out/'recognized.txt').write_text(transcript)
print('Independent recognition begins:',transcript[:180],flush=True)
target=torch.tensor([[lookup[c] for c in text]],dtype=torch.int32)
path,scores=torchaudio.functional.forced_align(emission.unsqueeze(0),target,blank=blank)
segments=torchaudio.functional.merge_tokens(path[0],scores[0].exp(),blank=blank)
assert len(segments)==len(text),(len(segments),len(text))
results=[];cursor=0;wi=0
for li,line in enumerate(lines):
 for word in line['words']:
  seg=segments[cursor:cursor+len(word)];assert ''.join(labels[s.token] for s in seg)==word
  start=int(seg[0].start);end=int(seg[-1].end)
  score=sum(float(s.score)*(s.end-s.start) for s in seg)/sum(s.end-s.start for s in seg)
  results.append(dict(word=word,line=li,pdfLine=line['pdfLine'],start=float(times[start]),end=float(times[min(end-1,len(times)-1)]+.02),score=score,reviewRequired=True))
  cursor+=len(word)+1;wi+=1
for li,line in enumerate(lines):
 ws=[w for w in results if w['line']==li];line['start']=ws[0]['start'];line['end']=ws[-1]['end'];line['score']=sum(w['score'] for w in ws)/len(ws)
result=dict(audio=str(Path(args.audio).resolve()),duration=duration,language=lang,method=('Hebrew XLS-R 300m' if lang=='he' else 'Wav2Vec2 ASR base 960h')+' + CTC supplied-text alignment; review singing results',status='experimental-unverified',lines=lines,words=results,independentTranscript=transcript)
(out/'alignment.json').write_text(json.dumps(result,indent=2));print(f'Aligned {len(results)} words on {len(lines)} lyric lines; outputs require review.',flush=True)
for line in lines:print(f"{line['start']:7.2f}–{line['end']:7.2f} score={line['score']:.2f} {line['section']}: {line['text']}",flush=True)
