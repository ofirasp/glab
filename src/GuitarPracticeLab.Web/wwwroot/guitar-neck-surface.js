(()=>{'use strict';
const ns='http://www.w3.org/2000/svg',views=new WeakMap();let serial=0;
function el(tag,attrs,text){const node=document.createElementNS(ns,tag);for(const [key,value]of Object.entries(attrs))node.setAttribute(key,value);if(text!==undefined)node.textContent=text;return node;}
function draw(svg,{width,top,gap,head,nut,count,first,capo=0,bentStrings=[],host=svg,animate=true}){
 const previous=views.get(host),now=performance.now();if(previous?.frame)cancelAnimationFrame(previous.frame);let pan=animate?previous?.pan:null;if(pan&&(now-pan.start>=pan.duration||matchMedia('(prefers-reduced-motion: reduce)').matches))pan=null;
 if(animate&&previous&&previous.first!==first&&!matchMedia('(prefers-reduced-motion: reduce)').matches){const old=previous.surface.cloneNode(true);old.removeAttribute('transform');old.removeAttribute('opacity');pan={start:now,duration:320,direction:first>previous.first?-1:1,distance:Math.min(width*.72,Math.max(width*.26,Math.abs(first-previous.first)*(width-nut-12)/count)),old,defs:previous.defs.cloneNode(true)};}
 const shifted=first>1,boardLeft=shifted?8:nut-1;
 const id='guitar-surface-'+(++serial),tail=top+gap*5,boardTop=top-16,boardHeight=tail-top+32,step=(width-nut-12)/count,defs=el('defs',{}),surface=el('g',{'data-guitar-surface':'realistic','pointer-events':'none'});
 const gradient=(name,stops,attrs={})=>{const g=el('linearGradient',{id:id+'-'+name,x1:0,y1:0,x2:1,y2:0,...attrs});for(const [offset,color]of stops)g.append(el('stop',{offset,'stop-color':color}));defs.append(g);return 'url(#'+id+'-'+name+')';};
 const metal=gradient('fret',[['0%','#3d4143'],['20%','#bbc0c0'],['43%','#f1f0df'],['58%','#979c9e'],['85%','#4a4e50'],['100%','#c3c6c4']]);
 const ivory=gradient('nut',[['0%','#9d8c6e'],['25%','#f2e6ca'],['65%','#e7d4ad'],['100%','#a89673']]);
 const shade=gradient('shade',[['0%','#ffffff0c'],['35%','#ffffff00'],['75%','#00000014'],['100%','#00000055']],{x1:0,y1:0,x2:0,y2:1});
 const headPath=`M${nut} ${top-16} C${nut*.57} ${top-17} 45 ${top-45} 22 ${top-35} C5 ${top-28} 8 ${top-7} 18 ${top+8} C30 ${top+25} 10 ${top+40} 10 ${tail-10} Q8 ${tail+24} 30 ${tail+24} C66 ${tail+24} 85 ${tail+9} ${nut} ${tail+14} Z`;
 const headClip=el('clipPath',{id:id+'-head'});headClip.append(el('path',{d:headPath}));defs.append(headClip);
 const boardClip=el('clipPath',{id:id+'-board'});boardClip.append(el('rect',{x:boardLeft,y:boardTop,width:width-boardLeft-8,height:boardHeight,rx:3}));defs.append(boardClip);
 // Photographic materials provide the surface; all musical geometry stays live.
 if(!shifted)surface.append(el('path',{d:headPath,fill:'#c8985f',stroke:'#65452a','stroke-width':3}),el('image',{href:'/guitar-art/maple.webp',x:8,y:top-38,width:nut-8,height:tail-top+63,preserveAspectRatio:'none','clip-path':'url(#'+id+'-head)'}),el('path',{d:headPath,fill:shade,stroke:'#f2d19a','stroke-width':1,opacity:.85}));
 surface.append(el('rect',{x:boardLeft-4,y:boardTop-2,width:width-boardLeft+1,height:boardHeight+4,rx:4,fill:'#69472e',stroke:'#1a100b','stroke-width':2}),el('image',{href:'/guitar-art/rosewood.webp',x:boardLeft,y:boardTop,width:width-boardLeft-8,height:boardHeight,preserveAspectRatio:'none','clip-path':'url(#'+id+'-board)'}),el('rect',{x:boardLeft,y:boardTop,width:width-boardLeft-8,height:boardHeight,rx:3,fill:shade}));
 for(let fret=0;fret<count;fret++){
  const x=nut+(fret+1)*step,number=first+fret;
  surface.append(el('rect',{x:x-1,y:boardTop+1,width:4,height:boardHeight,rx:1.5,fill:'#00000066'}),el('rect',{x:x-2,y:boardTop-1,width:3.5,height:boardHeight+1,rx:1.5,fill:metal}),el('text',{x:x-step/2,y:top-23,fill:'#eee4d5','font-size':13,'text-anchor':'middle'},capo && number<=capo?'':number-capo));
  if([3,5,7,9,12,15,17,19,21,24].includes(number))for(const dy of number%12===0?[-gap*.6,gap*.6]:[0])surface.append(el('circle',{cx:x-step/2,cy:(top+tail)/2+dy,r:Math.min(4,gap*.22),fill:'#e7d3a5',stroke:'#6d5234','stroke-width':.6}));
 }
 surface.append(el('rect',{x:nut-(shifted?1.75:3),y:boardTop-1,width:shifted?3.5:6,height:boardHeight+2,rx:1,fill:shifted?metal:ivory,stroke:'#6a5a40','stroke-width':.7}));
 if(shifted&&!capo)surface.append(el('text',{'data-neck-range':'',x:10,y:top-23,fill:'#d5e8e4','font-size':11,'font-weight':600},`Frets ${first}–${first+count-1}`));
 const postX=shifted?10:head*.35,labelX=shifted?25:nut-25,postRadius=Math.min(12,gap*.45),labelRadius=Math.min(8,gap*.35);
 for(let string=1;string<=6;string++){
  const y=top+(string-1)*gap,thickness=[.9,1.15,1.4,2,2.6,3.3][string-1]*Math.min(1,gap/26),hidden=bentStrings.includes(string),wire=gradient('string-'+string,[['0%','#696a66'],['28%','#d4d7d1'],['50%','#ffffed'],['75%','#a3a5a0'],['100%','#474a48']],{gradientUnits:'userSpaceOnUse',x1:0,y1:y-thickness/2,x2:0,y2:y+thickness/2});
  surface.append(el('line',{x1:postX,y1:y+1.3,x2:width-9,y2:y+1.3,stroke:'#00000077','stroke-width':thickness+1,opacity:hidden?0:1}),el('line',{'data-neck-string':string,x1:postX,y1:y,x2:width-9,y2:y,stroke:wire,'stroke-width':thickness,opacity:hidden?0:1}));
  if(string>=4)surface.append(el('line',{x1:nut+1,y1:y,x2:width-9,y2:y,stroke:'#403d34','stroke-width':thickness*.6,'stroke-dasharray':'.5 2',opacity:hidden?0:.3}));
  if(!shifted)surface.append(el('image',{'data-neck-tuner':string,href:'/guitar-art/tuner.webp',x:postX-postRadius*1.5,y:y-postRadius*1.5,width:postRadius*3,height:postRadius*3,preserveAspectRatio:'xMidYMid meet'}));
  surface.append(el('circle',{cx:labelX,cy:y,r:labelRadius,fill:'#d7d8d3',stroke:'#969b99','stroke-width':.5}),el('text',{'data-neck-label':string,x:labelX,y,'dominant-baseline':'central','text-anchor':'middle',fill:'#263039','font-size':Math.min(12,labelRadius*1.5),'font-weight':600},['e','B','G','D','A','E'][string-1]));
 }
 svg.append(defs,surface);svg.dataset.neckPanning=String(!!pan);svg.dataset.neckFirst=first;svg.dataset.neckLast=first+count-1;views.set(host,{svg,first,defs,surface,pan,frame:null});return {step,nut,postX};
}
// Pan the instrument, leaving the playback line and surrounding UI fixed.
function finish(svg,host=svg){
 const state=views.get(host);if(!state||state.svg!==svg)return;const pan=state.pan;if(!pan)return;
 const outgoing=el('g',{'data-neck-outgoing':'','pointer-events':'none'});outgoing.append(pan.defs.cloneNode(true),pan.old.cloneNode(true));svg.insertBefore(outgoing,state.surface);const notes=svg.querySelector('[data-guitar-notes]');
 function paint(){const t=Math.min(1,Math.max(0,(performance.now()-pan.start)/pan.duration)),ease=1-Math.pow(1-t,3);state.surface.setAttribute('transform',`translate(${-pan.direction*pan.distance*(1-ease)} 0)`);state.surface.setAttribute('opacity',ease);outgoing.setAttribute('transform',`translate(${pan.direction*pan.distance*ease} 0)`);outgoing.setAttribute('opacity',1-ease);if(notes)notes.setAttribute('opacity',Math.max(0,(t-.25)/.75));svg.dataset.neckPanning=String(t<1);if(t===1){outgoing.remove();state.surface.removeAttribute('transform');state.surface.removeAttribute('opacity');notes?.removeAttribute('opacity');state.pan=null;}return t<1;}
 function frame(){state.frame=null;if(views.get(host)!==state||!svg.isConnected)return;if(paint())state.frame=requestAnimationFrame(frame);}
 if(paint())state.frame=requestAnimationFrame(frame);
}
function pause(host){const state=views.get(host);if(!state)return;if(state.frame)cancelAnimationFrame(state.frame);state.frame=null;state.pan=null;state.svg.querySelector('[data-neck-outgoing]')?.remove();state.surface.removeAttribute('transform');state.surface.removeAttribute('opacity');state.svg.querySelector('[data-guitar-notes]')?.removeAttribute('opacity');state.svg.dataset.neckPanning='false';}
window.GuitarNeckSurface={draw,finish,pause};
})();
