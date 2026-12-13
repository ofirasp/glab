(()=>{
 'use strict';
 // Some Pi displays deliver finger gestures as mouse pointers. Handle both
 // explicitly, and keep a drag's release from activating the underlying row.
 for(const list of document.querySelectorAll('[data-drag-scroll]')){
  list.style.touchAction='none';
  list.style.userSelect='none';
  list.style.webkitUserSelect='none';
  let pointer=null,frame=0,blockClickUntil=0;
  const stop=()=>{cancelAnimationFrame(frame);frame=0;};
  function glide(velocity){
   if(Math.abs(velocity)<.03||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
   let previous=performance.now();
   function tick(now){
    const dt=Math.min(32,now-previous);previous=now;
    const before=list.scrollTop;list.scrollTop+=velocity*dt;
    velocity*=Math.exp(-dt/100);
    if(Math.abs(velocity)>.03&&Math.abs(list.scrollTop-before)>.1)frame=requestAnimationFrame(tick);else frame=0;
   }
   frame=requestAnimationFrame(tick);
  }
  list.addEventListener('pointerdown',event=>{
   if(event.button!==0||!event.isPrimary||event.target.closest('input,textarea,select,[contenteditable="true"],.practice-minute-stepper'))return;
   // Leave the scrollbar itself to the browser.
   const box=list.getBoundingClientRect();
   if(event.clientX>=box.left+list.clientWidth||event.clientY>=box.top+list.clientHeight)return;
   stop();blockClickUntil=0;
   pointer={id:event.pointerId,x:event.clientX,y:event.clientY,top:list.scrollTop,last:list.scrollTop,time:event.timeStamp,velocity:0,dragged:false};
  });
  list.addEventListener('pointermove',event=>{
   if(!pointer||event.pointerId!==pointer.id)return;
   const dy=event.clientY-pointer.y;
   if(!pointer.dragged){
    if(Math.abs(dy)<7||Math.abs(dy)<Math.abs(event.clientX-pointer.x))return;
    pointer.dragged=true;list.setPointerCapture(event.pointerId);
   }
   event.preventDefault();
   list.scrollTop=pointer.top-dy;
   const dt=Math.max(1,event.timeStamp-pointer.time);
   pointer.velocity=.5*pointer.velocity+.5*Math.max(-1.2,Math.min(1.2,(list.scrollTop-pointer.last)/dt));
   pointer.last=list.scrollTop;pointer.time=event.timeStamp;
  },{passive:false});
  function finish(event,cancelled){
   if(!pointer||event.pointerId!==pointer.id)return;
   const done=pointer;pointer=null;
   if(done.dragged){
    blockClickUntil=performance.now()+500;
    if(event.cancelable)event.preventDefault();
    if(!cancelled&&event.timeStamp-done.time<100)glide(done.velocity);
   }
   if(list.hasPointerCapture(event.pointerId))list.releasePointerCapture(event.pointerId);
  }
  list.addEventListener('pointerup',event=>finish(event,false));
  list.addEventListener('pointercancel',event=>finish(event,true));
  // Touch buttons initially capture the pointer themselves. Their capture-loss
  // event bubbles here when we take over a drag; it must not end our gesture.
  list.addEventListener('lostpointercapture',event=>{if(event.target===list)finish(event,true);});
  list.addEventListener('click',event=>{
   if(event.detail!==0&&performance.now()<blockClickUntil){event.preventDefault();event.stopImmediatePropagation();}
  },true);
  list.addEventListener('dragstart',event=>event.preventDefault());
  list.addEventListener('wheel',stop,{passive:true});
  list.addEventListener('keydown',stop);
  document.addEventListener('visibilitychange',()=>{if(document.hidden){stop();pointer=null;}});
 }
})();
