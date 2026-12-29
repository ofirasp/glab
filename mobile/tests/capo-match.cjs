const assert = require('node:assert/strict');

module.exports = async function checkCapo(browser,url){
  const page=await browser.newPage({offline:true});
  try{
    await page.addInitScript(()=>{
      window.shifts=[];
      window.webkit={messageHandlers:{songs:{postMessage(message){
        const {action,value}=JSON.parse(message);
        if(action==='match'&&value)shifts.push(value.shift);
      }}}};
    });
    await page.addInitScript(()=>localStorage.setItem('guitar.firstMinute','done'));
    await page.goto(url);
    const result=await page.evaluate(()=>{
      const send=(type,data)=>songEvent({type,data});
      const click=id=>document.getElementById(id).click();
      const changes=[{time:0,name:'G'},{time:3,name:'C'},{time:6,name:'D'}];
      const song={id:'capo-test',title:'Test',audioFile:'test.mp3',chordAnalysis:{shift:5,changes}};
      click('songsTab');
      send('song',song);
      click('chordMatch');
      click('chordMatch');
      function setCapo(fret){
        const selector=document.getElementById('songCapo');
        selector.value=String(fret);
        selector.dispatchEvent(new Event('change'));
      }
      setCapo(12);
      click('chordMatch');
      click('chordMatch');
      setCapo(2);
      click('songBack');
      const state={active:true,index:0,deadline:1,plan:{steps:[{kind:'match',seconds:60}]}};
      Object.assign(GuitarRoutineSession,{read:()=>state,inExercise:()=>true,save:()=>true});
      document.body.classList.add('routine-songs');
      send('song',song);
      const sheet={key:'main',analysis:{shift:-3,changes},cues:[]};
      send('sheet',sheet);
      send('clock',{playing:true,t:1});
      send('heard','G');
      send('clock',{playing:true,t:4});
      send('clock',{playing:true,t:7});
      send('heard','C');
      const score=PracticeScore.rows(state)[0].value;
      send('clock',{playing:false,t:7});
      setCapo(0);
      send('sheet',sheet);
      return {shifts,score};
    });
    assert.deepEqual(result,{shifts:[5,12,2,-3],score:33});
  }finally{await page.close();}
};
