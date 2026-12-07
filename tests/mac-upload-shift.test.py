"""Exercise the production popup and transmitted value, not its menu index."""
import re,subprocess,tempfile
from pathlib import Path
root=Path(__file__).resolve().parents[1]/'tools/mac-song-studio'
source=(root/'main.swift').read_text()
a=source.index('  for shift in [0]+Array(');b=source.index('\n  capo.toolTip',a)
options=source[a:b]
enabled=re.search(r'capo.isEnabled = (.*?);',source).group(1)
value=re.search(r'"capo":(.*?),"import":',source).group(1)
with tempfile.TemporaryDirectory(prefix='glab-upload-shift-') as temporary:
 folder=Path(temporary)
 code='import Cocoa\nlet app=NSApplication.shared\nlet capo=NSPopUpButton()\n'+options+'\n'+r'''
precondition(capo.numberOfItems==25)
precondition(capo.selectedItem?.representedObject as? Int==0)
for shift in -12...12 {
 let index=capo.itemArray.firstIndex{($0.representedObject as? Int)==shift}!
 capo.selectItem(at:index)
 let config:[String:Any]=["capo":VALUE]
 precondition(config["capo"] as? Int==shift)
 if shift == -1 {precondition(capo.titleOfSelectedItem!.contains("Half step"))}
 if shift == -2 {precondition(capo.titleOfSelectedItem!.contains("Whole step"))}
}
var busy=false;var pdf="";let autoImport=NSButton();let analyze=NSButton()
autoImport.state = .off;analyze.state = .off
capo.isEnabled = ENABLED
precondition(capo.isEnabled,"Auto PDF still needs a tuning choice when post-import analysis is off")
pdf="Supplied.pdf"
capo.isEnabled = ENABLED
precondition(!capo.isEnabled)
print("PASS standard default, all 25 capo/tuning choices and exact signed value sent independently of menu index")
'''.replace('VALUE',value).replace('ENABLED',enabled)
 (folder/'main.swift').write_text(code)
 subprocess.run(['swiftc','-module-cache-path',str(folder/'cache'),'-framework','AppKit',str(folder/'main.swift'),'-o',str(folder/'check')],check=True)
 subprocess.run([str(folder/'check')],check=True)
