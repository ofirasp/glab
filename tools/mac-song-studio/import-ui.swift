import AppKit

extension App {
    @objc func importCloudSong(_ sender:NSButton){
        refreshCloudSongs(sender)
    }

    func refreshCloudSongs(_ sender:NSButton?){
        sender?.isEnabled=false
        sender?.title="Syncing…"
        DispatchQueue.global(qos:.utility).async {
            let result=Result {try CloudImport.refresh(CloudImport.root)}
            DispatchQueue.main.async {
                sender?.isEnabled=true
                sender?.title="iCloud Songs…"
                switch result {
                case .success(let items):
                    let key="lastCloudSongIDs"
                    let previous=UserDefaults.standard.stringArray(forKey:key)
                    let known=Set(previous ?? [])
                    let added=previous == nil ? [] : items.filter{!known.contains($0.id)}
                    UserDefaults.standard.set(items.map{$0.id},forKey:key)
                    let summary="iCloud · "+String(items.count)+" songs"+(added.isEmpty ? "" : " · "+String(added.count)+" new")
                    self.appendLog(summary)
                    if let sender=sender {
                        self.showCloudSongs(sender,items,summary)
                    }
                case .failure(let error):
                    self.appendLog("iCloud check failed · "+error.localizedDescription)
                    if let sender=sender {
                        let alert=NSAlert()
                        alert.messageText="Cannot read iCloud Songs"
                        alert.informativeText=error.localizedDescription
                        alert.addButton(withTitle:"Sync")
                        alert.addButton(withTitle:"Cancel")
                        if alert.runModal() == .alertFirstButtonReturn {self.refreshCloudSongs(sender)}
                    }
                }
            }
        }
    }

    private func showCloudSongs(_ sender:NSButton,_ items:[CloudImport.Item],_ summary:String){
        let root=CloudImport.root, inbox=root.appendingPathComponent("Import")
        func report(_ message:String,_ detail:String){
            let alert=NSAlert();alert.messageText=message;alert.informativeText=detail;alert.runModal()
        }
        let library=SongLibraryPanel()
        library.piConnected=tunnelReady
        let action=library.run(items,summary:summary)
        if action == .analyze || action == .remove {
            guard let item=library.selected else{return}
            let remove=action == .remove
            if remove {
                let confirm=NSAlert()
                confirm.messageText="Remove “"+item.title+"”?"
                confirm.informativeText="This removes the song from the shared library on all synced devices. A copy stays in Guitar Lab → Recovery. The Pi copy is removed when Song Studio next syncs with the Pi. The Import folder stays unchanged."
                confirm.addButton(withTitle:"Cancel")
                confirm.addButton(withTitle:"Remove everywhere").hasDestructiveAction=true
                guard confirm.runModal() == .alertSecondButtonReturn else {return}
            }
            sender.isEnabled=false
            let work=SongProgress(window,"Reprocessing",item.title)
            if !remove { work.show() }
            sender.title=remove ? "Removing…" : "Reprocessing…"
            DispatchQueue.global(qos:.userInitiated).async {
                let result=Result {try CloudImport.manage(item,root:root,remove:remove,progress:work.update)}
                DispatchQueue.main.async {
                    work.close()
                    sender.isEnabled=true;sender.title="iCloud Songs…"
                    switch result {
                    case .success:report(remove ? "Song removed" : "Song reprocessed",item.title+" · Sync Songs on your other devices.")
                    case .failure(let error):report("Could not update song",error.localizedDescription)
                    }
                }
            }
            return
        }
        guard action == .add else{return}
        do {try FileManager.default.createDirectory(at:inbox,withIntermediateDirectories:true)}
        catch {report("Cannot open Import",error.localizedDescription);return}
        let panel=NSOpenPanel()
        panel.title="Import a song from iCloud"
        panel.message="Choose a song folder in Guitar Lab/Import containing one MP3. Optional files are chords.pdf, simple.pdf, lyrics.txt and backing.mp3. Chords and timing are estimated locally. Supply backing.mp3 or generate a vocal-reduced track."
        panel.directoryURL=inbox;panel.prompt="Import song"
        panel.canChooseDirectories=true;panel.canChooseFiles=false;panel.allowsMultipleSelection=false
        guard panel.runModal() == .OK, let folder=panel.url else {return}
        let work=SongProgress(window,"Importing",folder.lastPathComponent)
        work.show()
        sender.isEnabled=false;sender.title="Importing…"
        DispatchQueue.global(qos:.userInitiated).async {
            let result=Result {try CloudImport.create(folder,root:root,progress:work.update)}
            DispatchQueue.main.async {
                work.close()
                sender.isEnabled=true;sender.title="iCloud Songs…"
                switch result {
                case .success:report("Added to Guitar Lab",folder.lastPathComponent+" is in the shared library. Sync Songs on your iPhone or iPad.")
                case .failure(let error):report("Could not import song",error.localizedDescription)
                }
            }
        }
    }
}

