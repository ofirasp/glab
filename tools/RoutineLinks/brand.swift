import AppKit
let rep=NSBitmapImageRep(bitmapDataPlanes:nil,pixelsWide:1200,pixelsHigh:630,bitsPerSample:8,samplesPerPixel:4,hasAlpha:true,isPlanar:false,colorSpaceName:.deviceRGB,bytesPerRow:0,bitsPerPixel:0)!
NSGraphicsContext.current=NSGraphicsContext(bitmapImageRep:rep)
let navy=NSColor(srgbRed:19/255,green:36/255,blue:58/255,alpha:1)
let gold=NSColor(srgbRed:1,green:225/255,blue:154/255,alpha:1)
navy.setFill();NSRect(x:0,y:0,width:1200,height:630).fill()
for i in 0..<6 {
 let p=NSBezierPath();p.move(to:NSPoint(x:0,y:CGFloat(74-i*10)))
 p.curve(to:NSPoint(x:1200,y:CGFloat(180-i*23)),controlPoint1:NSPoint(x:470,y:CGFloat(185-i*12)),controlPoint2:NSPoint(x:740,y:CGFloat(-120+i*11)))
 gold.withAlphaComponent(0.35).setStroke();p.lineWidth=2;p.stroke()
}
let logo=NSImage(contentsOfFile:CommandLine.arguments[1])!
logo.draw(in:NSRect(x:32,y:147,width:400,height:400))
func label(_ s:String,_ y:Int,_ size:CGFloat,_ color:NSColor,_ w:NSFont.Weight){
 (s as NSString).draw(at:NSPoint(x:457,y:y),withAttributes:[.font:NSFont.systemFont(ofSize:size,weight:w),.foregroundColor:color])
}
label("P R A C T I C E    R O U T I N E",437,25,gold,.bold)
label("Guitar Lab",289,121,.white,.heavy)
label("by Bina",223,51,gold,.semibold)
try rep.representation(using:.png,properties:[:])!.write(to:URL(fileURLWithPath:"brand.png"))
