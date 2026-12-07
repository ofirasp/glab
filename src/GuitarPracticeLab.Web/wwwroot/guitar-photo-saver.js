(() => {
  'use strict';
  const photos = ['acoustic-amber','electric-seafoam','hollow-cherry','electric-blue'].map(name=>`/guitar-backgrounds/${name}.jpg`);
  function create(shield) {
    const layers=[0,1].map(()=>{const layer=document.createElement('div');layer.className='saver-photo';layer.setAttribute('aria-hidden','true');shield.prepend(layer);return layer;});
    let timer=null,index=-1,visible=1,generation=0;
    async function advance(token) {
      for(let attempt=0;attempt<photos.length;attempt++){
        index=(index+1)%photos.length;const url=photos[index],image=new Image();image.src=url;
        try{await image.decode();}catch{if(token!==generation||timer===null)return;continue;}
        if(token!==generation||timer===null)return;
        const next=1-visible;layers[next].style.backgroundImage=`url("${url}")`;
        layers[next].classList.add('visible');layers[visible].classList.remove('visible');visible=next;shield.dataset.photo=url;return;
      }
    }
    return {
      start(){if(timer!==null)return;const token=++generation;timer=setInterval(()=>void advance(token),25000);void advance(token);},
      stop(){if(timer!==null)clearInterval(timer);timer=null;generation++;}
    };
  }
  window.GuitarPhotoSaver={create,photos};
})();
