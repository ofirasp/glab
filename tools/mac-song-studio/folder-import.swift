import AppKit

import AVFoundation
import CryptoKit
import PDFKit

enum CloudImport {
    static func process(_ stage: URL, progress:(String)->Void) throws {
            let candidates=["/Library/Frameworks/Python.framework/Versions/3.12/bin/python3","/opt/homebrew/bin/python3.12","/usr/local/bin/python3.12","/opt/homebrew/bin/python3.11","/usr/local/bin/python3.11","/usr/bin/python3"]
        guard let python=candidates.first(where:{fm.isExecutableFile(atPath:$0)}),
              let script=Bundle.main.url(forResource:"cloud_analysis",withExtension:"py") else {throw problem("Analysis tools unavailable.")}
        let task=Process()
        task.executableURL=URL(fileURLWithPath:python)
        task.arguments=["-I",script.path,stage.path]
        let pipe=Pipe()
        task.standardOutput=pipe
        try task.run()
        var pending=Data()
        while true {
            let chunk=pipe.fileHandleForReading.availableData
            if chunk.isEmpty {break}
            pending.append(chunk)
            while let end=pending.firstIndex(of:10) {
                let line=pending.prefix(upTo:end)
                let prefix=Data("GPL_EVENT ".utf8)
                if line.starts(with:prefix),
                   let event=try? JSONSerialization.jsonObject(with:Data(line.dropFirst(prefix.count))) as? [String:Any],
                   event["type"] as? String == "progress",let message=event["message"] as? String {
                    progress(message)
                }
                pending.removeSubrange(...end)
            }
            if pending.count>65536 {pending.removeAll()}
        }
        task.waitUntilExit()
        guard task.terminationStatus==0 else {throw problem("Full audio or sheet analysis failed. Original kept.")}
        progress("Saving the song to iCloud…")
    }
    static let fm = FileManager.default
    static var root: URL { fm.homeDirectoryForCurrentUser.appendingPathComponent("Library/Mobile Documents/com~apple~CloudDocs/Guitar Lab") }
    static func problem(_ reason:String)->NSError {
        NSError(domain:"Song Import",code:1,userInfo:[NSLocalizedDescriptionKey:reason])
    }
    static func hash(_ data: Data)->String {
        SHA256.hash(data:data).map { String(format:"%02x",$0) }.joined()
    }
    static func create(_ folder:URL, root:URL, progress:(String)->Void = {_ in}) throws {
        let inbox = root.appendingPathComponent("Import")
        let songs = root.appendingPathComponent("Songs")
        let catalog = root.appendingPathComponent("library.json")
        let title = folder.lastPathComponent.trimmingCharacters(in:.whitespacesAndNewlines).precomposedStringWithCanonicalMapping
        guard !title.isEmpty, title.utf16.count <= 240, !title.hasPrefix("."),
              title.rangeOfCharacter(from:.controlCharacters)==nil,
              folder.deletingLastPathComponent().resolvingSymlinksInPath().path == inbox.resolvingSymlinksInPath().path
        else { throw problem("Select one song folder directly inside Guitar Lab/Import.") }
        for url in [inbox,folder,songs,catalog] {
            guard try url.resourceValues(forKeys:[.isSymbolicLinkKey]).isSymbolicLink != true else {throw problem("Linked files are unsupported.")}
        }
        let stage = fm.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try fm.createDirectory(at:stage,withIntermediateDirectories:false)
        defer {try? fm.removeItem(at:stage)}
        var files = Set<String>(), remaining = 500*1024*1024
        var meta:[String:Any] = ["title":title,"cues":[]]
        for file in try fm.contentsOfDirectory(at:folder,includingPropertiesForKeys:nil) {
            let leaf = file.lastPathComponent.lowercased()
            if leaf.hasSuffix(".icloud"){throw problem("Download the folder in Finder first.")}
            if leaf.hasPrefix("."){continue}
            guard let key = ["simple.pdf":"simple.pdf","backing.mp3":"backing.mp3"][leaf] ??
                    ["mp3":"song.mp3","pdf":"chords.pdf","txt":"lyrics.txt"][file.pathExtension.lowercased()] else {continue}
            let attrs = try file.resourceValues(forKeys:[.isRegularFileKey,.isSymbolicLinkKey,.fileSizeKey])
            guard attrs.isRegularFile==true, attrs.isSymbolicLink != true, files.insert(key).inserted else {throw problem("Duplicate or invalid file for "+key)}
            let size=attrs.fileSize ?? 0
            remaining -= size
            guard size>0, remaining>=0, key != "lyrics.txt" || size<=256000 else {throw problem("Empty or oversized file. Limit 500 MB per song and 256 KB for lyrics.")}
            let dest=stage.appendingPathComponent(key)
            try fm.copyItem(at:file,to:dest)
            switch key {
            case "song.mp3","backing.mp3":
                let player=try AVAudioPlayer(contentsOf:dest)
                guard player.duration>0 else {throw problem("Invalid MP3.")}
                if key=="song.mp3" {
                    meta["audioHash"]=hash(try Data(contentsOf:dest,options:.mappedIfSafe))
                    meta["duration"]=player.duration
                    meta["audioFile"]=key
                } else {meta["backingFile"]=key;meta["backingDuration"]=player.duration}
            case "lyrics.txt":
                meta["notes"]=try String(contentsOf:dest,encoding:.utf8).trimmingCharacters(in:CharacterSet(charactersIn:"\u{feff}"))
            default:
                guard let pdf=PDFDocument(url:dest), !pdf.isLocked, pdf.pageCount>0 else {throw problem("Invalid or locked PDF.")}
                if key=="chords.pdf" {meta["pdfFile"]=key;meta["pages"]=pdf.pageCount}
            }
        }
        guard let digest=meta["audioHash"] as? String else {throw problem("Add one MP3 to the song folder.")}
        if files.contains("simple.pdf") && !files.contains("chords.pdf"){throw problem("Add a main PDF before simple.pdf.")}
        let id=String(hash(Data((title+"\n"+digest).utf8)).prefix(32))
        let stamp=ISO8601DateFormatter().string(from:Date())
        meta["id"]=id;meta["updated"]=stamp
        try JSONSerialization.data(withJSONObject:meta).write(to:stage.appendingPathComponent("song.json"))
        if try refresh(root).contains(where:{$0.id==id || $0.title.caseInsensitiveCompare(title) == .orderedSame}) {
            throw problem("Already in iCloud Songs. Use Sync to refresh the list or Reprocess Selected Song to update the analysis.")
        }
        try process(stage,progress:progress)
        files=Set(try fm.contentsOfDirectory(atPath:stage.path)).subtracting(["song.json"])
        let archive=stage.appendingPathComponent("package.zip")
        let task=Process()
        task.executableURL=URL(fileURLWithPath:"/usr/bin/zip")
        task.currentDirectoryURL=stage
        task.arguments=["-q","-0","-X","package.zip","song.json"]+files.sorted()
        try task.run();task.waitUntilExit()
        guard task.terminationStatus==0 else {throw problem("Could not build archive.")}
        let data=try Data(contentsOf:archive,options:.mappedIfSafe)
        let entry=["id":id,"title":title,"updated":stamp,"sha256":hash(data)]
        let target=songs.appendingPathComponent(id+".zip")
        var failure:Error?, coordination:NSError?
        NSFileCoordinator().coordinate(writingItemAt:catalog,options:[],error:&coordination){ path in
            do {
                // Match the local Pi relay's directory lock across atomic renames.
                let fd=Darwin.open(root.path,O_RDONLY)
                guard fd >= 0 else {throw problem("Library unavailable.")}
                defer { Darwin.close(fd) }
                guard flock(fd,LOCK_EX)==0 else {throw problem("Library busy. Retry import.")}
                guard var doc=try JSONSerialization.jsonObject(with:Data(contentsOf:path)) as? [String:Any],
                      doc["version"] as? Int == 1, var rows=doc["songs"] as? [[String:Any]] else {throw problem("Invalid Guitar Lab library.")}
                guard !rows.contains(where:{ ($0["id"] as? String)==id || ($0["title"] as? String)?.caseInsensitiveCompare(title) == .orderedSame })
                else {throw problem("Already in the library. No files replaced.")}
                if var removed=doc["removed"] as? [String:Any] {
                    removed.removeValue(forKey:id);doc["removed"]=removed
                    if var queue=doc["pendingPiRemoval"] as? [String:Any] {
                        queue.removeValue(forKey:id);doc["pendingPiRemoval"]=queue
                    }
                }
                rows.append(entry);doc["songs"]=rows
                let next=try JSONSerialization.data(withJSONObject:doc)
                try data.write(to:target,options:.withoutOverwriting)
                do { try next.write(to:path,options:.atomic) }
                catch {try? fm.removeItem(at:target);throw error}
            } catch {failure=error}
        }
        if let error=coordination ?? failure as NSError? {throw error}
    }
}


