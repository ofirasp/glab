// iOS adaptation of tools/mac-song-studio/riff-image.swift. Return source coordinates for review.
import Foundation
import CoreGraphics
import CoreText
import ImageIO
import Vision

struct ImportError:Error,CustomStringConvertible { let description:String;init(_ text:String){description=text} }
struct FretGlyph { let text:String;let box:CGRect }

func convert(_ input:URL,_ output:URL)throws->Int {
 guard let source=CGImageSourceCreateWithURL(input as CFURL,nil),CGImageSourceGetCount(source)==1,
       let properties=CGImageSourceCopyPropertiesAtIndex(source,0,nil) as? [CFString:Any],
       let originalWidth=properties[kCGImagePropertyPixelWidth] as? Int,
       let originalHeight=properties[kCGImagePropertyPixelHeight] as? Int,
       originalWidth>49,originalHeight>49,Double(originalWidth)*Double(originalHeight)<=60_000_000,
       let original=CGImageSourceCreateThumbnailAtIndex(source,0,[kCGImageSourceCreateThumbnailFromImageAlways:true,kCGImageSourceCreateThumbnailWithTransform:true,kCGImageSourceThumbnailMaxPixelSize:3000] as CFDictionary)
 else{throw ImportError("Choose a readable JPG or PNG riff image, at least 50 pixels wide/high and up to 60 megapixels.")}
 let width=original.width,height=original.height,space=CGColorSpaceCreateDeviceGray()
 var pixels=[UInt8](repeating:255,count:width*height)
 let gray:CGImage=try pixels.withUnsafeMutableBytes { bytes in
  guard let context=CGContext(data:bytes.baseAddress,width:width,height:height,bitsPerComponent:8,bytesPerRow:width,space:space,bitmapInfo:CGImageAlphaInfo.none.rawValue) else{throw ImportError("Could not read the riff image.")}
  context.setFillColor(gray:1,alpha:1);context.fill(CGRect(x:0,y:0,width:width,height:height));context.draw(original,in:CGRect(x:0,y:0,width:width,height:height))
  guard let image=context.makeImage() else{throw ImportError("Could not read the riff image.")};return image
 }
 let untouched=pixels
 // Printed tab often uses pale gray rules around much darker fret numbers.
 let staffThreshold:UInt8=210
 var bands:[ClosedRange<Int>]=[]
 for y in 0..<height {
  let count=(0..<width).reduce(0){$0+(pixels[y*width+$1]<staffThreshold ? 1:0)}
  if count>Int(Double(width)*0.35){if let last=bands.last,y-last.upperBound<=2{bands[bands.count-1]=last.lowerBound...y}else{bands.append(y...y)}}
 }
 // Remove staff strokes from the recognition copy, retaining crossing glyph strokes.
 for band in bands {
  let above=max(0,band.lowerBound-2),below=min(height-1,band.upperBound+2)
  for x in 0..<width {
   let near=max(0,x-2)...min(width-1,x+2)
   if !near.contains(where:{untouched[above*width+$0]<130}) || !near.contains(where:{untouched[below*width+$0]<130}) {
    for y in band{pixels[y*width+x]=255}
   }
  }
 }
 let clean:CGImage=try pixels.withUnsafeMutableBytes { bytes in
  guard let context=CGContext(data:bytes.baseAddress,width:width,height:height,bitsPerComponent:8,bytesPerRow:width,space:space,bitmapInfo:CGImageAlphaInfo.none.rawValue),let image=context.makeImage() else{throw ImportError("Could not prepare the riff image.")};return image
 }
 var systems=[[Double]]()
 var candidates:[CGRect]=[];var index=0
 while index+5<bands.count {
  let lines=Array(bands[index..<index+6]).map{Double($0.lowerBound+$0.upperBound)/2},spacing=(lines[5]-lines[0])/5
  if spacing<4 || (1..<6).contains(where:{abs(lines[$0]-lines[$0-1]-spacing)>max(2,spacing*0.18)}){index+=1;continue}
  systems.append(lines)
  index+=6
  let middleY=Int(lines[2]),minimumRun=max(12,Int(spacing*0.5));var staffLeft=width,staffRight=0,run=0
  for x in 0..<width{
   if untouched[middleY*width+x]<staffThreshold{run+=1}else{if run>=minimumRun{staffLeft=min(staffLeft,x-run);staffRight=max(staffRight,x-1)};run=0}
  }
  if run>=minimumRun{staffLeft=min(staffLeft,width-run);staffRight=width-1}
  for line in lines {
   let top=max(0,Int(line-spacing*0.48)),bottom=min(height,Int(ceil(line+spacing*0.48)))
   var spans:[ClosedRange<Int>]=[];var active:Int?=nil
   for x in 0..<width {
    let ink=(top..<bottom).reduce(0){$0+(pixels[$1*width+x]<130 ? 1:0)}
    if ink>=2 && ink<Int(Double(bottom-top)*0.94){if active==nil{active=x}}
    else if let first=active{spans.append(first...max(first,x-1));active=nil}
   }
   if let first=active{spans.append(first...width-1)}
   var merged:[ClosedRange<Int>]=[]
   for span in spans{if let last=merged.last,Double(span.lowerBound-last.upperBound)<=max(2,spacing*0.25){merged[merged.count-1]=last.lowerBound...span.upperBound}else{merged.append(span)}}
   for span in merged {
    // A repeat/bar stroke can leave a short stub after rule removal. Check
    // the complete staff before interpreting that stub as a fret number.
    let staffTop=Int(lines[0]),staffBottom=Int(lines[5])
    if span.contains(where:{x in (staffTop...staffBottom).reduce(0){$0+(untouched[$1*width+x]<130 ? 1:0)}>Int(Double(staffBottom-staffTop+1)*0.85)}){continue}
    var minY=bottom,maxY=top
    for y in top..<bottom{if span.contains(where:{pixels[y*width+$0]<130}){minY=min(minY,y);maxY=max(maxY,y)}}
    let h=maxY-minY+1,w=span.count
    if span.lowerBound<staffLeft || span.upperBound>staffRight || Double(w)/Double(max(1,h))<0.25 || Double(h)<spacing*0.38 || Double(h)>spacing*0.94 || w<4 || Double(w)>spacing*1.6 || abs(Double(minY+maxY)/2-line)>spacing*0.3{continue}
    candidates.append(CGRect(x:span.lowerBound,y:minY,width:w,height:h))
   }
  }
 }
 if candidates.count>3000{throw ImportError("This image contains too much tab. Crop a shorter riff part.")}
 var glyphs:[FretGlyph]=[]
 for base in stride(from:0,to:candidates.count,by:10) {
  let batch=Array(candidates[base..<min(candidates.count,base+10)]),sheetHeight=100,sheetWidth=1000
  guard let sheet=CGContext(data:nil,width:sheetWidth,height:sheetHeight,bitsPerComponent:8,bytesPerRow:sheetWidth,space:space,bitmapInfo:CGImageAlphaInfo.none.rawValue) else{continue}
  sheet.setFillColor(gray:1,alpha:1);sheet.fill(CGRect(x:0,y:0,width:sheetWidth,height:sheetHeight))
  for (slot,box) in batch.enumerated(){
   let crop=box.insetBy(dx:-2,dy:-2).intersection(CGRect(x:0,y:0,width:width,height:height))
   guard let image=clean.cropping(to:crop) else{continue}
   let scale=min(76/CGFloat(image.width),76/CGFloat(image.height)),w=CGFloat(image.width)*scale,h=CGFloat(image.height)*scale
   sheet.draw(image,in:CGRect(x:CGFloat(slot%10*100)+(100-w)/2,y:CGFloat(sheetHeight-(slot/10+1)*100)+(100-h)/2,width:w,height:h))
  }
  // A full text row prevents isolated zero/one glyphs being discarded as noise.
  // Padding cells are never mapped back into the source tab.
  for slot in batch.count..<10 {
   let font=CTFontCreateWithName("Helvetica" as CFString,100,nil)
   let line=CTLineCreateWithAttributedString(NSAttributedString(string:"3",attributes:[NSAttributedString.Key(kCTFontAttributeName as String):font]))
   sheet.setFillColor(gray:0,alpha:1);sheet.textMatrix = .identity;sheet.textPosition=CGPoint(x:slot*100+22,y:14);CTLineDraw(line,sheet)
  }
  guard let image=sheet.makeImage() else{continue}
  if let debug=ProcessInfo.processInfo.environment["GPL_RIFF_OCR_DEBUG"]{let url=URL(fileURLWithPath:debug+"-\(base).png");if let destination=CGImageDestinationCreateWithURL(url as CFURL,"public.png" as CFString,1,nil){CGImageDestinationAddImage(destination,image,nil);CGImageDestinationFinalize(destination)};fputs("candidates: \(batch)\n",stderr)}
  let request=VNRecognizeTextRequest();request.recognitionLevel = .fast;request.usesLanguageCorrection=false;request.recognitionLanguages=["en-US"];request.minimumTextHeight=0.01;request.customWords=(0...24).map{String($0)}+["x"];request.usesCPUOnly=true
  try VNImageRequestHandler(cgImage:image,options:[:]).perform([request])
  var found:[Int:[(String,Float,CGFloat)]]=[:]
  for observation in request.results ?? [] {
   guard let candidate=observation.topCandidates(1).first,candidate.confidence>=0.25 else{continue}
   if ProcessInfo.processInfo.environment["GPL_RIFF_OCR_DEBUG"] != nil{fputs("OCR: \(candidate.string) \(candidate.confidence)\n",stderr)}
   let text=candidate.string
   for index in text.indices {
    let raw=String(text[index]);guard "0123456789xXOozZIl".contains(raw) else{continue}
    let range=index..<text.index(after:index)
    guard let word=try candidate.boundingBox(for:range) else{continue}
    let b=word.boundingBox,column=min(9,max(0,Int(b.midX*CGFloat(sheetWidth)/100))),row=max(0,Int((1-b.midY)*CGFloat(sheetHeight)/100)),slot=row*10+column
    guard slot<batch.count,b.width*CGFloat(sheetWidth)<98 else{continue}
    found[slot,default:[]].append((["O":"0","o":"0","Z":"2","z":"2","I":"1","l":"1"][raw] ?? raw,candidate.confidence,b.midX*CGFloat(sheetWidth)))
   }
  }
  for slot in found.keys.sorted(){
   let ordered=found[slot]!.sorted{$0.2<$1.2};var parts:[String]=[];var previous:CGFloat = -100
   for part in ordered{if part.2-previous>3{parts.append(part.0);previous=part.2}}
   let text=parts.joined();guard text.lowercased()=="x" || text.count<=2 && Int(text).map({$0<=24})==true else{continue}
   let box=batch[slot];glyphs.append(FretGlyph(text:text,box:CGRect(x:box.minX,y:CGFloat(height)-box.maxY,width:box.width,height:box.height)))
  }

 }
 var page=CGRect(x:0,y:0,width:width,height:height)
 guard let consumer=CGDataConsumer(url:output as CFURL),let pdf=CGContext(consumer:consumer,mediaBox:&page,[kCGPDFContextCreator:"Guitar Lab Song Studio"] as CFDictionary) else{throw ImportError("Could not create the riff reference.")}
 pdf.beginPDFPage(nil);pdf.draw(original,in:page)
 for glyph in glyphs {
  let size=max(4,glyph.box.height),font=CTFontCreateWithName("Helvetica" as CFString,size,nil)
  let line=CTLineCreateWithAttributedString(NSAttributedString(string:glyph.text,attributes:[NSAttributedString.Key(kCTFontAttributeName as String):font]))
  var ascent:CGFloat=0,descent:CGFloat=0
  let advance=CTLineGetTypographicBounds(line,&ascent,&descent,nil)
  pdf.saveGState();pdf.setTextDrawingMode(.invisible);pdf.textMatrix = .identity
  pdf.translateBy(x:glyph.box.minX,y:glyph.box.midY-(ascent-descent)/2);pdf.scaleBy(x:glyph.box.width/CGFloat(max(1,advance)),y:1);pdf.textPosition = .zero;CTLineDraw(line,pdf);pdf.restoreGState()
 }
 pdf.endPDFPage();pdf.closePDF();_ = gray
 if ProcessInfo.processInfo.environment["GPL_RIFF_OCR_DEBUG"] != nil{fputs("glyphs: \(glyphs.map{($0.text,$0.box)})\n",stderr)}
 var notes=[[String:Any]]()
 for g in glyphs {
  let y=Double(height)-g.box.midY
  for (system,lines) in systems.enumerated(){
   let spacing=(lines[5]-lines[0])/5
   let row=Int(((y-lines[0])/spacing).rounded())
   if row<0 || row>5 || abs(y-lines[row])>spacing*0.55 {continue}
   let x=g.box.minX/CGFloat(width), top=(CGFloat(height)-g.box.maxY)/CGFloat(height)
   let spot:[String:Any]=["page":1,"x":x,"y":top,"width":g.box.width/CGFloat(width),"height":g.box.height/CGFloat(height)]
   notes.append(["system":system,"string":row+1,"fret":Int(g.text) ?? 0,"technique":Int(g.text)==nil ? "mute":"","spot":spot])
   break
  }
 }
 try JSONSerialization.data(withJSONObject:notes).write(to:output.appendingPathExtension("json"))
 return glyphs.count
}
@_cdecl("GLScanRiff")
public func scanRiff(_ input:UnsafePointer<CChar>,_ output:UnsafePointer<CChar>)->Int32 {
 do{
  _ = try convert(URL(fileURLWithPath:String(cString:input)),URL(fileURLWithPath:String(cString:output)))
  return 0
 }catch{return 1}
}
