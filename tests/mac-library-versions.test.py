"""Native library hides only a uniquely paired sheet version, retaining orphans."""
import subprocess,tempfile
from pathlib import Path
root=Path(__file__).resolve().parents[1]/'tools/mac-song-studio'
with tempfile.TemporaryDirectory(prefix='native-library-groups-') as temporary:
 folder=Path(temporary);main=folder/'main.swift';main.write_text('''import Foundation
let main:[String:Any] = ["id":"main","title":"שיר לדוגמה","pdfStem":""]
let auto:[String:Any] = ["id":"auto","title":"שיר לדוגמה-auto","pdfStem":"שיר לדוגמה-auto"]
let simple:[String:Any] = ["id":"simple","title":"שיר לדוגמה-simple","pdfStem":"שיר לדוגמה-simple"]
precondition(SongVersions.visible([main,auto,simple]).map{$0["id"] as! String} == ["main"])
precondition(SongVersions.visible([auto]).count==1)
precondition(SongVersions.visible([main,main,auto]).count==3)
var renamed=main;renamed["title"]="New display title";renamed["pdfStem"]="שיר לדוגמה"
precondition(SongVersions.visible([renamed,auto,simple]).count==1)
let separate:[String:Any]=["id":"other","title":"New display title","pdfStem":"different"]
precondition(SongVersions.visible([renamed,auto,separate]).count==2)
precondition(SongVersions.visible([["title":"Café"],["title":"Café-auto"]]).count==1)
print("PASS native PDF version grouping, legacy blank stems, title changes, orphan sheets, ambiguous mains and Unicode normalization")
''')
 subprocess.run(['swiftc','-module-cache-path',str(folder/'cache'),str(main),str(root/'library-versions.swift'),'-o',str(folder/'check')],check=True)
 subprocess.run([str(folder/'check')],check=True)
