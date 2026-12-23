const GuitarLab=(()=>{
  const queue=[];
  let channel;
  window.addEventListener('message',event=>{
    if(channel || event.data!=='ready' || !event.ports[0] || event.source)return;
    channel=event.ports[0];
    queue.splice(0).forEach(msg=>channel.postMessage(msg));
  });
  return {send:msg=>channel?channel.postMessage(msg):queue.push(msg)};
})();
// Compatibility with the message contract used by the shared mobile screens.
window.webkit = {messageHandlers:{
  songs:{postMessage:msg=>GuitarLab.send(msg)},
  guitarMic:{postMessage:value=>GuitarLab.send(JSON.stringify({action:'mic',value:Number(value)}))}
}};
window.androidBack=()=>{
  const dialog=[...document.querySelectorAll('dialog[open]')].pop();
  if(dialog){dialog.requestClose?dialog.requestClose():dialog.close();return}
  const frame=document.querySelector('#exerciseHost iframe');
  if(frame && frame.getClientRects().length){window.practiceGo?.('/practice.html');return}
  for(const id of ['closeNotes','songBack','metroBack','backToMap','mapBack','menuBack']){
    const button=document.getElementById(id);
    if(button?.getClientRects().length){button.click();return}
  }
  GuitarLab.send('{"action":"background"}');
};
window.androidPause=()=>{window.stopMetro?.();document.dispatchEvent(new Event('visibilitychange'))};
// Keep content:// navigation disabled. Only the selected image enters the editor.
document.addEventListener('click',event=>{
  const id=event.target.id;
  if(id!=='rFile'&&id!=='songPhotoFile')return;
  event.preventDefault();
  GuitarLab.send(JSON.stringify({action:'pickImage',value:id}));
},true);
window.androidImage=(id,bytes)=>{
  const input=document.getElementById(id);
  if(!input?.closest('dialog[open]'))return;
  if(!bytes){
    document.getElementById(id==='rFile'?'rStatus':'photoError').textContent='Choose a readable image under 16 MB and 60 megapixels.';
    return;
  }
  const transfer=new DataTransfer();
  const raw=atob(bytes),data=new Uint8Array(raw.length);
  for(let i=0;i<raw.length;i++)data[i]=raw.charCodeAt(i);
  transfer.items.add(new File([data],'photo',{type:data[0]===137?'image/png':'image/jpeg'}));
  input.files=transfer.files;
  input.dispatchEvent(new Event('change'));
};
