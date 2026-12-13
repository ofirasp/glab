(()=>{'use strict';
// Preserve browsing position while every matching row stays in one native scroll list.
window.SongLibraryPager=function({list,onRange}){
 let rows=[],query=null,top=0,restore=null,queued=0;
 function update(){
  queued=0;if(!list.clientHeight)return;
  if(restore!==null){list.scrollTop=restore;restore=null;}
  top=list.scrollTop;
  const box=list.getBoundingClientRect(),shown=rows.map((row,index)=>({index,box:row.getBoundingClientRect()})).filter(row=>row.box.bottom>box.top+.5&&row.box.top<box.bottom-.5);
  const start=shown[0]?.index||0,end=shown.length?shown.at(-1).index+1:0;
  list.setAttribute('aria-label',rows.length?`Songs ${start+1}–${end} of ${rows.length}`:'No matching songs');
  onRange?.({start,end,total:rows.length});
 }
 function schedule(){if(!queued)queued=requestAnimationFrame(update);}
 list.addEventListener('scroll',schedule,{passive:true});
 new ResizeObserver(schedule).observe(list);
 return {
  remember(){if(list.clientHeight)top=list.scrollTop;},
  setRows(next,nextQuery){restore=query===nextQuery?top:0;query=nextQuery;rows=next;schedule();},
  layout:schedule
 };
};
})();
