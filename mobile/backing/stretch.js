// Waveform-similarity overlap-add. Advance through the score at the requested
// rate but copy samples at their original rate, using one alignment for stereo.
async function stretchBand(input,bpm,cancelled){
 if(bpm===96)return input;
 const [first,last]=bandBounds(input),size=last-first,sr=input.sampleRate;
 const length=Math.round(size*96/bpm),hop=Math.round(sr*.035),overlap=Math.round(sr*.012);
 const output=context.createBuffer(input.numberOfChannels,length,sr);
 const src=[],dst=[];
 for(let c=0;c<input.numberOfChannels;c++){
  src.push(input.getChannelData(c).subarray(first,last));
  dst.push(output.getChannelData(c));
 }
 const radius=Math.round(sr*.011);
 let previous=0;
 for(let pos=0;pos<length;pos+=hop){
  if(pos%(hop*64)===0){
   await new Promise(resolve=>setTimeout(resolve,0));
   if(cancelled())return null;
  }
  const center=Math.round(pos*size/length);
  let best=center,score=-Infinity;
  // Search a coarse grid then refine around the best phase match.
  if(pos && center+radius+hop+overlap<size){
   const x=src[0],ref=previous+hop;
   for(const stride of [8,1]){
    const lo=stride===8?center-radius:best-7,hi=stride===8?center+radius:best+7;
    for(let i=lo;i<=hi;i+=stride){
     let dot=0,power=1e-10;
     for(let k=0;k<overlap;k+=8){
      const a=x[ref+k],b=x[i+k];
      dot+=a*b;power+=a*a+b*b;
     }
     const similarity=2*dot/power-.06*Math.abs(i-center)/radius;
     if(similarity>score){best=i;score=similarity;}
    }
   }
  }
  for(let c=0;c<src.length;c++){
   const x=src[c],y=dst[c];
   for(let j=0;j<hop && pos+j<length;j++){
    const mix=pos && j<overlap?j/overlap:1;
    y[pos+j]=mix*x[(best+j)%size]+(1-mix)*x[(previous+hop+j)%size];
   }
  }
  previous=best;
 }
 for(const y of dst)for(let i=0;i<128;i++)y[length-1-i]*=i/128;
 return output;
}
