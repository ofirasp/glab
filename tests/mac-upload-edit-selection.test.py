"""Actual Mac event handling keeps upload acknowledgements out of Edit state."""
import subprocess,tempfile
from pathlib import Path
root=Path(__file__).resolve().parents[1]/'tools/mac-song-studio'
with tempfile.TemporaryDirectory(prefix='glab-edit-selection-') as temporary:
 folder=Path(temporary);source=(root/'main.swift').read_text()
 declaration='final class App:NSObject,NSApplicationDelegate,NSTextFieldDelegate,NSWindowDelegate,NSTableViewDataSource,NSTableViewDelegate {'
 assert declaration in source;source=source.replace(declaration,declaration+'\n var auditRefreshCount=0')
 # Spy on requested refreshes without launching a worker or touching any Pi.
 needle=' func runAction(_ requested:String){';assert needle in source;source=source.replace(needle,needle+'if requested=="list"{auditRefreshCount+=1;return};')
 # Test the actual dirty-check branch without showing a blocking alert.
 needle='return alert.runModal() == .alertSecondButtonReturn';assert needle in source;source=source.replace(needle,'return false')
 boot=source.index('let application=NSApplication.shared;')
 source=source[:boot]+r'''
let application=NSApplication.shared;application.setActivationPolicy(.accessory)
let fixture=App();application.delegate=fixture
fixture.applicationDidFinishLaunching(Notification(name:NSApplication.didFinishLaunchingNotification))
fixture.connected=true;fixture.showMain();fixture.tunnelReady=false
let a:[String:Any]=["id":"11111111-1111-1111-1111-111111111111","title":"Existing song","notes":"Saved notes","lessonUrl":"","hasAudio":false,"updated":"old"]
let b:[String:Any]=["id":"22222222-2222-2222-2222-222222222222","title":"Uploaded song","notes":"","lessonUrl":"","hasAudio":false,"updated":"new"]
func seed(){fixture.songs=[a,b];fixture.songTable.reloadData();fixture.selectedSong=a;fixture.images=[];fixture.removedImages=[];fixture.riffPdfs=[];fixture.removedRiffs=[];fixture.renderEdit();fixture.action="create";precondition(fixture.discardEdits())}
func incoming(_ song:[String:Any]){let data=try! JSONSerialization.data(withJSONObject:["type":"song","song":song]);fixture.receive("GPL_EVENT "+String(decoding:data,as:UTF8.self))}
// Upload a different song while an existing, untouched Edit form is loaded.
seed();var uploaded=b;uploaded["notes"]="Updated upload metadata";incoming(uploaded)
precondition(fixture.selectedSong?["id"] as? String==a["id"] as? String)
precondition(fixture.editTitle.stringValue=="Existing song" && fixture.editNotes.string=="Saved notes" && fixture.discardEdits())
precondition(fixture.songs[1]["notes"] as? String=="Updated upload metadata")
fixture.loadLibrary();precondition(fixture.auditRefreshCount==1 && fixture.selectedSong==nil)
// A first upload with no Edit selection must leave the empty form clean.
fixture.selectedSong=nil;fixture.editTitle.stringValue="";fixture.editNotes.string="";incoming(b)
precondition(fixture.selectedSong==nil && fixture.discardEdits())
fixture.loadLibrary();precondition(fixture.auditRefreshCount==2)
// Re-uploading the same song also must not silently rewrite an existing form.
seed();var replaced=a;replaced["title"]="Server title";incoming(replaced)
precondition(fixture.editTitle.stringValue=="Existing song" && fixture.selectedSong?["title"] as? String=="Existing song" && fixture.discardEdits())
// Real pending edits must still block Refresh and keep their contents.
seed();fixture.editNotes.string="My unsaved correction";incoming(b);fixture.loadLibrary()
precondition(fixture.auditRefreshCount==2 && fixture.editNotes.string=="My unsaved correction" && !fixture.discardEdits())
seed();fixture.editTitle.stringValue="My unsaved title";incoming(b);precondition(!fixture.discardEdits())
seed();fixture.images=["pending.jpg"];incoming(b);precondition(!fixture.discardEdits() && fixture.images==["pending.jpg"])
seed();fixture.riffPdfs=["pending.pdf"];incoming(b);precondition(!fixture.discardEdits() && fixture.riffPdfs==["pending.pdf"])
// Other background song updates cannot steal selection either.
seed();fixture.action="lyrics";incoming(b);precondition(fixture.selectedSong?["id"] as? String==a["id"] as? String && fixture.discardEdits())
// An acknowledgement for the selected song still completes a normal Save.
seed();fixture.action="edit";var saved=a;saved["updated"]="saved";incoming(saved)
precondition(fixture.selectedSong?["updated"] as? String=="saved" && fixture.discardEdits())
seed();fixture.action="edit";fixture.riffTexts=[["id":"text-1","name":"Pasted intro","text":"e|0|"]];fixture.updateRiffs()
precondition(!fixture.discardEdits() && fixture.riffPending.stringValue.contains("Pasted intro") && fixture.riffTextChoose.isEnabled)
let ack=try! JSONSerialization.data(withJSONObject:["type":"song","song":a,"riffTextUploaded":"text-1"] as [String:Any]);fixture.receive("GPL_EVENT "+String(decoding:ack,as:UTF8.self))
precondition(fixture.riffTexts.isEmpty && fixture.discardEdits())
print("PASS upload → Edit → Refresh without false warnings; empty and existing forms, same-song uploads, real title/note/image/riff protection, matching Save acknowledgements and cache updates")
'''
 (folder/'main.swift').write_text(source)
 files=['lyric-status.swift','supplied-lyrics.swift','riff-text.swift','connection-credentials.swift','library-versions.swift']
 subprocess.run(['swiftc','-module-cache-path',str(folder/'cache'),'-framework','AppKit','-framework','Security',str(folder/'main.swift'),*[str(root/f) for f in files],'-o',str(folder/'check')],check=True)
 subprocess.run([str(folder/'check'),'--snapshot'],check=True,timeout=30)
