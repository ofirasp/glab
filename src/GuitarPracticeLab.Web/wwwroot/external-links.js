(()=>{
 'use strict';
 if(!['127.0.0.1','localhost','[::1]'].includes(location.hostname)||!/Linux/i.test(navigator.userAgent))return;
 const nativeOpen=window.open.bind(window);
 function external(value){try{const url=new URL(value,location.href);return ['http:','https:'].includes(url.protocol)&&url.origin!==location.origin?url:null;}catch{return null;}}
 const feedback=document.createElement('dialog');feedback.id='externalLinkStatus';feedback.setAttribute('aria-label','External browser');
 feedback.innerHTML='<p role="status"></p><button type="button">Close</button>';
 const style=document.createElement('style');style.textContent='#externalLinkStatus{box-sizing:border-box;max-width:calc(100vw - 28px);width:440px;border:1px solid #547091;border-radius:16px;background:#192639;color:#eef3ff;padding:20px;font:18px/1.45 system-ui}#externalLinkStatus::backdrop{background:#0009}#externalLinkStatus button{min-height:44px;padding:8px 16px;font:inherit;border:1px solid #547091;border-radius:10px;background:#263b53;color:inherit}';
 document.head.append(style);document.body.append(feedback);feedback.querySelector('button').onclick=()=>feedback.close();
 let opening=false;
 async function open(url){
  if(opening)return;opening=true;
  try{
   if(url.username||url.password)throw Error('Use a link without login details in its address.');
   document.querySelectorAll('audio,video').forEach(media=>media.pause());
   if(typeof window.stopTone==='function')window.stopTone();if(typeof window.stopMetro==='function')window.stopMetro();
   document.dispatchEvent(new Event('guitar-open-lesson'));document.dispatchEvent(new Event('guitar-exercise-open'));
   const response=await fetch('/api/lessons/browser/open',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url:url.href}),signal:AbortSignal.timeout(10000)});
   const result=await response.json().catch(()=>({}));if(!response.ok)throw Error(result.message||'Could not open the browser. Restart the Pi and try again.');
  }catch(error){feedback.querySelector('p').textContent=error.message;if(!feedback.open)feedback.showModal();}
  finally{opening=false;}
 }
 document.addEventListener('click',event=>{
  if(event.defaultPrevented||event.button!==0)return;
  const link=event.target.closest?.('a[href]'),url=link&&external(link.href);if(!url)return;
  event.preventDefault();event.stopImmediatePropagation();void open(url);
 },true);
 window.open=function(value,...options){const url=external(value);if(url){void open(url);return null;}return nativeOpen(value,...options);};
})();
