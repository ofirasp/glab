(()=>{'use strict';let key='',lines=[],pdfLines=[],loading=0,lastTime=0,lastTimeline=null,timelineRevision=0,view={};
function paint(){
 const wordLine=lines.find(l=>l.wordAligned&&lastTime>=l.start&&lastTime<l.end);
 const timed=wordLine||lines.find(l=>lastTime>=l.start&&lastTime<l.end);
 const nextTimed=lines.find(l=>l.start>Math.max(lastTime,timed?.start??lastTime)&&!(timed&&l.text===timed.text&&l.start<=timed.end+.5));
 let printed=null;
 if(view.position?.key)printed=pdfLines.find(l=>l.key===view.position.key);
 else if(!view.autoActive&&view.point){printed=pdfLines.find(l=>l.page===view.point.page&&l.y>=view.point.y-.005);}
 // Keep the pair on one PDF position. A sparse word cue's next anchor can
 // be several printed lines ahead and must not replace the next PDF row.
 const usePdf=!!printed||view.autoActive&&pdfLines.length>0;
 const currentText=usePdf?printed?.text||'':timed?.text||'';
 const nextText=usePdf?printed?.nextText||'':nextTimed?.text||'';
 for(const [id,text]of [['stageFocusLyrics',currentText],['stageNextLyrics',nextText]]){const element=document.getElementById(id);if(element){element.textContent=text;element.title=text;element.dir=/[א-ת]/.test(text)?'rtl':'ltr';element.dataset&&(element.dataset.lyricSource=usePdf?'pdf-position':wordLine?'word-timing':'pdf-timeline');}}
}
function show(time,song,options={}){
 lastTime=time;view=options;const pdf=options.pdf||song,analysis=options.analysis||song?.chordAnalysis;
 if(analysis?.changes!==lastTimeline){lastTimeline=analysis?.changes;timelineRevision++;}
 const next=pdf?`${pdf.id}:${pdf.variant||''}:${song?.audioVersion}:${pdf.pdfVersion}:${pdf.updated}:${timelineRevision}`:'';
 if(key!==next){key=next;lines=[];pdfLines=[];paint();const ticket=++loading;
  if(pdf){
   const query=pdf.variant?'?variant='+encodeURIComponent(pdf.variant):'';
   void request(`/${pdf.id}/focus-lyrics${query}`,{cache:'no-store'}).then(value=>{if(ticket!==loading)return;lines=Array.isArray(value)?value.filter(l=>l&&Number.isFinite(l.start)&&Number.isFinite(l.end)&&typeof l.text==='string').sort((a,b)=>a.start-b.start):[];paint();}).catch(()=>{});
   void request(`/${pdf.id}/pdf-lyrics${query}`,{cache:'no-store'}).then(value=>{if(ticket!==loading)return;pdfLines=Array.isArray(value)?value.filter(l=>l&&typeof l.key==='string'&&Number.isInteger(l.page)&&Number.isFinite(l.y)).sort((a,b)=>a.page-b.page||a.y-b.y||a.x-b.x):[];paint();}).catch(()=>{});
  }
 }
 paint();
}
window.ChordFocusLyrics={show};
})();
