(()=>{'use strict';
 const svg=document.getElementById('tunerNeck'),buttons=document.getElementById('strings'),host=svg?.parentElement;
 if(!svg||!buttons||!window.GuitarNeckSurface)return;
 const ns='http://www.w3.org/2000/svg';let geometry='',width=0,nut=0,postX=0,feedback;
 function refresh(){
  const size=Math.round(host.clientWidth);if(!size||!host.clientHeight)return;
  if(geometry!==String(size)){
   width=size;const head=width<420?72:104;nut=head+20;
   svg.replaceChildren();svg.setAttribute('viewBox',`0 0 ${width} 255`);
   ({postX}=GuitarNeckSurface.draw(svg,{width,top:51,gap:32,head,nut,count:5,first:1,animate:false}));
   feedback=document.createElementNS(ns,'g');feedback.setAttribute('data-tuner-feedback','');svg.append(feedback);geometry=String(size);
  }
  feedback.replaceChildren();
  // Keep detector indices low-to-high; only their visual positions are reversed.
  [...buttons.children].forEach((button,index)=>{
   const string=6-index,y=51+(string-1)*32,x=nut+(width-nut-12)/10;
   button.style.setProperty('--string-height',`${Math.min(32,host.clientHeight*32/255-2)}px`);
   button.style.setProperty('--string-x',`${x/width*100}%`);button.style.setProperty('--string-y',`${y/255*100}%`);
   button.dataset.string=string;button.setAttribute('aria-label',`String ${string}, ${button.textContent}${button.title?', '+button.title:''}`);
   button.setAttribute('aria-pressed',String(button.classList.contains('active')));
   const label=svg.querySelector(`[data-neck-label="${string}"]`);if(label)label.textContent=button.textContent.replace(/\d/g,'');
   const inTune=button.classList.contains('string-in-tune'),out=button.classList.contains('string-out-of-tune'),heard=button.classList.contains('heard'),active=button.classList.contains('active');
   if(!inTune&&!out&&!heard&&!active)return;
   const line=document.createElementNS(ns,'line');line.setAttribute('data-tuner-string',string);line.setAttribute('x1',postX);line.setAttribute('x2',width-9);line.setAttribute('y1',y);line.setAttribute('y2',y);line.setAttribute('stroke',inTune?'#8af0b4':out?'#ffac5d':'#ffcf78');line.setAttribute('stroke-width',heard?3:2);line.setAttribute('opacity',heard||inTune?'.85':'.5');feedback.append(line);
  });
 }
 new ResizeObserver(refresh).observe(host);
 new MutationObserver(refresh).observe(buttons,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['class','title']});
 document.addEventListener('guitar-page-change',refresh);refresh();
})();