private final class SongLibraryPanel:NSObject,NSTableViewDataSource,NSTableViewDelegate,NSSearchFieldDelegate,NSWindowDelegate {
    enum Action { case close, add, analyze, remove }
    let panel=NSPanel(contentRect:NSRect(x:0,y:0,width:630,height:494),styleMask:[.titled,.closable],backing:.buffered,defer:false)
    let search=NSSearchField()
    let table=NSTableView()
    let status=NSTextField(labelWithString:"")
    let sync=NSButton(), add=NSButton(), analyze=NSButton(), remove=NSButton()
    var items:[CloudImport.Item]=[], rows:[CloudImport.Item]=[]
    var choice=Action.close
    var syncing=false
    var selected:CloudImport.Item? { rows.indices.contains(table.selectedRow) ? rows[table.selectedRow] : nil }

    func run(_ initial:[CloudImport.Item],summary:String)->Action {
        items=initial
        panel.title="iCloud Songs"
        panel.delegate=self
        panel.isReleasedWhenClosed=false
        let view=panel.contentView!
        func button(_ b:NSButton,_ title:String,_ x:CGFloat,_ y:CGFloat,_ w:CGFloat,_ action:Selector){
            b.frame=NSRect(x:x,y:y,width:w,height:36)
            b.bezelStyle = .rounded
            b.isBordered=true
            b.setButtonType(.momentaryPushIn)
            b.title=title;b.target=self;b.action=action
            view.addSubview(b)
        }
        button(sync,"Sync",14,443,98,#selector(refresh))
        button(add,"Import New Song…",114,443,186,#selector(finish(_:)))
        let info=NSButton()
        button(info,"",576,443,38,#selector(helpInfo))
        info.isBordered=false
        info.image=NSImage(systemSymbolName:"info.circle",accessibilityDescription:"About song actions")
        info.toolTip="What do these actions do?"
        status.frame=NSRect(x:306,y:450,width:265,height:21)
        status.alignment = .right
        status.textColor = .secondaryLabelColor
        view.addSubview(status)
        search.frame=NSRect(x:20,y:405,width:590,height:28)
        search.placeholderString="Search by artist or song title"
        search.delegate=self
        view.addSubview(search)
        let scroll=NSScrollView(frame:NSRect(x:20,y:66,width:590,height:326))
        scroll.hasVerticalScroller=true
        scroll.borderType = .bezelBorder
        let column=NSTableColumn(identifier:NSUserInterfaceItemIdentifier("title"))
        column.width=565
        table.addTableColumn(column)
        table.headerView=nil
        table.columnAutoresizingStyle = .lastColumnOnlyAutoresizingStyle
        table.usesAlternatingRowBackgroundColors=true
        table.rowHeight=32
        table.delegate=self;table.dataSource=self
        scroll.documentView=table;view.addSubview(scroll)
        button(analyze,"Reprocess Selected Song",14,14,223,#selector(finish(_:)))
        button(remove,"Remove…",244,14,112,#selector(finish(_:)))
        let done=NSButton()
        button(done,"Done",514,14,102,#selector(finish(_:)))
        done.keyEquivalent="\u{1b}"
        filter()
        status.stringValue=summary
        panel.center()
        panel.initialFirstResponder=search
        NSApp.runModal(for:panel)
        refreshTimer?.invalidate()
        refreshID=nil
        panel.orderOut(nil)
        return choice
    }

    func windowShouldClose(_ sender:NSWindow)->Bool {NSApp.stopModal();return false}
    @objc func finish(_ sender:NSButton){
        choice = sender===add ? .add : sender===analyze ? .analyze : sender===remove ? .remove : .close
        NSApp.stopModal()
    }
    @objc func helpInfo(){
        let alert=NSAlert()
        alert.messageText="Which action should I use?"
        alert.informativeText="""
        Sync — Refresh iCloud and send missing imports to the connected Pi. Existing songs are skipped. No audio analysis runs.

        Import New Song — Choose a new folder in Guitar Lab/Import with an MP3 and optional PDFs or lyrics. Processing can take several minutes.

        Reprocess Selected Song — Run analysis again using the files already saved with the song. This updates the same entry on all synced devices.

        Remove — Delete the selected song from the shared library. A recovery copy stays in iCloud.
        """
        alert.runModal()
    }
    var piConnected=false
    private var piTimer:Timer?
    private func requestPiSync(){
        guard piConnected else { status.stringValue="iCloud refreshed · Connect to Pi";return }
        let control=FileManager.default.temporaryDirectory.appendingPathComponent("songstudio-sync-"+String(ProcessInfo.processInfo.processIdentifier))
        let token=UUID().uuidString
        do {try token.write(to:control.appendingPathExtension("request"),atomically:true,encoding:.utf8)}
        catch {status.stringValue="Reconnect to Pi and retry";return}
        let deadline=Date().addingTimeInterval(480)
        status.stringValue="Checking Pi…"
        let timer=Timer(timeInterval:0.5,repeats:true){ [weak self] timer in
            guard let self=self else {timer.invalidate();return}
            if Date()>deadline {timer.invalidate();self.status.stringValue="Check Pi connection";return}
            guard let data=try? Data(contentsOf:control.appendingPathExtension("reply")),
                  let row=try? JSONSerialization.jsonObject(with:data) as? [String:Any],
                  row["token"] as? String==token,let message=row["message"] as? String else{return}
            self.status.toolTip=message
            self.status.stringValue=message.replacingOccurrences(of:"iCloud synced",with:"Pi synced")
            if row["done"] as? Bool==true {timer.invalidate()}
        }
        piTimer=timer
        RunLoop.main.add(timer,forMode:.modalPanel)
    }
    private var refreshID:UUID?
    private var refreshTimer:Timer?
    private func endRefresh(_ id:UUID)->Bool {
        guard refreshID==id else{return false}
        refreshID=nil
        refreshTimer?.invalidate()
        refreshTimer=nil
        syncing=false
        sync.isEnabled=true
        add.isEnabled=true
        updateActions()
        return true
    }
    @objc func refresh(){
        guard !syncing else{return}
        piTimer?.invalidate()
        syncing=true;sync.isEnabled=false;add.isEnabled=false;updateActions()
        let id=UUID()
        refreshID=id
        status.stringValue="Syncing…"
        let timer=Timer(timeInterval:20,repeats:false){ [weak self] _ in
            guard let self=self,self.endRefresh(id) else{return}
            self.status.stringValue="Sync timed out. Try again."
        }
        refreshTimer=timer
        RunLoop.main.add(timer,forMode:.modalPanel)
        DispatchQueue.global(qos:.utility).async { [weak self] in
            let result=Result {try CloudImport.refresh(CloudImport.root)}
            // runModal is nested inside a main queue callback. Another main
            // queue block cannot run until it returns, but modal events can.
            RunLoop.main.perform(inModes:[.modalPanel,.default]) { [weak self] in
                guard let self=self,self.endRefresh(id) else{return}
                switch result {
                case .success(let songs):
                    let id=self.selected?.id
                    self.items=songs
                    UserDefaults.standard.set(songs.map{$0.id},forKey:"lastCloudSongIDs")
                    self.filter()
                    if let i=self.rows.firstIndex(where:{$0.id==id}){
                        self.table.selectRowIndexes(IndexSet(integer:i),byExtendingSelection:false)
                        self.table.scrollRowToVisible(i)
                    }
                    self.requestPiSync()
                case .failure(let error):
                    self.status.stringValue="Sync failed"
                    let alert=NSAlert(error:error);alert.runModal()
                }
                self.updateActions()
            }
        }
    }
    func filter(){
        let words=search.stringValue.split(whereSeparator:{$0.isWhitespace}).map(String.init)
        table.deselectAll(nil)
        rows=items.filter{item in words.allSatisfy{item.title.localizedStandardContains($0)}}
        table.reloadData()
        if !rows.isEmpty {table.scrollRowToVisible(0)}
        if syncing {status.stringValue="Syncing…"}
        else if words.isEmpty {status.stringValue="\(items.count) songs"}
        else {status.stringValue=rows.isEmpty ? "No matches" : "\(rows.count) of \(items.count) songs"}
        updateActions()
    }
    func controlTextDidChange(_ obj:Notification){filter()}
    func updateActions(){analyze.isEnabled = !syncing && selected != nil;remove.isEnabled=analyze.isEnabled}
    func tableViewSelectionDidChange(_ notification:Notification){updateActions()}
    func numberOfRows(in tableView:NSTableView)->Int{rows.count}
    func tableView(_ tableView:NSTableView,viewFor tableColumn:NSTableColumn?,row:Int)->NSView? {
        let field=NSTextField(labelWithString:rows[row].title)
        field.lineBreakMode = .byTruncatingTail
        field.toolTip=field.stringValue
        return field
    }
}

private final class SongProgress {
    let owner:NSWindow
    let sheet=NSPanel(contentRect:NSRect(x:0,y:0,width:490,height:162),styleMask:[.titled],backing:.buffered,defer:false)
    let spinner=NSProgressIndicator()
    let stage=NSTextField(wrappingLabelWithString:"Reading song files…")
    let elapsed=NSTextField(labelWithString:"Elapsed 0:00")
    var timer:Timer?
    init(_ parent:NSWindow,_ action:String,_ name:String){
        owner=parent
        let heading=NSTextField(labelWithString:action+" · "+name)
        heading.font = .boldSystemFont(ofSize:16)
        heading.lineBreakMode = .byTruncatingTail
        heading.frame=NSRect(x:76,y:108,width:390,height:26)
        spinner.style = .spinning
        spinner.isIndeterminate=true
        spinner.frame=NSRect(x:22,y:98,width:34,height:34)
        stage.frame=NSRect(x:76,y:54,width:390,height:48)
        elapsed.frame=NSRect(x:76,y:20,width:390,height:22)
        elapsed.textColor = .secondaryLabelColor
        for view in [heading,spinner,stage,elapsed] as [NSView] {sheet.contentView?.addSubview(view)}
    }
    func show(){
        owner.beginSheet(sheet)
        spinner.startAnimation(nil)
        let start=ProcessInfo.processInfo.systemUptime
        timer=Timer.scheduledTimer(withTimeInterval:1,repeats:true){ [weak self] _ in
            let seconds=Int(ProcessInfo.processInfo.systemUptime-start)
            self?.elapsed.stringValue=String(format:"Elapsed %d:%02d",seconds/60,seconds%60)
        }
    }
    func update(_ message:String){
        DispatchQueue.main.async {self.stage.stringValue=message}
    }
    func close(){
        timer?.invalidate()
        spinner.stopAnimation(nil)
        if sheet.sheetParent != nil {owner.endSheet(sheet)}
    }
}
