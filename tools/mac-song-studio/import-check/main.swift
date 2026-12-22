import Foundation
import PDFKit
import AppKit
let root=URL(fileURLWithPath:CommandLine.arguments[1])
do {
    let pdf=PDFDocument();pdf.insert(PDFPage(),at:0)
    for name in ["גיטרה","Test"] {for file in ["chords.pdf","simple.pdf"] {precondition(pdf.write(to:root.appendingPathComponent("Import/"+name+"/"+file))) }}
    let url=root.appendingPathComponent("Import/Test/chords.pdf")
    var bounds=CGRect(x:0,y:0,width:400,height:640)
    let ctx=CGContext(url as CFURL,mediaBox:&bounds,nil)!
    for label in ["C\nFirst line","Am\nSecond line"] {
        ctx.beginPDFPage(nil)
        NSGraphicsContext.current=NSGraphicsContext(cgContext:ctx,flipped:false)
        (label as NSString).draw(at:NSPoint(x:20,y:400),withAttributes:[.font:NSFont.systemFont(ofSize:20)])
        NSGraphicsContext.current=nil
        ctx.endPDFPage()
    }
    ctx.closePDF()
    try CloudImport.create(root.appendingPathComponent("Import/גיטרה"),root:root)
    do {
        try CloudImport.create(root.appendingPathComponent("Import/גיטרה"),root:root)
        fatalError("Duplicate accepted")
    } catch {precondition(error.localizedDescription.contains("Already"))}
    let original=try CloudImport.list(root)[0]
    try CloudImport.manage(original,root:root,remove:false)
    let updated=try CloudImport.list(root)
    precondition(updated.count==1 && updated[0].id==original.id && updated[0].digest != original.digest)
    do {try CloudImport.manage(original,root:root,remove:true);fatalError("Stale removal accepted")}
    catch {precondition(error.localizedDescription.contains("changed"))}
    try CloudImport.manage(updated[0],root:root,remove:true)
    let empty=try CloudImport.list(root)
    precondition(empty.isEmpty)
    try CloudImport.create(root.appendingPathComponent("Import/גיטרה"),root:root)
    print("Mac reprocess, stale removal, removal and reimport passed")
    print("Mac import and duplicate check passed")
} catch {print(error);exit(1)}
