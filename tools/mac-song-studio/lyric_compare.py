"""Compare independent ASR with supplied-text alignment; never create verified references."""
import json,re,sys,statistics,itertools
from pathlib import Path
from lyric_language import tokens,norm
import torch,torchaudio,numpy as np
root=Path(sys.argv[1])
vocal=json.loads((root/'vocals/alignment.json').read_text());asr=json.loads((root/'whisper.json').read_text())
words=[]
for s in asr['segments']:
 for w in s.get('words',[]):
  for token in tokens(w['word']):
   words.append(dict(word=token,start=w['start'],end=w['end'],probability=w.get('probability',0)))
known=vocal['words']
a=[norm(x['word']) for x in known];b=[norm(x['word']) for x in words];n,m=len(a),len(b)
cost=np.zeros((n+1,m+1),dtype=np.int32);cost[:,0]=np.arange(n+1);cost[0,:]=np.arange(m+1)
for i in range(n):
 for j in range(m):cost[i+1,j+1]=min(cost[i,j]+(a[i]!=b[j]),cost[i,j+1]+1,cost[i+1,j]+1)
i,j=n,m;matches=[]
while i and j:
 if cost[i,j]==cost[i-1,j-1]+(a[i-1]!=b[j-1]):
  if a[i-1]==b[j-1]:matches.append((i-1,j-1))
  i-=1;j-=1
 elif cost[i,j]==cost[i-1,j]+1:i-=1
 else:j-=1
matches=matches[::-1]
e=np.load(root/'vocals/emissions.npz');emission=torch.from_numpy(e['emission']);times=e['times'];labels=e['labels'].tolist() if 'labels' in e else torchaudio.pipelines.WAV2VEC2_ASR_BASE_960H.get_labels();blank=int(e['blank']) if 'blank' in e else 0;dictionary={c:i for i,c in enumerate(labels)}
comparison=[]
for li,line in enumerate(vocal['lines']):
 idx=[i for i,k in enumerate(known) if k['line']==li];local=[(i,j) for i,j in matches if i in idx]
 chain=best=0;last=None
 for pair in local:
  chain=chain+1 if last and pair==(last[0]+1,last[1]+1) else 1;best=max(best,chain);last=pair
 consensus=[]
 for i,j in local:
  if abs(known[i]['start']-words[j]['start'])<=.5 and words[j]['probability']>=.5 and known[i]['score']>=.3:
   consensus.append(dict(pdfWord=i,recognizedWord=j,word=known[i]['word'],ctcTime=known[i]['start'],asrTime=words[j]['start'],reviewRequired=True))
 groups=[]
 for match in consensus:
  if not groups or match['pdfWord']!=groups[-1][-1]['pdfWord']+1 or match['recognizedWord']!=groups[-1][-1]['recognizedWord']+1:groups.append([])
  groups[-1].append(match)
 consensus=[w for group in groups if len(group)>=3 for w in group]
 coverage=len(local)/len(idx);bounded=bool(local and local[0][0]==idx[0] and local[-1][0]==idx[-1])
 repeated=len(set(norm(w) for w in line['words']))<len(line['words'])*.4
 out=dict(line=li,section=line['section'],text=line['text'],originalStart=vocal['lines'][li]['start'],vocalStart=line['start'],matchingWords=len(local),wordCount=len(idx),coverage=coverage,phraseMatch=best,bounded=bounded,repeated=repeated,reviewRequired=True,candidateStart=None,candidateEnd=None,agreement=None,consensusWords=consensus)
 if local:
  out['asrFirstMatch']=words[local[0][1]]['start'];out['asrLastMatch']=words[local[-1][1]]['end']
 if bounded and coverage>=.6 and best>=3:
  left=out['asrFirstMatch']-.5;right=out['asrLastMatch']+.5;selection=np.flatnonzero((times>=left)&(times<=right));text='|'.join(line['words']);targets=torch.tensor([[dictionary[c] for c in text]],dtype=torch.int32)
  path,scores=torchaudio.functional.forced_align(emission[selection].unsqueeze(0),targets,blank=blank);segments=torchaudio.functional.merge_tokens(path[0],scores[0].exp(),blank=blank)
  if len(segments)==len(text):
   cursor=0;aligned=[]
   for wi,w in enumerate(line['words']):
    seg=segments[cursor:cursor+len(w)];aligned.append(dict(word=w,start=float(times[selection[int(seg[0].start)]]),end=float(times[selection[min(int(seg[-1].end)-1,len(selection)-1)]]+.02)));cursor+=len(w)+1
   out['localWords']=aligned;out['candidateStart']=aligned[0]['start'];out['candidateEnd']=aligned[-1]['end'];out['agreement']=statistics.median(abs(aligned[i-idx[0]]['start']-words[j]['start']) for i,j in local)
   consistent = abs(out['candidateStart']-out['vocalStart'])<=.5 and out['agreement']<=.5
   if not consistent:
    out['candidateStart']=None;out['candidateEnd']=None;out['reason']='Methods disagree on timing; do not use as a line anchor'
   else:out['reason']='Repeated phrase: verify which occurrence' if repeated else 'Candidate timing only; listen to verify'
 else:out['reason']='Insufficient independent recognition; no automatic anchor'
 comparison.append(out)
result=dict(status='experimental-not-release-approved',audioDuration=vocal['duration'],printedWords=n,recognizedWords=m,wordEditDistance=int(cost[-1,-1]),exactWordMatches=len(matches),candidateLines=sum(c['candidateStart'] is not None for c in comparison),consensusWords=sum(len(c['consensusWords']) for c in comparison),linesWithConsensus=sum(bool(c['consensusWords']) for c in comparison),lines=comparison)
(root/'comparison.json').write_text(json.dumps(result,indent=2))
print('Printed/recognized words',n,m,'edit distance',int(cost[-1,-1]),'candidate lines',result['candidateLines'],'of',len(comparison))
for c in comparison:print(c['section'],f"CTC {c['originalStart']:.2f}/{c['vocalStart']:.2f}",f"candidate {c['candidateStart']}",f"matches {c['matchingWords']}/{c['wordCount']}",c['reason'])
