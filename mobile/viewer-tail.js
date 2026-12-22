// Bundled inside the Pi chord viewer by pack-practice.py.
let sheetHits=[],pageHits=[];
el('chordTuning').options[0].textContent='Standard';
function setSheet(id,hits,changes,raw){
  if(identity!==id){
    identity=id;
    readSettings();
    el('chordLookup').value='';
  }
  sheetHits=hits;
  pageHits=PdfChordAlignment.positions(raw||[]);
  index=[{chords:hits.length||pageHits.length?[...hits,...pageHits]:changes}];
  list();
  if(!hits.length&&!pageHits.length&&changes.length)el('chordScanStatus').textContent='Chords from the song timeline. PDF locations unavailable.';
}
for(const id of ['chordsDialog','chordDialog','alternateChordDialog']){
  const dialog=el(id);
  dialog.classList.add('songShapes');
  dialog.querySelector('[data-close]').onclick=()=>dialog.close();
}
// Coordinates refer to the full continuous sheet. Read its current rectangle
// on each tap so zoom, rotation, scrolling and page heights are accounted for.
function tapMap(image,page){
  const canvas=el('sheetCanvas');
  const raw=pageHits.filter(hit=>hit.page===page);
  return {hits:raw.length?raw:sheetHits,r:(raw.length?image:canvas).getBoundingClientRect()};
}
function visibleChord(){
  const view=el('sheetScroll').getBoundingClientRect();
  if(!view.height)return;
  const handle=el('extra').getBoundingClientRect();
  const images=el('sheetCanvas').querySelectorAll('img');
  for(const [i,image] of images.entries()){
    const page=image.getBoundingClientRect();
    if(!image.naturalWidth||page.bottom<=view.top||page.top>=view.bottom)continue;
    const {hits,r}=tapMap(image,i+1);
    for(const hit of hits){
      const box=new DOMRect(r.left+hit.x*r.width,r.top+hit.y*r.height,hit.width*r.width,hit.height*r.height);
      if(box.left<view.left||box.right>view.right||box.top<Math.max(page.top,view.top)||box.bottom>Math.min(page.bottom,view.bottom))continue;
      if(box.top<handle.bottom&&box.left<handle.right&&box.right>handle.left)continue;
      return box;
    }
  }
}
el('sheetCanvas').addEventListener('click',event=>{
  const image=event.target.closest('img');
  if(!image)return;
  const {hits,r}=tapMap(image,Array.from(event.currentTarget.querySelectorAll('img')).indexOf(image)+1);
  const x=event.clientX-r.left,y=event.clientY-r.top;
  let best,score=Infinity;
  for(const hit of hits){
    const w=hit.width*r.width,h=hit.height*r.height;
    const dx=Math.abs(x-hit.x*r.width-w/2),dy=Math.abs(y-hit.y*r.height-h/2);
    if(dx>w/2+9||dy>h/2+7)continue;
    const d=Math.hypot(Math.max(0,dx-w/2),Math.max(0,dy-h/2));
    if(d<score){score=d;best=hit;}
  }
  if(best)showChord(best.name);
});
window.GuitarChordViewer={setSheet,alternate,visibleChord};
