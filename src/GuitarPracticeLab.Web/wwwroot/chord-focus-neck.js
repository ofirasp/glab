(()=>{'use strict';
const ns='http://www.w3.org/2000/svg',cache=new WeakMap();
function node(tag,attrs,text){const e=document.createElementNS(ns,tag);for(const [k,v]of Object.entries(attrs))e.setAttribute(k,v);if(text!==undefined)e.textContent=text;return e;}
function shapeFor(name,settings){const shapes=window.GuitarChords?.shapes(name||'')||[],preferred=settings.preferred?.[name];return shapes.find(s=>s.frets.join(',')===preferred)||shapes[0];}
function drawCapo(svg,x,top,tail,fret,step){
 const group=node('g',{'data-capo':fret,transform:`translate(${x} 0)`});
 const w=Math.min(22,step*.56), y=top-13, h=tail-top+26;
 const id='capo-metal-'+(++capoSerial);
 const metal=node('linearGradient',{id});
 for(const [offset,color] of [[0,'#65442a'],[.16,'#ffd381'],[.32,'#fff2bf'],[.6,'#dfa653'],[1,'#8f5120']])
   metal.append(node('stop',{offset,'stop-color':color}));
 group.append(metal,node('rect',{x:-w/2-2,y:y-2,width:w+5,height:h+6,rx:6,fill:'#080f18',opacity:.86}),
   node('rect',{x:-w/2,y,width:w,height:h,rx:5,fill:'url(#'+id+')'}),
   node('rect',{x:-w*.26,y:y+11,width:w*.52,height:h-22,rx:3,fill:'#1c2631'}));
 for(const cy of [y+6,y+h-6]){
   group.append(node('circle',{cx:0,cy,r:3.6,fill:'#36414a',stroke:'#fff2cf'}),
     node('path',{d:`M-2 ${cy+1}l4 -2`,stroke:'#b9c7d0'}));
 }
 group.append(node('text',{x:0,y:top-23,fill:'#ffdc82','font-weight':700,'text-anchor':'middle','font-size':13},fret));
 svg.append(group);
}
let capoSerial=0;
function render(target,{current,time=0,sweepStart=0,sweepEnd=1,playing=false,player=null,songId,matched=false,capo=0}){
 let settings={};try{settings=JSON.parse(localStorage.getItem('guitar-chords-'+songId)||'{}')||{};}catch{}
 const shape=settings.tuning==='other'?null:shapeFor(current,settings),width=Math.max(280,target.clientWidth),height=Math.max(110,target.clientHeight||255),top=38,gap=(height-66)/5,tail=top+gap*5,head=width<500?62:104,nut=head+20,normalCount=width<500?5:8;
 // Keep the clamp and the full voicing in view, including high barre shapes.
 const reach=Math.max(4,...(shape?.frets||[]));
 const count=capo?Math.max(normalCount,reach+1):normalCount;
 const frets=shape?.frets.filter(f=>f>0)||[],first=capo?Math.max(1,capo+reach-count+1):frets.length&&Math.max(...frets)>count?Math.min(...frets):1,step=(width-nut-12)/count,markerRadius=Math.min(15,gap*.42,step*.25),markerFont=Math.min(16,markerRadius*1.2);
 const signature=JSON.stringify([songId,current,width,height,shape?.frets,shape?.labels,shape?.barre,settings.capo,capo]);
 function paintSweep(state,now){const progress=Math.max(0,Math.min(1,(now-state.start)/Math.max(.001,state.end-state.start))),x=state.left+(state.right-state.left)*progress;state.playhead.style.transform=`translateX(${x}px)`;state.playhead.dataset.progress=progress;state.playhead.dataset.start=state.start;state.playhead.dataset.end=state.end;}
 function animate(state){state.frame=null;if(cache.get(target)!==state||state.suspended||!target.isConnected)return;paintSweep(state,state.player.currentTime);if(!state.player.paused&&!document.hidden&&target.getClientRects().length)state.frame=requestAnimationFrame(()=>animate(state));}
 function updateSweep(state){state.suspended=false;state.start=sweepStart;state.end=sweepEnd;state.player=player;
  // A bar reset is a discontinuity, never a CSS transition back across the neck.
  // Read the media clock each frame so delayed/coalesced 100ms UI ticks cannot
  // restart a transition or briefly repaint an older timestamp.
  state.playhead.style.transition='none';paintSweep(state,playing&&player?player.currentTime:time);
  if(playing&&player&&!player.paused&&!document.hidden&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches&&target.getClientRects().length){if(state.frame===null)state.frame=requestAnimationFrame(()=>animate(state));}
  else if(state.frame!==null){cancelAnimationFrame(state.frame);state.frame=null;}
 }
 const previous=cache.get(target);if(previous?.signature===signature&&target.contains(previous.svg)){updateSweep(previous);return {available:!!shape,capo:settings.capo||0};}
 if(previous?.frame!==null&&previous?.frame!==undefined)cancelAnimationFrame(previous.frame);
 const svg=node('svg',{viewBox:`0 0 ${width} ${height}`,role:'img','aria-label':`${current||'No chord'} on a horizontal guitar, low E at bottom, dots show finger numbers`});
 GuitarNeckSurface.draw(svg,{width,top,gap,head,nut,count,first,capo,host:target});
 const origin=capo?nut+(capo-first+1)*step:nut;
 if(capo){
   svg.setAttribute('aria-label',svg.getAttribute('aria-label')+', capo fret '+capo+', relative fret numbers');
   drawCapo(svg,origin-Math.min(step*.5,20),top,tail,capo,step);
 }
 const notesLayer=node('g',{'data-guitar-notes':''});
 const fretX=f=>f<=0?nut-14:nut+(capo+f-first+.5)*step;
 function chord(voicing,name){if(!voicing)return;const color='#8ae0af',group=node('g',{'data-focus-chord':name,'data-focus-role':'current'});
  if(voicing.barre){const b=voicing.barre,x=fretX(b.fret);if(x>=nut-20&&x<width-8)group.append(node('line',{x1:x,x2:x,y1:top+(5-b.from)*gap,y2:top+(5-b.to)*gap,stroke:color,'stroke-width':markerRadius*1.2,'stroke-linecap':'round',opacity:.5}));}
  voicing.frets.forEach((f,i)=>{if(f===0)return;const finger=voicing.labels?.[i]??'',y=top+(5-i)*gap,x=fretX(f);if(x<nut-20||x>width-8)return;if(f>=0)group.append(node('line',{x1:origin+2,y1:y,x2:width-8,y2:y,stroke:color,'stroke-width':3,opacity:.45}));group.append(node('circle',{cx:x,cy:y,r:markerRadius,fill:color,'data-string':6-i,'data-fret':f,'data-finger':f>0?finger:''}),node('text',{x,y,'dominant-baseline':'central',fill:'#14271d','font-size':markerFont,'font-weight':600,'text-anchor':'middle','data-focus-label':'','data-string':6-i,'data-fret':f},f<0?'×':finger));});notesLayer.append(group);
 }
 // Use the same track for every voicing, including shapes with muted strings.
 const left=origin+2,right=width-12;
 const playhead=node('line',{'data-focus-playhead':'',x1:0,x2:0,y1:top-16,y2:tail+16,stroke:'#f2f6ff','stroke-width':1.2,'pointer-events':'none'});svg.append(playhead);if(!shape||!current)playhead.setAttribute('visibility','hidden');
 chord(shape,current);svg.append(notesLayer);target.replaceChildren(svg);GuitarNeckSurface.finish(svg,target);const state={signature,svg,playhead,left,right,start:null,end:null,player:null,frame:null};cache.set(target,state);updateSweep(state);
 target.dataset.shapeAvailable=String(!!shape);return {available:!!shape,capo:settings.capo||0};
}
function pause(target){const state=cache.get(target);if(state){state.suspended=true;if(state.frame!==null)cancelAnimationFrame(state.frame);state.frame=null;}window.GuitarNeckSurface?.pause(target);}
window.ChordFocusNeck={render,pause};
})();
