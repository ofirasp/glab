import Cocoa

// Text import uses the Mac's RTF reader; formatting never enters the timing tools.
func readLyricsFile(_ file:URL)throws->String {
 let bytes=try Data(contentsOf:file)
 guard bytes.count<=2*1024*1024 else{throw NSError(domain:"Lyrics",code:1,userInfo:[NSLocalizedDescriptionKey:"Choose a lyrics file smaller than 2 MB."])}
 if file.pathExtension.lowercased()=="rtf"{return try NSAttributedString(data:bytes,options:[.documentType:NSAttributedString.DocumentType.rtf],documentAttributes:nil).string}
 guard file.pathExtension.lowercased()=="txt" else{throw NSError(domain:"Lyrics",code:2,userInfo:[NSLocalizedDescriptionKey:"Choose an RTF or TXT file."])}
 for encoding in [String.Encoding.utf8,.utf16,.windowsCP1252]{if let text=String(data:bytes,encoding:encoding){return text}}
 throw NSError(domain:"Lyrics",code:3,userInfo:[NSLocalizedDescriptionKey:"Could not read this text file. Save it as UTF-8 and try again."])
}

final class LyricsEditor:NSObject,NSWindowDelegate,NSTextViewDelegate {
 let window:NSWindow;let canvas=Canvas(frame:NSRect(x:0,y:0,width:760,height:550));let text=NSTextView();let summary=NSTextField(labelWithString:"")
 init(value:String,title:String){
  window=NSWindow(contentRect:canvas.frame,styleMask:[.titled,.closable],backing:.buffered,defer:false)
  super.init();window.title="Lyrics · "+title;window.contentView=canvas;window.appearance=NSAppearance(named:.darkAqua);window.isReleasedWhenClosed=false;window.delegate=self
  func label(_ string:String,_ rect:NSRect,_ size:CGFloat,_ color:NSColor)->NSTextField{let v=NSTextField(wrappingLabelWithString:string);v.frame=rect;v.font=NSFont.systemFont(ofSize:size);v.textColor=color;canvas.addSubview(v);return v}
  _=label("Lyrics",NSRect(x:24,y:20,width:700,height:30),23,.white)
  _=label("Correct the saved lyrics, paste text or load an RTF / TXT file. Generated words may need review. Write repeated verses and choruses in full for better timing.",NSRect(x:24,y:61,width:710,height:45),13,muted)
  let load=NSButton(title:"Load RTF / TXT…",target:self,action:#selector(loadFile));load.frame=NSRect(x:18,y:111,width:160,height:32);load.bezelStyle = .rounded;canvas.addSubview(load)
  let clear=NSButton(title:"Clear",target:self,action:#selector(clearText));clear.frame=NSRect(x:180,y:111,width:80,height:32);clear.bezelStyle = .rounded;canvas.addSubview(clear)
  summary.frame=NSRect(x:280,y:120,width:450,height:20);summary.textColor=muted;summary.alignment = .right;canvas.addSubview(summary)
  let scroll=NSScrollView(frame:NSRect(x:24,y:155,width:712,height:300));scroll.hasVerticalScroller=true;scroll.borderType = .bezelBorder
  text.frame=scroll.bounds;text.isRichText=false;text.isVerticallyResizable=true;text.isHorizontallyResizable=false;text.autoresizingMask=[.width];text.textContainer?.widthTracksTextView=true;text.font=NSFont.systemFont(ofSize:17);text.textColor = .white;text.backgroundColor=bg;text.insertionPointColor = .white;text.textContainerInset=NSSize(width:12,height:12);text.isAutomaticQuoteSubstitutionEnabled=false;text.isAutomaticSpellingCorrectionEnabled=false;text.delegate=self;text.string=value;scroll.documentView=text;canvas.addSubview(scroll)
  _=label("Used for lyric hints and generated Auto PDFs. Leaving this empty uses the existing automatic method. The supplied text is saved to the Pi on upload, Save to Pi or Prepare lyric hints, even when timing hints cannot be prepared.",NSRect(x:24,y:468,width:490,height:61),11,muted)
  let cancelButton=NSButton(title:"Cancel",target:self,action:#selector(cancel));cancelButton.frame=NSRect(x:528,y:490,width:95,height:34);cancelButton.bezelStyle = .rounded;cancelButton.keyEquivalent="\u{1b}";canvas.addSubview(cancelButton)
  let use=NSButton(title:"OK",target:self,action:#selector(accept));use.frame=NSRect(x:627,y:490,width:110,height:34);use.bezelStyle = .rounded;canvas.addSubview(use);updateCount()
 }
 func updateCount(){let count=text.string.split(whereSeparator:{$0.isWhitespace}).count;summary.stringValue=count==0 ? "Optional · no supplied lyrics":"\(count) words · English / Hebrew";text.baseWritingDirection=text.string.range(of:"[א-ת]",options:.regularExpression) != nil ? .rightToLeft:.leftToRight;text.alignment = text.baseWritingDirection == .rightToLeft ? .right:.left}
 func textDidChange(_ notification:Notification){updateCount()}
 @objc func loadFile(){let panel=NSOpenPanel();panel.allowedFileTypes=["rtf","txt"];panel.allowsMultipleSelection=false;panel.canChooseDirectories=false;panel.title="Load supplied lyrics";if panel.runModal() == .OK,let file=panel.url{do{text.string=try readLyricsFile(file);updateCount()}catch{let alert=NSAlert(error:error);alert.runModal()}}}
 @objc func clearText(){text.string="";updateCount()}
 @objc func accept(){if text.string.count>50000{let a=NSAlert();a.messageText="Lyrics are limited to 50,000 characters.";a.runModal();return};NSApp.stopModal(withCode:.OK)}
 @objc func cancel(){NSApp.stopModal(withCode:.cancel)}
 func windowShouldClose(_ sender:NSWindow)->Bool{cancel();return false}
 func run()->String?{window.center();window.makeKeyAndOrderFront(nil);window.makeFirstResponder(text);let response=NSApp.runModal(for:window);window.orderOut(nil);return response == .OK ? text.string.trimmingCharacters(in:.whitespacesAndNewlines):nil}
}
