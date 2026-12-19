// Keep the point under the fingers stationary even when a short page is centered.
function pinchPaper(frame,paper,read,resize,finish=()=>{}){
  let start;
  function measure([a,b]){
    return {x:(a.clientX+b.clientX)/2,y:(a.clientY+b.clientY)/2,
      span:Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY)};
  }
  function end(){
    if(!start)return;
    start=null;
    finish();
  }
  frame.addEventListener('touchstart',e=>{
    if(e.touches.length!==2){end();return;}
    const rect=paper.getBoundingClientRect(),p=measure(e.touches);
    if(!rect.width||!rect.height||!p.span)return;
    e.preventDefault();
    start={ratio:read()/p.span,x:(p.x-rect.left)/rect.width,y:(p.y-rect.top)/rect.height};
  },{passive:false});
  frame.addEventListener('touchmove',e=>{
    if(!start||e.touches.length!==2)return;
    e.preventDefault();
    const p=measure(e.touches);
    resize(start.ratio*p.span);
    const rect=paper.getBoundingClientRect();
    frame.scrollLeft+=rect.left+start.x*rect.width-p.x;
    frame.scrollTop+=rect.top+start.y*rect.height-p.y;
  },{passive:false});
  frame.addEventListener('touchend',end);
  frame.addEventListener('touchcancel',end);
  return ()=>!!start;
}
