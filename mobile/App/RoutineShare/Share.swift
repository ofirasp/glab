import UIKit
@objc(RoutineShareController)
final class RoutineShareController: UIViewController {
    private var started=false
    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        guard !started else {return}
        started=true
        let type="com.ofirasp.guitarlab.routine"
        let items=extensionContext?.inputItems as? [NSExtensionItem] ?? []
        guard let file=items.flatMap({$0.attachments ?? []}).first(where:{$0.hasItemConformingToTypeIdentifier(type)}) else {finish(false);return}
        file.loadFileRepresentation(forTypeIdentifier:type){ url,_ in
            do {
                guard let url, let group=FileManager.default.containerURL(forSecurityApplicationGroupIdentifier:"group.com.ofirasp.guitarlab.routines"),
                      let size=try url.resourceValues(forKeys:[.fileSizeKey]).fileSize,size<=524288 else {self.finish(false);return}
                let data=try Data(contentsOf:url)
                guard data.count<=524288,let json=try JSONSerialization.jsonObject(with:data) as? [String:Any],json["format"] as? String == "GuitarLabRoutine" else {self.finish(false);return}
                try data.write(to:group.appendingPathComponent(UUID().uuidString+".glroutine"),options:.atomic)
                self.finish(true)
            } catch {self.finish(false)}
        }
    }
    func finish(_ ok:Bool){
        DispatchQueue.main.async {
            let alert=UIAlertController(title:ok ? "Routine received" : "Cannot read routine", message:ok ? "Open Guitar Lab to review and import it." : "Try opening the original .glroutine file in Guitar Lab.",preferredStyle:.alert)
            alert.addAction(UIAlertAction(title:"OK",style:.default){_ in self.extensionContext?.completeRequest(returningItems:nil)})
            self.present(alert,animated:true)
        }
    }
}
