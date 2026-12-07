import Cocoa

final class RiffTextEditor:NSObject,NSWindowDelegate {
 let window:NSWindow;let canvas=Canvas(frame:NSRect(x:0,y:0,width:800,height:460));let name=NSTextField();let text=NSTextView()
 init(value:[String:String]?=nil){
  window=NSWindow(contentRect:canvas.frame,styleMask:[.titled,.closable],backing:.buffered,defer:false)
  super.init();window.title=value == nil ? "Add text tab":"Edit text tab";window.contentView=canvas;window.appearance=NSAppearance(named:.darkAqua);window.isReleasedWhenClosed=false;window.delegate=self
  func label(_ title:String,_ rect:NSRect,_ size:CGFloat){let field=NSTextField(wrappingLabelWithString:title);field.frame=rect;field.font=NSFont.systemFont(ofSize:size);field.textColor = .white;canvas.addSubview(field)}
  label(value == nil ? "Paste guitar tab":"Edit guitar tab",NSRect(x:24,y:20,width:740,height:30),23)
  name.frame=NSRect(x:24,y:65,width:750,height:30);name.placeholderString="Riff name";canvas.addSubview(name)
  label("Six strings: high e, B, G, D, A, low E. Keep the original spacing. Timing is estimated and can be reviewed on the Pi.",NSRect(x:24,y:106,width:750,height:42),13)
  let scroll=NSScrollView(frame:NSRect(x:24,y:157,width:750,height:224));scroll.hasVerticalScroller=true;scroll.hasHorizontalScroller=true;scroll.borderType = .bezelBorder
  text.frame=NSRect(x:0,y:0,width:2200,height:224);text.isRichText=false;text.isVerticallyResizable=true;text.isHorizontallyResizable=true;text.textContainer?.widthTracksTextView=false;text.textContainer?.containerSize=NSSize(width:2200,height:CGFloat.greatestFiniteMagnitude);text.font=NSFont.monospacedSystemFont(ofSize:16,weight:.regular);text.textColor = .white;text.backgroundColor=bg;text.insertionPointColor = .white;text.textContainerInset=NSSize(width:10,height:10);text.isAutomaticQuoteSubstitutionEnabled=false;text.isAutomaticDashSubstitutionEnabled=false;text.isAutomaticSpellingCorrectionEnabled=false;scroll.documentView=text;canvas.addSubview(scroll)
  let cancelButton=NSButton(title:"Cancel",target:self,action:#selector(cancel));cancelButton.frame=NSRect(x:540,y:403,width:100,height:34);cancelButton.bezelStyle = .rounded;cancelButton.keyEquivalent="\u{1b}";canvas.addSubview(cancelButton)
  if let value=value{name.stringValue=value["name"] ?? "";text.string=value["text"] ?? ""}
  let add=NSButton(title:value == nil ? "Add tab":"OK",target:self,action:#selector(accept));add.frame=NSRect(x:650,y:403,width:125,height:34);add.bezelStyle = .rounded;canvas.addSubview(add)
 }
 @objc func accept(){let title=name.stringValue.trimmingCharacters(in:.whitespacesAndNewlines);let rows=text.string.components(separatedBy:.newlines).filter{!$0.trimmingCharacters(in:.whitespaces).isEmpty && !$0.trimmingCharacters(in:.whitespaces).hasPrefix("```")};if title.isEmpty || title.count>120 || rows.isEmpty || rows.count%6 != 0 || rows.count>600 || text.string.count>50000{let alert=NSAlert();alert.messageText="Enter a riff name and six tab lines per group (e, B, G, D, A, E).";alert.informativeText="Use up to 100 groups and 50,000 characters.";alert.runModal();return};NSApp.stopModal(withCode:.OK)}
 @objc func cancel(){NSApp.stopModal(withCode:.cancel)}
 func windowShouldClose(_ sender:NSWindow)->Bool{cancel();return false}
 func run()->[String:String]?{window.center();window.makeKeyAndOrderFront(nil);window.makeFirstResponder(name);let response=NSApp.runModal(for:window);window.orderOut(nil);return response == .OK ? ["id":UUID().uuidString,"name":name.stringValue.trimmingCharacters(in:.whitespacesAndNewlines),"text":text.string]:nil}
}
