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
