"""The actual Mac reset method clears only a completed upload, preserving retries."""
import subprocess,tempfile
from pathlib import Path
root=Path(__file__).resolve().parents[1]/'tools/mac-song-studio';source=(root/'main.swift').read_text()
a=source.index(' func finishUploadForm(');b=source.index(' func runAction(',a);method=source[a:b]
assert 'self.finishUploadForm(exitCode:Int(task.terminationStatus))' in source
with tempfile.TemporaryDirectory(prefix='glab-upload-reset-') as temporary:
 folder=Path(temporary)
 code='''import Cocoa
let app=NSApplication.shared
final class Form {
 let url=NSTextField(),name=NSTextField(),pdfLabel=NSTextField(),simplePdfLabel=NSTextField(),capo=NSPopUpButton(),replace=NSButton()
 var action="create",stage="done",pdf="main.pdf",simplePdf="simple.pdf",output="saved files",message="100% · Completed"
 var uploadCheck:[String:Any]?=["libraryExisting":false]
'''+method+'''}
let form=Form();form.capo.addItems(withTitles:["Standard","Half step down","Capo 2"])
func seed(){form.url.stringValue="https://www.youtube.com/watch?v=fixture";form.name.stringValue="Fixture song";form.pdf="main.pdf";form.simplePdf="simple.pdf";form.pdfLabel.stringValue="Chosen Main";form.simplePdfLabel.stringValue="Chosen Simple";form.capo.selectItem(at:2);form.replace.state = .on;form.uploadCheck=["libraryExisting":false]}
func kept(){precondition(form.name.stringValue=="Fixture song" && !form.url.stringValue.isEmpty && form.pdf=="main.pdf" && form.simplePdf=="simple.pdf" && form.capo.indexOfSelectedItem==2 && form.replace.state == .on)}
for (action,stage,exit) in [("create","error",1),("create","cancelled",130),("create","done",1),("check-upload","done",0),("edit","done",0),("lyrics","done",0),("backup","done",0)]{seed();form.action=action;form.stage=stage;form.finishUploadForm(exitCode:exit);kept()}
seed();form.action="create";form.stage="done";form.finishUploadForm(exitCode:0)
precondition(form.url.stringValue.isEmpty && form.name.stringValue.isEmpty && form.pdf.isEmpty && form.simplePdf.isEmpty)
precondition(form.pdfLabel.stringValue=="Main PDF · optional" && form.simplePdfLabel.stringValue=="Simple PDF · optional")
precondition(form.capo.indexOfSelectedItem==0 && form.replace.state == .off && form.uploadCheck==nil)
precondition(form.output=="saved files" && form.message=="100% · Completed")
print("PASS successful upload clears URL/title/PDFs and resets capo/replace; errors, cancellation, nonzero exit and other jobs keep all inputs; completion/output remain")
'''
 (folder/'main.swift').write_text(code)
 subprocess.run(['swiftc','-module-cache-path',str(folder/'cache'),'-framework','AppKit',str(folder/'main.swift'),'-o',str(folder/'check')],check=True)
 subprocess.run([str(folder/'check')],check=True)
