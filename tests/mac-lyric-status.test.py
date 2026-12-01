"""Display saved-hint status from the Pi, including older Pi responses."""
import subprocess,tempfile
from pathlib import Path
root=Path(__file__).resolve().parents[1]/'tools/mac-song-studio'
with tempfile.TemporaryDirectory(prefix='glab-lyric-status-') as temporary:
 folder=Path(temporary);main=folder/'main.swift'
 main.write_text('''import Foundation
let ready=LyricStatusPresentation.from(["lyricHintStatus":"ready","lyricHintCount":84])
precondition(ready.kind=="ready" && ready.text.contains("84 matched words") && ready.buttonTitle.contains("again"))
let empty=LyricStatusPresentation.from(["lyricHintStatus":"not-prepared","lyricHintCount":0])
precondition(empty.kind=="none" && empty.text=="Lyric hints not prepared")
let stale=LyricStatusPresentation.from(["lyricHintStatus":"outdated","lyricHintCount":0,"storedLyricHintCount":84])
precondition(stale.kind=="outdated" && stale.text.contains("preparing again"))
precondition(LyricStatusPresentation.from([:]).kind=="unknown")
precondition(LyricStatusPresentation.from(["lyricHintCount":42]).kind=="ready")
precondition(LyricStatusPresentation.from(["lyricHintCount":0]).text=="No current lyric hints saved on Pi")
precondition(LyricStatusPresentation.from(["lyricHintStatus":"ready","lyricHintCount":0]).kind != "ready")
print("PASS saved, unprepared, outdated, unavailable and older-Pi lyric status presentations")
''')
 subprocess.run(['swiftc','-module-cache-path',str(folder/'cache'),str(main),str(root/'lyric-status.swift'),'-o',str(folder/'check')],check=True)
 subprocess.run([str(folder/'check')],check=True)
