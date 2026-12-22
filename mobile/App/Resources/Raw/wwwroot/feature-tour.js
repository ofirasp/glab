// One modal spotlight for the main document and the embedded routine list.
window.featureTour=(()=>{
  const el=id=>document.getElementById(id);
  const tour=el('featureTour'),card=el('tourCard'),spot=el('tourSpot');
  let config,steps,stepIndex;
  const layout=new ResizeObserver(placeTip);
  function placeTip(){
    if(!tour.open)return;
    const target=config.rect(steps[stepIndex][0]);
    if(!target){
      steps.splice(stepIndex,1);
      if(stepIndex<steps.length)showTip();
      else tour.close();
      return;
    }
    const bounds=tour.getBoundingClientRect();
    const above=target.top-bounds.top>bounds.bottom-target.bottom;
    const center=target.left+target.width/2;
    Object.assign(spot.style,{left:target.left-3+'px',top:target.top-3+'px',
      width:target.width+6+'px',height:target.height+6+'px'});
    card.style.maxWidth=bounds.width-24+'px';
    card.style.maxHeight=(above?target.top-bounds.top:bounds.bottom-target.bottom)-32+'px';
    const left=Math.max(bounds.left+12,Math.min(center-card.offsetWidth/2,bounds.right-card.offsetWidth-12));
    card.style.left=left+'px';
    card.style.top=(above?target.top-card.offsetHeight-20:target.bottom+20)+'px';
    card.classList.toggle('above',above);
    card.style.setProperty('--pointer',Math.max(20,Math.min(center-left,card.offsetWidth-20))+'px');
  }
  function showTip(){
    const [,title,text]=steps[stepIndex];
    el('tourStep').textContent=config.title+'  ·  '+(stepIndex+1)+' / '+steps.length;
    el('tourTitle').textContent=title;
    el('tourText').textContent=text;
    const last=stepIndex===steps.length-1;
    el('tourNext').textContent=last?'Done':'Next';
    el('tourSkip').hidden=last;
    if(!tour.open)tour.showModal();
    card.firstElementChild.scrollTop=0;
    placeTip();
  }
  function start(options){
    if(tour.open||!options.steps.length||document.querySelector('dialog[open]'))return;
    config=options;
    steps=options.steps.slice();
    stepIndex=0;
    layout.disconnect();
    for(const node of options.observe||[])layout.observe(node);
    showTip();
  }
  function advance(skip){
    config.visit(steps[stepIndex][0],skip||stepIndex===steps.length-1,skip);
    if(skip||++stepIndex===steps.length)tour.close();
    else showTip();
  }
  el('tourNext').onclick=()=>advance(false);
  el('tourSkip').onclick=()=>advance(true);
  tour.oncancel=e=>{e.preventDefault();advance(true)};
  tour.onclose=()=>{if(!tour.open){layout.disconnect();config=steps=null}};
  window.addEventListener('resize',placeTip);
  document.addEventListener('scroll',placeTip,true);
  return {start,close:()=>tour.close(),placeTip};
})();