extension CloudImport {
    struct Item {
        let id:String, title:String, digest:String
    }
    // Coordinate with iCloud Drive writers. Never launch audio analysis from a refresh.
    static func refresh(_ root:URL) throws -> [Item] {
        let catalog=root.appendingPathComponent("library.json")
        if fm.isUbiquitousItem(at:catalog) {
            try fm.startDownloadingUbiquitousItem(at:catalog)
        }
        var result:Result<[Item],Error>?
        var error:NSError?
        NSFileCoordinator().coordinate(readingItemAt:catalog,options:[],error:&error){url in
            result=Result {try readCatalog(url)}
        }
        if let error=error {throw error}
        guard let result=result else {throw problem("Download Guitar Lab in iCloud Drive and retry.")}
        return try result.get()
    }
    static func list(_ root:URL) throws -> [Item] {
        try readCatalog(root.appendingPathComponent("library.json"))
    }
    private static func readCatalog(_ url:URL) throws -> [Item] {
        let data=try Data(contentsOf:url)
        guard let doc=try JSONSerialization.jsonObject(with:data) as? [String:Any],
              doc["version"] as? Int == 1, let rows=doc["songs"] as? [[String:Any]]
        else {throw problem("Invalid shared library.")}
        return rows.compactMap { row -> Item? in
            guard let id=row["id"] as? String, let title=row["title"] as? String,
                  let digest=row["sha256"] as? String else {return nil}
            return Item(id:id,title:title,digest:digest)
        }.sorted {$0.title.localizedCaseInsensitiveCompare($1.title) == .orderedAscending}
    }
    static func manage(_ item:Item,root:URL,remove:Bool, progress:(String)->Void = {_ in}) throws {
        guard item.id.count==32,item.id.allSatisfy({$0.isHexDigit}) else {throw problem("Invalid song ID.")}
        let catalog=root.appendingPathComponent("library.json")
        let songs=root.appendingPathComponent("Songs")
        let source=songs.appendingPathComponent(item.id+".zip")
        let recovery=root.appendingPathComponent("Recovery")
        try fm.createDirectory(at:recovery,withIntermediateDirectories:true)
        for url in [songs,source,catalog,recovery] {
            guard try url.resourceValues(forKeys:[.isSymbolicLinkKey]).isSymbolicLink != true else {throw problem("Linked files are unsupported.")}
        }
        let backup=recovery.appendingPathComponent(item.id+"-"+UUID().uuidString+".zip")
        let stage=fm.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        let output=songs.appendingPathComponent(".replace-"+UUID().uuidString+".zip")
        try fm.createDirectory(at:stage,withIntermediateDirectories:false)
        defer {try? fm.removeItem(at:stage);try? fm.removeItem(at:output)}
        let clock=ISO8601DateFormatter()
        clock.formatOptions=[.withInternetDateTime,.withFractionalSeconds]
        let stamp=clock.string(from:Date())
        var digest=""
        if !remove {
            let candidates=["/Library/Frameworks/Python.framework/Versions/3.12/bin/python3","/opt/homebrew/bin/python3.12","/usr/local/bin/python3.12","/opt/homebrew/bin/python3.11","/usr/local/bin/python3.11","/usr/bin/python3"]
            guard let python=candidates.first(where:{fm.isExecutableFile(atPath:$0)}),
                  let helper=Bundle.main.url(forResource:"cloud_package",withExtension:"py") else {throw problem("Song package reader unavailable.")}
            let unpack=Process()
            unpack.executableURL=URL(fileURLWithPath:python)
            unpack.arguments=["-I",helper.path,source.path,stage.path,item.id,item.digest,stamp]
            try unpack.run();unpack.waitUntilExit()
            guard unpack.terminationStatus==0 else {throw problem("Download the latest song and check it contains an original recording.")}
            try process(stage,progress:progress)
            let zip=Process()
            zip.currentDirectoryURL=stage
            zip.executableURL=URL(fileURLWithPath:"/usr/bin/zip")
            zip.arguments=["-q","-0","-X",output.path,"--"] + (try fm.contentsOfDirectory(atPath:stage.path))
            try zip.run();zip.waitUntilExit()
            guard zip.terminationStatus==0 else {throw problem("Cannot save the updated song.")}
            digest=hash(try Data(contentsOf:output,options:.mappedIfSafe))
        }
        var failure:Error?, coordination:NSError?
        NSFileCoordinator().coordinate(writingItemAt:catalog,options:[],error:&coordination){ path in
            do {
                let fd=Darwin.open(root.path,O_RDONLY)
                guard fd>=0 else {throw problem("Library unavailable.")}
                defer { Darwin.close(fd) }
                guard flock(fd,LOCK_EX)==0 else {throw problem("Library busy.")}
                guard var doc=try JSONSerialization.jsonObject(with:Data(contentsOf:path)) as? [String:Any],
                      doc["version"] as? Int==1,var rows=doc["songs"] as? [[String:Any]],
                      let i=rows.firstIndex(where:{$0["id"] as? String==item.id}),
                      rows[i]["sha256"] as? String==item.digest,
                      hash(try Data(contentsOf:source,options:.mappedIfSafe))==item.digest
                else {throw problem("Song changed. Refresh iCloud and try again.")}
                if remove {
                    rows.remove(at:i)
                    var removed=doc["removed"] as? [String:Any] ?? [:]
                    removed[item.id]=stamp;doc["removed"]=removed
                    var queue=doc["pendingPiRemoval"] as? [String:Any] ?? [:]
                    queue[item.id]=stamp;doc["pendingPiRemoval"]=queue
                } else {
                    rows[i]["updated"]=stamp;rows[i]["sha256"]=digest;rows[i]["processed"]=true
                }
                doc["songs"]=rows
                let data=try JSONSerialization.data(withJSONObject:doc)
                try fm.moveItem(at:source,to:backup)
                do {
                    if !remove {try fm.moveItem(at:output,to:source)}
                    try data.write(to:path,options:.atomic)
                } catch {
                    if Darwin.rename(backup.path,source.path) != 0 {throw problem("Restore the backup in Recovery.")}
                    throw error
                }
            } catch {failure=error}
        }
        if let error=coordination ?? failure as NSError? {throw error}
    }
}
