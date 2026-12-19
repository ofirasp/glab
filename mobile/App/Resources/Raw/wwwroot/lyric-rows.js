// PDFKit can return several selections per baseline in arbitrary order.
// Hebrew final letters indicate whether the PDF stores visual or logical runs.
function lyricRows(lines) {
  const hebrew=/[א-ת]/;
  if(!lines.some(l=>hebrew.test(l.text)))return lines;
  const groups=[];
  let score=0;
  for(const line of [...lines].sort((a,b)=>a.y-b.y)){
    const text=line.text.normalize('NFKC').replace(/[\u200e\u200f\u202a-\u202e]/g,'').trim();
    if(!text)continue;
    for(const word of text.match(/[א-ת]{2,}/g)||[]){
      if(/^[ךםןףץ]/.test(word))score++;
      if(/[ךםןףץ]$/.test(word))score--;
    }
    const prev=groups.at(-1);
    const tolerance=.36*Math.min(line.height||0,prev?.height||0);
    if(prev&&line.y-prev.y<=tolerance)prev.parts.push({...line,text});
    else groups.push({...line,parts:[{...line,text}]});
  }
  // PDFKit already orders words within each selection for RTL reading.
  const flip=text=>text.replace(/[\u0590-\u05ff]+/gu,run=>
    (run.match(/\P{M}\p{M}*|\p{M}+/gu)||[]).reverse().join(''));
  return groups.flatMap(({parts,y})=>{
    if(!parts.some(p=>hebrew.test(p.text)))return parts;
    const text=parts.sort((a,b)=>b.x-a.x)
      .map(p=>score>0&&hebrew.test(p.text)?flip(p.text):p.text)
      .join(' ').replace(/\s+([,.!?;:])/g,'$1');
    return [{text,y}];
  });
}
