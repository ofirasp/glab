(()=>{'use strict';
window.RiffPdfView=function({view,canvas,page,image,highlight,zoomOut,zoomIn,fit,zoomLabel,onPick}){
 let zoom=1,pointers=new Map(),gesture=null,moved=false,down=null,centerPending=false;
 function layout(){if(!image.naturalWidth||!view.clientWidth||!view.clientHeight)return;
  const availableWidth=Math.max(1,view.clientWidth-1),availableHeight=Math.max(1,view.clientHeight-1);
  const scale=Math.min(availableWidth/image.naturalWidth,availableHeight/image.naturalHeight)*zoom,w=image.naturalWidth*scale,h=image.naturalHeight*scale;
  page.style.width=w+'px';page.style.height=h+'px';canvas.style.width=Math.max(availableWidth,w)+'px';canvas.style.height=Math.max(availableHeight,h)+'px';if(zoomLabel)zoomLabel.textContent=Math.round(zoom*100)+'%';zoomOut.disabled=zoom<=1;zoomIn.disabled=zoom>=8;
 }

 function change(value,x,y){const old=page.getBoundingClientRect(),box=view.getBoundingClientRect();x??=box.left+box.width/2;y??=box.top+box.height/2;const u=old.width?(x-old.left)/old.width:.5,v=old.height?(y-old.top)/old.height:.5;zoom=Math.max(1,Math.min(8,value));layout();const now=page.getBoundingClientRect();view.scrollLeft+=now.left+u*now.width-x;view.scrollTop+=now.top+v*now.height-y;}
 zoomOut.onclick=()=>change(zoom-.5);zoomIn.onclick=()=>change(zoom+.5);fit.onclick=()=>{zoom=1;layout();view.scrollTo(0,0);};const centerHighlight=()=>{if(!centerPending||!image.complete||!image.naturalWidth||highlight.hidden)return;const rect=highlight.getBoundingClientRect(),box=view.getBoundingClientRect();view.scrollLeft+=rect.left+rect.width/2-box.left-box.width/2;view.scrollTop+=rect.top+rect.height/2-box.top-box.height/2;centerPending=false;};image.onload=()=>{layout();requestAnimationFrame(centerHighlight);};new ResizeObserver(layout).observe(view);
 const state=()=>{const points=[...pointers.values()];if(!points.length)return null;const a=points[0],b=points[1]||a;return{x:(a.x+b.x)/2,y:(a.y+b.y)/2,d:points.length>1?Math.hypot(a.x-b.x,a.y-b.y):0,n:points.length};};
 view.onpointerdown=e=>{if(e.pointerType==='mouse'&&e.button!==0)return;e.preventDefault();pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});gesture=state();if(pointers.size===1){moved=false;down={x:e.clientX,y:e.clientY};}else moved=true;view.setPointerCapture(e.pointerId);};
 view.onpointermove=e=>{if(!pointers.has(e.pointerId))return;e.preventDefault();pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});const next=state(),old=gesture;gesture=next;if(!old||old.n!==next.n)return;if(Math.hypot(e.clientX-(down?.x||0),e.clientY-(down?.y||0))>5)moved=true;
  if(next.n>1&&old.d>0){change(zoom*next.d/old.d,old.x,old.y);view.scrollLeft-=next.x-old.x;view.scrollTop-=next.y-old.y;}else{view.scrollLeft-=next.x-old.x;view.scrollTop-=next.y-old.y;}
 };
 function release(e){if(!pointers.has(e.pointerId))return;if(e.type==='pointerup'&&pointers.size===1&&!moved&&onPick){const box=page.getBoundingClientRect(),x=(e.clientX-box.left)/box.width,y=(e.clientY-box.top)/box.height;if(x>=0&&x<=1&&y>=0&&y<=1)onPick({x,y});}pointers.delete(e.pointerId);gesture=state();}
 for(const type of ['pointerup','pointercancel','lostpointercapture'])view.addEventListener(type,release);
 view.addEventListener('wheel',e=>{if(!e.ctrlKey)return;e.preventDefault();change(zoom*Math.exp(-e.deltaY*.005),e.clientX,e.clientY);},{passive:false});
 return {layout,setSource(src){if(image.getAttribute('src')===src)return;zoom=1;image.src=src;highlight.hidden=true;view.scrollTo(0,0);},mark(spot,center=false){highlight.hidden=!spot;if(!spot)return;Object.assign(highlight.style,{left:spot.x*100+'%',top:spot.y*100+'%',width:spot.width*100+'%',height:spot.height*100+'%'});centerPending=center;if(center)requestAnimationFrame(centerHighlight);},getZoom:()=>zoom};
};
})();
