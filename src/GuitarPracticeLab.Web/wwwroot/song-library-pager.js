(()=>{'use strict';
window.SongLibraryPager=function({list,up,down,onRange}){
 let rows=[],pages=[],page=0,anchor=null,query=null,queued=0;
 function show(){
  const range=pages[page]||{start:0,end:0};rows.forEach((row,index)=>{row.hidden=index<range.start||index>=range.end;});
  anchor=rows[range.start]?.dataset.songId||null;list.scrollTop=0;up.disabled=page===0;down.disabled=!pages.length||page===pages.length-1;
  list.setAttribute('aria-label',rows.length?`Songs ${range.start+1}–${range.end} of ${rows.length}`:'No matching songs');onRange?.({...range,total:rows.length});
 }
 function layout(){
  queued=0;if(!list.clientWidth||!list.clientHeight)return;
  const wanted=Math.max(0,rows.findIndex(row=>row.dataset.songId===anchor)),gap=parseFloat(getComputedStyle(list).rowGap)||0,height=list.clientHeight;
  // Measure complete rows at the current width, including wrapped titles.
  rows.forEach(row=>row.hidden=false);const heights=rows.map(row=>row.getBoundingClientRect().height);pages=[];
  for(let start=0;start<rows.length;){let end=start,used=0;while(end<rows.length){const next=used+(end>start?gap:0)+heights[end];if(end>start&&next>height+.5)break;used=next;end++;}pages.push({start,end});start=end;}
  page=Math.max(0,pages.findIndex(range=>wanted>=range.start&&wanted<range.end));show();
 }
 function schedule(){if(!queued)queued=requestAnimationFrame(layout);}
 function move(delta){if(page+delta<0||page+delta>=pages.length)return;page+=delta;show();}
 up.onclick=()=>move(-1);down.onclick=()=>move(1);
 list.addEventListener('keydown',event=>{if(event.key==='PageDown'||event.key==='PageUp'){event.preventDefault();move(event.key==='PageDown'?1:-1);}});
 new ResizeObserver(schedule).observe(list);
 return {setRows(next,nextQuery){if(query!==nextQuery){anchor=null;page=0;}query=nextQuery;rows=next;schedule();},layout:schedule};
};
})();
