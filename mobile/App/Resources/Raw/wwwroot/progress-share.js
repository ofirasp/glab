// Render the preview and the exported image from the same aggregate-only snapshot.
window.progressCards=(()=>{
 const t=s=>window.GuitarI18n?.text(s)??s;
 const el=(parent,tag,label='',cls='')=>{
  const node=document.createElement(tag);node.textContent=t(label);node.className=cls;
  if(tag==='button')node.type='button';
  parent.append(node);return node;
 };
 function mount(title,open){
  const b=el(title.parentNode,'button','','pg-export');
  b.setAttribute('aria-label',t('Share progress'));
  b.innerHTML='<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V2m-5 5 5-5 5 5M5 10H3v11h18V10h-2"/></svg>';
  b.onclick=open;
 }
 const modes={overview:'My Progress',week:'Weekly summary',badge:'My milestones',report:'Teacher report'};
 const mint='#91efd4',gold='#ffda83',white='#f4f9ff',soft='#b6cde1';
 async function image(src){
  if(!src)return;
  const im=new Image();im.src=src;
  try{await im.decode();return im;}catch{return null;}
 }
 function draw(canvas,d,mode,badge,art,logo){
  const c=canvas.getContext('2d'),rtl=document.documentElement.dir==='rtl'||document.documentElement.lang==='he';
  const x=v=>rtl?1080-v:v;
  function rect(a,b,w,h,color,r=20){
   c.fillStyle=color;c.beginPath();c.roundRect(a,b,w,h,r);c.fill();
  }
  function text(str,a,b,size,color=white,width=912,align='center',weight=700){
   c.font=weight+' '+size+'px system-ui, sans-serif';c.fillStyle=color;c.textAlign=align;
   const numeric=/^[0-9 →/]+$/.test(String(str));
   c.direction=rtl&&!numeric?'rtl':'ltr';
   if(numeric&&rtl)c.textAlign=align==='start'?'right':align==='end'?'left':align;
   c.fillText(String(str),a,b,width);
  }
  rect(0,0,1080,1920,'#102943',0);
  if(art){
   const scale=Math.max(1080/art.width,1920/art.height);
   c.drawImage(art,(1080-art.width*scale)/2,0,art.width*scale,art.height*scale);
  }
  const shade=c.createLinearGradient(0,0,0,1920);
  shade.addColorStop(0,'#08172888');shade.addColorStop(.45,'#071a2dee');shade.addColorStop(1,'#081728d9');
  rect(0,0,1080,1920,shade,0);
  if(logo)c.drawImage(logo,350,133,100,100);
  c.direction='ltr';c.font='800 58px system-ui';c.fillStyle=white;c.textAlign='center';c.fillText('Guitar Lab',logo?615:540,204);
  const week=mode==='week',report=mode==='report',award=mode==='badge';
  const period=d.days.slice(week?-7:0);
  const minutes=Math.round(period.reduce((n,r)=>n+(r.seconds||0),0)/60);
  const stats=items=>items.forEach(([k,v],i)=>{
   const a=x(214+i*326);
   rect(a-149,586,298,184,'#20415be6',32);
   text(v,a,671,65,mint,253);text(t(k),a,729,36,soft,256);
  });
  text(t(modes[mode]),540,359,82,white,930,'center',850);
  text(t(week?'Last 7 days':report?'Last 30 days':d.level),540,463,54,gold);
  if(award){
   const glow=c.createRadialGradient(540,894,20,540,894,480);
   glow.addColorStop(0,'#ffc65460');glow.addColorStop(1,'#ffbc4100');rect(0,410,1080,970,glow);
   for(let i=0;i<24;i++){
    const rad=i*Math.PI/12;rect(532+327*Math.sin(rad),885+327*Math.cos(rad),16,16,i%2?gold:mint);
   }
   for(const [r,col] of [[268,gold],[248,'#172f48'],[223,'#b8853b'],[215,'#14283e']]){
    c.beginPath();c.arc(540,894,r,0,2*Math.PI);c.fillStyle=col;c.fill();
   }
   c.beginPath();
   for(let i=0;i<10;i++){const r=i%2?73:162;c.lineTo(540+r*Math.sin(i*Math.PI/5),894-r*Math.cos(i*Math.PI/5));}
   c.fillStyle=gold;c.fill();
   text(t(d.milestones[badge]),540,1390,89,gold);text(d.xp+' XP',540,1510,62,mint);
  }else{
   if(week||report)stats([['Practice (min)',minutes],['Active days',period.filter(r=>r.active).length],['XP earned',period.reduce((n,r)=>n+(r.xp||0),0)]]);
   else stats([['XP',d.xp],['Streak (days)',d.streak],['Badges earned',Object.keys(d.milestones).length-1]]);
   rect(66,829,948,810,'#10253df5',42);
   text(t(week||report?'First to last score':'Playing score'),week||report?540:x(120),933,47,gold,week||report?838:550,week||report?'center':'start');
   if(!week&&!report)text(d.overall===null?'—':d.overall+' / 100',x(958),933,54,gold,283,'end');
   d.rows.forEach(({id,name,value},i)=>{
    const y=1048+i*130;
    text(t(name),x(120),y,41,white,570,'start',600);
    if(week||report){
     const points=period.map(r=>r.skills?.[id]).filter(Number.isFinite);
     const label=points.length>1?points[0]+' → '+points.at(-1):points[0]??'—';
     text(label,x(958),y,43,mint,244,'end');
     rect(120,y+35,840,3,'#304c64');
     if(report||points.length>1){
      c.beginPath();c.strokeStyle=mint;c.lineWidth=6;c.lineJoin='round';
      period.forEach((r,j)=>{
       const val=r.skills?.[id];if(!Number.isFinite(val))return;
       const a=128+824*j/(period.length-1),b=y+83-val*.67;
       c.lineTo(a,b);rectDot(a,b);
      });
      c.stroke();
     }
    }else{
     text(value??'—',x(958),y,47,mint,155,'end');
     rect(120,y+29,840,18,'#35526c',9);
     if(value)rect(rtl?960-8.4*value:120,y+29,8.4*value,18,mint,9);
    }
   });
  }
  if(mode==='overview'){
   const mins=Math.round(d.days.slice(-7).reduce((sum,r)=>sum+(r.seconds||0),0)/60);
   text(t('Minutes in the last 7 days')+' · '+mins,540,1718,39,mint);
  }
  function rectDot(a,b){c.fillStyle=gold;c.fillRect(a-5,b-5,10,10);}
  if(mode!=='overview')rect(460,1701,160,5,mint);
  text(t('Practice smarter with Guitar Lab'),540,1788,41,soft,935);
 }
 // Android runs its own approval dialog in FamilySafety before handing off the image.
 function approve(send){
  if(window.androidBack)return send();
  const box=el(document.body,'dialog','','pg-consent');
  el(box,'h2','Online safety');
  el(box,'p','Keep personal details private. Only share with people you trust. Children should ask a parent or guardian to review this action.');
  const note=el(box,'label','Enter your birth date as 8 digits (YYYYMMDD). Hyphens are added automatically. Checked only on this device and never stored.');
  const date=el(note,'input');date.inputMode='numeric';date.dir='ltr';date.autocomplete='off';date.placeholder='YYYY-MM-DD';
  date.oninput=()=>{date.value=date.value.replace(/\D/g,'').slice(0,8).replace(/^(\d{4})(\d{1,2})(\d{0,2})$/,(_,y,m,d)=>y+'-'+m+(d?'-'+d:''));};
  const error=el(box,'p');error.setAttribute('role','alert');
  el(box,'button','Cancel').onclick=()=>box.close();
  el(box,'button','Continue').onclick=()=>{
   const [y,m,d]=date.value.split('-').map(Number),born=new Date(y,m-1,d),now=new Date();
   if(date.value.length!==10||born.getFullYear()!==y||born.getMonth()!==m-1||born.getDate()!==d){
    error.textContent=t('Enter 8 digits for a valid date (YYYYMMDD).');return;
   }
   const age=now.getFullYear()-y-Number(now.getMonth()<m-1||(now.getMonth()===m-1&&now.getDate()<d));
   date.value='';
   if(age<18||age>120){error.textContent=t('Ask a parent or guardian to approve this action.');return;}
   box.close();send();
  };
  box.onclose=()=>{date.value='';box.remove();};box.showModal();
 }
 function open(d,initial){
  const box=el(document.body,'dialog','','pg-cards');
  const header=el(box,'header');el(header,'h2','Share progress');
  const close=el(header,'button','×');close.setAttribute('aria-label',t('Close'));close.onclick=()=>box.close();
  const options=el(box,'select');options.setAttribute('aria-label',t('Share progress'));
  for(const [id,label] of Object.entries(modes))el(options,'option',label).value=id;
  options.lastChild.textContent+=' · Pro';
  const milestones=el(box,'select');milestones.setAttribute('aria-label',t('My milestones'));
  for(const [id,label] of Object.entries(d.milestones))el(milestones,'option',id==='level'?d.level:label).value=id;
  if(initial){options.value='badge';milestones.value=initial;}
  const canvas=el(box,'canvas');canvas.width=1080;canvas.height=1920;
  const hint=el(box,'small','Only this card and the Guitar Lab link will be shared.');
  hint.setAttribute('role','status');
  const share=el(box,'button','Share','pg-send');
  let art,logo,mode=options.value;
  function paint(){
   mode=options.value;
   if(mode==='report'&&!window.hasPro?.()){
    box.close();window.practiceAccess.restrict('progress',()=>open(d));return;
   }
   milestones.hidden=mode!=='badge';
   canvas.setAttribute('aria-label',t(modes[mode]));
   draw(canvas,d,mode,milestones.value,art,logo);
  }
  options.onchange=milestones.onchange=paint;
  box.showModal();paint();
  Promise.all([image('guitar-backgrounds/electric-blue.jpg'),image(window.scoreLogo)]).then(images=>{
   if(box.open){[art,logo]=images;paint();}
  });
  const done=ok=>{
   share.disabled=false;
   if(!ok)hint.textContent=t('Could not share progress. Try again.');
   if(window.scoreShareDone===done)window.scoreShareDone=previous;
  };
  const previous=window.scoreShareDone;
  share.onclick=()=>approve(()=>{
   if(!box.open)return;
   if(mode==='report'&&!window.hasPro?.()){paint();return;}
   share.disabled=true;window.scoreShareDone=done;
   try{
    let png;
    try{png=canvas.toDataURL('image/png').split(',')[1];}catch{}
    if(!png||png.length>4000000){
     canvas.width=1080;art=null;logo=null;paint();png=canvas.toDataURL('image/png').split(',')[1];
    }
    if(!png||!window.webkit?.messageHandlers?.songs)throw Error();
    window.routineNative('scoreShare',{png,progress:true});
   }catch{done(false);}
  });
  box.onclose=()=>{done(true);canvas.width=1;box.remove();};
 }
 return {open,mount};
})();
