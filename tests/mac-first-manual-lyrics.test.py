"""Exercise real Mac draft/event handling while replacing only the modal interaction."""
import subprocess,tempfile
from pathlib import Path
root=Path(__file__).resolve().parents[1]/'tools/mac-song-studio'
main=root/'main.swift';editor=root/'supplied-lyrics.swift'
with tempfile.TemporaryDirectory(prefix='glab-first-manual-lyrics-') as temporary:
 folder=Path(temporary)
 source=main.read_text();boot=source.index('let application=NSApplication.shared;')
 source=source[:boot]+r'''
let application=NSApplication.shared;application.setActivationPolicy(.accessory)
let fixture=App();application.delegate=fixture
fixture.applicationDidFinishLaunching(Notification(name:NSApplication.didFinishLaunchingNotification))
fixture.connected=true;fixture.showMain()
fixture.target.stringValue="test-"+UUID().uuidString
let title="First manual lyric fixture"
fixture.selectedSong=["id":"11111111-1111-1111-1111-111111111111","title":title,"hasAudio":true]
let key=fixture.lyricsKey(edit:true)
defer{UserDefaults.standard.removeObject(forKey:key)}
let manual="My first manually entered lyrics\nMy second corrected line"
let generated="Automatically recognized alternate words"
func incoming(){let event:[String:Any]=["type":"lyrics-source","title":title,"text":generated];let data=try! JSONSerialization.data(withJSONObject:event);fixture.receive("GPL_EVENT "+String(decoding:data,as:UTF8.self))}
// A recognition result arriving while the first text entry is open cannot change it.
nextEditorValue=manual;duringEditor=incoming
fixture.presentLyrics(edit:true,value:"")
precondition(fixture.suppliedLyrics(edit:true)==manual)
// Once OK has accepted the first manual draft, late recognition cannot replace it.
duringEditor=nil;incoming();precondition(fixture.suppliedLyrics(edit:true)==manual)
nextEditorValue=nil;fixture.tunnelReady=false;fixture.chooseLyrics(edit:true)
precondition(lastEditorSeed==manual && fixture.suppliedLyrics(edit:true)==manual)
// An automatic seed can still be corrected and then remains protected.
UserDefaults.standard.removeObject(forKey:key);incoming()
precondition(fixture.suppliedLyrics(edit:true)==generated)
nextEditorValue=manual;fixture.chooseLyrics(edit:true)
precondition(lastEditorSeed==generated && fixture.suppliedLyrics(edit:true)==manual)
incoming();precondition(fixture.suppliedLyrics(edit:true)==manual)
print("PASS first manual OK, late automatic result during typing, local draft priority without Pi access, cancellation, generated seed correction and repeated overwrite protection")
'''
 (folder/'main.swift').write_text(source)
 source=editor.read_text();a=source.index(' func run()->String?{');b=source.index('\n}',a)
 source=source[:a]+''' func run()->String?{lastEditorSeed=text.string;if let value=nextEditorValue{text.string=value;duringEditor?();precondition(text.string==value);return value};return nil}
'''+source[b:]
 source+='\nvar nextEditorValue:String?;var duringEditor:(()->Void)?;var lastEditorSeed=""\n'
 (folder/'editor.swift').write_text(source)
 files=['riff-text.swift','lyric-status.swift','connection-credentials.swift','library-versions.swift']
 subprocess.run(['swiftc','-module-cache-path',str(folder/'cache'),'-framework','AppKit','-framework','Security',str(folder/'main.swift'),str(folder/'editor.swift'),*[str(root/p) for p in files],'-o',str(folder/'check')],check=True)
 subprocess.run([str(folder/'check'),'--snapshot'],check=True,timeout=30)
