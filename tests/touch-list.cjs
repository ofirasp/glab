// Exercise Chromium's real touch scrolling rather than assigning scrollTop.
exports.swipeList=async function(page,selector,direction='down'){
 const box=await page.locator(selector).boundingBox();
 const session=await page.context().newCDPSession(page),x=box.x+box.width*.55;
 const start=box.y+box.height*(direction==='down'?.82:.18),end=box.y+box.height*(direction==='down'?.18:.82);
 try{
  await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y:start}]});
  for(let i=1;i<=10;i++){
   await session.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:start+(end-start)*i/10}]});
   await page.waitForTimeout(20);
  }
  await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await page.waitForTimeout(200);
  await page.waitForFunction(selector=>{
   const list=document.querySelector(selector),now=performance.now(),last=window.__touchScrollRest;
   if(!last||last.selector!==selector||Math.abs(last.top-list.scrollTop)>.1){window.__touchScrollRest={selector,top:list.scrollTop,at:now};return false;}
   return now-last.at>120;
  },selector,{timeout:3000});
 }finally{await session.detach();}
};

exports.dragList=async function(page,selector,startSelector){
 const box=await page.locator(selector).boundingBox();
 const start=startSelector?await page.locator(startSelector).boundingBox():null;
 const x=start?start.x+start.width/2:box.x+box.width*.55;
 const y=start?start.y+start.height/2:box.y+box.height*.82;
 await page.mouse.move(x,y);await page.mouse.down();
 await page.mouse.move(x,y-Math.min(150,box.height*.6),{steps:12});
 await page.mouse.up();await page.waitForTimeout(650);
};
