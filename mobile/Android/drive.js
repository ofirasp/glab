// Injected inside the Android songs controller. Only a user tap starts authorization.
let driveLinked=false;
el('cloudDrive').onclick=()=>{
  if(syncing){el('cloudStatus').textContent='Wait for sync to finish and try again.';return;}
  cloudBusy(true);
  el('cloudStatus').textContent='Connecting to Google Drive…';
  busy(true);
  send('driveConnect',edits.packet());
};
el('driveDisconnect').onclick=()=>{
  if(syncing||!confirm('Switch to the local library? Your synced songs will stay in Google Drive and appear again when you reconnect.'))return;
  cloudBusy(true);busy(true);send('driveDisconnect');
};
function fileProgress(loading,message){
  const label=el('fileProgress');
  label.textContent=loading?'Opening selected files…':message;
  label.hidden=!label.textContent;
  for(const id of ['addPhone','linkedImport','addClose'])el(id).disabled=loading;
}
function driveState(data){
  driveLinked=!!data.drive;
  el('cloudDrive').textContent=driveLinked?'Reconnect Google Drive':'Connect Google Drive';
  el('driveDisconnect').hidden=!driveLinked;
}
