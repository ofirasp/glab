// Adapted from the Pi song-riffs.js player, driven by the native song clock.
window.drawRiffNeck=(()=>{
const ns='http://www.w3.org/2000/svg',listenOnly=false;
let draft,lastDraw;
function svgEl(tag,attrs,text){const e=document.createElementNS(ns,tag);for(const [key,value]of Object.entries(attrs))e.setAttribute(key,value);if(text!==undefined)e.textContent=text;return e;}
const techniqueNames={bend:'Bend',hammer:'Hammer-on',pull:'Pull-off',slide:'Slide',mute:'Mute'};
function previousNote(note){return draft.notes.filter(n=>n.string===note.string&&n.beat<note.beat&&n.beat+n.length>=note.beat-.25).sort((a,b)=>b.beat-a.beat)[0];}
// Fit all notes in the selected segment once; short high notes never move the neck.
function fittedFrets(width){
 const endBeat=(draft.end-draft.start)*draft.bpm/60;
 const frets=draft.notes.filter(n=>n.beat<endBeat&&n.beat+n.length>0&&n.fret>0).map(n=>n.fret);
 const low=Math.min(1e3,...frets),high=Math.max(0,...frets);
 const first=low>8&&low<1e3?Math.max(1,low-1):1;
 const count=Math.min(25-first,Math.max(width<500?4:8,high-first+1));
 return {first:Math.min(first,25-count),count};
}
function playerNoteLabel(notes){return notes.map(n=>`${n.string===6?'Low E':n.string===1?'High E':'String '+n.string} · ${n.technique==='mute'?'mute':'fret '+n.fret}${n.technique&&n.technique!=='mute'?' · '+(techniqueNames[n.technique]||n.technique):''}`).join('   ')||(listenOnly?'Audio preview · notes are shown after review':'Rest');}
return function render(riff,time,root=document){
 const $=id=>root.querySelector("#"+(root===document?id:id==="riffNeck"?"rNeck":"rHint"));
 if(draft!==riff){lastDraw=null;draft=riff;}
 const owner=draft.id,beat=(time-draft.start)*draft.bpm/60,endBeat=(draft.end-draft.start)*draft.bpm/60;
 const visible=listenOnly?[]:draft.notes.filter(n=>n.beat<endBeat&&n.beat+n.length>0),notes=visible.filter(n=>beat>=n.beat&&beat<n.beat+n.length),nextAt=visible.find(n=>n.beat>beat)?.beat,next=visible.filter(n=>n.beat===nextAt),svg=$('riffNeck'),width=Math.max(280,svg.clientWidth),{first,count}=fittedFrets(width),cues=visible.filter(n=>['hammer','pull','slide','bend'].includes(n.technique)&&beat>=n.beat&&(beat-n.beat)*60/draft.bpm<=Math.max(.35,n.length*60/draft.bpm)&&!visible.some(later=>later.string===n.string&&later.beat>n.beat&&later.beat<=beat&&later.technique)),bentStrings=notes.filter(n=>n.technique==='bend'&&n.fret>0).map(n=>n.string),signature=JSON.stringify([notes,next,cues,width,first,count,cues.length||notes.some(n=>['bend','hammer','pull','slide'].includes(n.technique))?Math.floor(time*30):0]);
 $('riffNeck').setAttribute('aria-label',`Frets ${first}–${first+count-1} · Fit whole riff`);
 if(signature===lastDraw)return;lastDraw=signature;
 const head=width<500?62:104,nut=head+20,step=(width-nut-12)/count,surfaceKey=JSON.stringify([owner,draft.id,width,first,count,bentStrings]);
 let notesLayer=svg.querySelector('[data-guitar-notes]');
 if(svg.dataset.riffSurface!==surfaceKey||!notesLayer){
  svg.replaceChildren();svg.setAttribute('viewBox',`0 0 ${width} 255`);
  GuitarNeckSurface.draw(svg,{width,top:51,gap:32,head,nut,count,first,bentStrings,animate:false});
  notesLayer=svgEl('g',{'data-guitar-notes':''});svg.append(notesLayer);svg.dataset.riffSurface=surfaceKey;
 }else notesLayer.replaceChildren();
 const fretX=f=>f===0?nut-13:nut+(f-first+.5)*step,postX=first>1?10:head*.35;
 const radius=Math.min(15,step*.39),nextRadius=Math.min(17,step*.44),font=Math.min(16,step*.64),ghostRadius=Math.min(11,step*.29);
 for(const active of [false,true])for(const n of active?notes:next){let x=fretX(n.fret),y=51+(n.string-1)*32;if(x<nut-20||x>width-8)continue;const color=active?'#8ae0af':'#ffcf76',baseY=y,phase=Math.max(0,Math.min(1,(beat-n.beat)/n.length)),land=1-Math.pow(1-Math.min(1,phase/.9),3),prior=active?previousNote(n):null,priorX=prior?fretX(prior.fret):null;
  if(active&&n.technique==='bend'&&n.fret>0){y+=14*(n.string<=3?1:-1)*land;notesLayer.append(svgEl('path',{class:'riff-bent-string','data-string':n.string,d:`M${postX} ${baseY} Q${(postX+x)/2} ${baseY} ${x} ${y} Q${(x+width-8)/2} ${y} ${width-8} ${baseY}`,fill:'none',stroke:color,'stroke-width':2.5}));}
  else if(active){notesLayer.append(svgEl('line',{x1:nut+2,y1:baseY,x2:width-8,y2:baseY,stroke:color,'stroke-width':4,opacity:.7}));
   if(priorX>=nut-20&&priorX<=width-8&&n.technique==='slide')x=priorX+(x-priorX)*land;
   if(n.technique==='hammer')y-=18*(1-land);
   if(prior&&priorX>=nut-20&&priorX<=width-8&&((n.technique==='hammer'&&prior.fret<n.fret)||(n.technique==='pull'&&prior.fret>n.fret))){const ghostY=baseY-(n.technique==='pull'?20*land:0),opacity=n.technique==='pull'?1-land:.4;notesLayer.append(svgEl('circle',{class:'riff-technique-finger',cx:priorX,cy:ghostY,r:ghostRadius,fill:color,opacity}),svgEl('text',{x:priorX,y:ghostY+font*.25,fill:'#14271d','font-size':font*.8,'text-anchor':'middle',opacity},prior.fret));}
  }
  notesLayer.append(svgEl('circle',{cx:x,cy:y,r:active?radius:nextRadius,class:active?'riff-current-note':'riff-next-note','data-string':n.string,'data-fret':n.fret,'data-technique':n.technique||'',fill:color,stroke:color,'stroke-width':2}));notesLayer.append(svgEl('text',{x,y:y+font*.32,class:active?'riff-current-fret':'riff-next-fret',fill:'#14271d','font-size':font,'font-weight':600,'text-anchor':'middle'},n.technique==='mute'?'×':n.fret));
 }
 // A brief technique leaves a readable gesture cue, while the next note keeps its real timing.
 for(const n of cues){
  const x=fretX(n.fret),y=51+(n.string-1)*32,prior=previousNote(n),from=prior?fretX(prior.fret):x-18,elapsed=(beat-n.beat)*60/draft.bpm,gesture=Math.min(1,elapsed/.25),color='#b6a5ff',cue=svgEl('g',{'data-technique-cue':n.technique,'data-string':n.string,'data-fret':n.fret});
  const side=n.technique==='pull'?-1:1,badgeX=Math.max(nut+8,Math.min(width-23,(from+x)/2)),badgeY=y-18;
  cue.append(svgEl('path',{d:`M${from} ${y-4} Q${(from+x)/2} ${y-32} ${x} ${y-4}`,fill:'none',stroke:color,'stroke-width':2,'stroke-dasharray':'3 2'}),svgEl('rect',{x:badgeX-10,y:badgeY-9,width:20,height:17,rx:5,fill:'#372e58',stroke:color}),svgEl('text',{x:badgeX,y:badgeY,'dominant-baseline':'central','text-anchor':'middle','font-size':12,'font-weight':700,fill:'#f3edff'},({hammer:'H',pull:'P',slide:'S',bend:'B'})[n.technique]));
  if(n.technique==='hammer'||n.technique==='pull')cue.append(svgEl('path',{class:'riff-technique-motion',d:`M${x+radius+5} ${y-18+side*gesture*12} l-4 ${-side*5} m4 ${side*5} l4 ${-side*5}`,fill:'none',stroke:color,'stroke-width':2}));
  notesLayer.append(cue);
 }
 $('riffPlayerStatus').textContent=playerNoteLabel(notes);
}
})();
