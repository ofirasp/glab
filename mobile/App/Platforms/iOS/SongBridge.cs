using AVFoundation;
using CoreGraphics;
using Foundation;
using PdfKit;
using System.Text.Json.Nodes;
using UIKit;
using UniformTypeIdentifiers;
using WebKit;

namespace GuitarLab.Mobile;

sealed partial class SongBridge : NSObject, IWKScriptMessageHandler
{
    [System.Runtime.InteropServices.DllImport("__Internal")]
    static extern int GLSheetMap(string path,string output);

    static readonly string Cache=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments),"SongCache");
    const string ActiveLibrary="activeSongLibrary35";
    SongStore store=new(Cache,NSUserDefaults.StandardUserDefaults.StringForKey(ActiveLibrary) ?? PhoneKey);
    const string Bookmark = "songFolderV1";
    WKWebView? web;
    UIDocumentPickerViewController? picker;
    readonly GuitarInput matcher=new();
    AVAudioPlayer? audio;
    PdfDocument? pdf;
    string folder = "";
    JsonObject? song;
    bool syncing;
    double? loopA, loopB;
    NSTimer? clock;

    void Send(string kind, JsonNode? data = null)
    {
        var packet = new JsonObject { ["type"]=kind, ["data"]=data };
        web?.EvaluateJavaScript("window.songEvent("+packet.ToJsonString()+")", (_,_)=>{});
    }
    void ReportRoute()
    {
        var route=AVAudioSession.SharedInstance().CurrentRoute;
        var ports=route.Inputs.Concat(route.Outputs).ToArray();
        var identity=string.Join("|",ports.Select(port=>port.UID));
        var key=Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(identity)));
        Send("timingRoute",new JsonObject {["key"]=key,["label"]=string.Join(" → ",ports.Select(port=>port.PortName))});
    }
    void Error(string reason) => Send("error",reason);
    // Bundled songs have stable IDs and no cloud revision or library membership.
    static readonly string DemoRoot=Path.Combine(NSBundle.MainBundle.BundlePath,"DemoSongs");
    string SongFolder(string id)
    {
        var demo=Path.Combine(DemoRoot,Guid.Parse(id).ToString("N"),"v1");
        return File.Exists(Path.Combine(demo,"song.json")) ? demo : store.Folder(id);
    }
    JsonArray PlayableSongs()
    {
        var rows=store.List();
        if(!Directory.Exists(DemoRoot))return rows;
        foreach(var dir in Directory.EnumerateDirectories(DemoRoot).Order())
        {
            var id=Path.GetFileName(dir);
            if(!Guid.TryParseExact(id,"N",out _) || !File.Exists(Path.Combine(dir,"v1","song.json")))continue;
            var demo=SongStore.Read(Path.Combine(dir,"v1","song.json"));
            var row=new JsonObject {["audio"]=true,["backing"]=true,["pages"]=demo["sheetPositions"]?.AsArray().Count ?? 1};
            row["demo"]=true;
            foreach(var key in new[]{"id","title","duration","audioHash"})row[key]=demo[key]?.DeepClone();
            rows.Add(row);
        }
        return rows;
    }
    void ListSongs() => Send("list",new JsonObject {
        ["linked"]=Linked,
        ["library"]=store.Library,
        ["songs"]=PlayableSongs()
    });
    public void DidReceiveScriptMessage(WKUserContentController controller, WKScriptMessage message)
    {
        if (!message.FrameInfo.MainFrame || message.WebView is not WKWebView view) return;
        web = view;
        try
        {
            var cmd = JsonNode.Parse(message.Body.ToString())!.AsObject();
            var value = cmd["value"];
            if(!proActive){
                if((string?)cmd["action"] is "routinePick" or "routinePaste" or "routineLink" or "routineShare"){
                    view.EvaluateJavaScript("window.routineShareDone?.();window.practiceAccess?.restrict('sharing',()=>{})",(_,_)=>{});
                    return;
                }
                if((string?)cmd["action"]=="scoreShare" && value is JsonObject score)score.Remove("routine");
            }
            switch ((string?)cmd["action"])
            {
#if IOS_SIMULATOR
                case "previewFree": SetPreviewPlan(false); break;
                case "previewPro": SetPreviewPlan(true); break;
#endif
                case "planStatus": RefreshPlan(); break;
                case "planPrices": GLPlanCommand(1); break;
                case "planMonthly": GLPlanCommand(2); break;
                case "planYearly": GLPlanCommand(3); break;
                case "planRestore": GLPlanCommand(4); break;
                case "routineReady": RoutineFiles.Ready(view); break;
                case "routinePick": RoutineFiles.Pick(); break;
                case "routinePaste":
                    if(Uri.TryCreate((string?)value,UriKind.Absolute,out var pasted)&&RoutineLinks.Accepts(pasted))
                        _=RoutineFiles.ReceiveLink(pasted);
                    else view.EvaluateJavaScript("window.receiveRoutine('')",(_,_)=>{});
                    break;
                case "scoreShare": RoutineFiles.ShareScore(value as JsonObject); break;
                case "routineLink": RoutineFiles.Share((string?)value,true); break;
                case "routineShare": RoutineFiles.Share((string?)value); break;
                case "list": ListSongs(); break;
                case "reprocess":
                case "removeSong":
                    if(!syncing && value is JsonObject request)
                        _=ImportFolder(null,request,(string?)cmd["action"]=="removeSong");
                    else Send("error","Wait for sync to finish.");
                    break;
                case "imports": if(!syncing) _=ImportFolder(null); break;
                case "addPick": AddPick((string?)value??""); break;
                case "addPaste": AddReply("paste",new JsonObject{["text"]=UIPasteboard.General.String??""}); break;
                case "addReset": if(!syncing)AddReset(); break;
                case "addSong":
                    if(!syncing && value is JsonObject staged)_=ImportFolder(null,staged:staged);
                    else Error("Sync in progress. Try again.");
                    break;
                case "import":
                    if(!syncing && value is JsonObject worded)_=ImportFolder((string)worded["name"]!,words:(string?)worded["lyrics"],copyTitle:(string?)worded["title"]);
                    else if(!syncing && value is JsonValue) _=ImportFolder((string)value!); else Send("error","Sync in progress. Try again."); break;
                case "cloudState": CloudState(); break;
                case "cloudPractice": if(value is JsonObject packet) _=CloudPractice(packet); break;
                case "choose": if (!syncing) Choose(value); else Error("Sync in progress. Try again shortly."); break;
                case "sync": if (!syncing) ResumeSync(value); break;
                case "lesson":
                    if (Uri.TryCreate((string?)value,UriKind.Absolute,out var link) && link.Scheme=="https")
                        UIApplication.SharedApplication.OpenUrl(new NSUrl(link.AbsoluteUri),new UIApplicationOpenUrlOptions(),null);
                    break;
                case "practiceSource":
                    Send("practiceSource",SongStore.PracticeSource(value!.AsObject(),id=>
                        SongStore.Read(Path.Combine(SongFolder(id),"song.json"))));
                    break;
                case "open": Open((string)value!); break;
                case "track": Track((string)value!,true); break;
                case "sharePdf":
                    if(proActive && value is JsonObject share)SharePdf(share);
                    else view.EvaluateJavaScript("window.practiceAccess.restrict('pdf',()=>{})",(_,_)=>{});
                    break;
                case "sheet": Sheet((string)value!); break;
                case "refreshRiffs":
                    if(song!=null&&Guid.TryParse((string?)song["id"],out var openId)){
                        var revision=SongFolder(openId.ToString("N"));
                        var latest=SongStore.Read(Path.Combine(revision,"song.json"));
                        if(RiffExchange.Audio(latest)==RiffExchange.Audio(song)){
                            riffRevision=revision;
                            song["riffs"]=latest["riffs"]?.DeepClone()??new JsonArray();
                            LoadLocalRiffs();
                            Send("riffList",new JsonObject{["id"]=openId.ToString("N"),["riffs"]=song["riffs"]!.DeepClone()});
                        }
                    }
                    break;
                case "riffAction": _=RiffAction(value!.AsObject()); break;
                case "imageEdit": ImageUpdate(value!.AsObject()); break;
                case "attachment": Attachment(value!.AsObject()); break;
                case "pause": Pause(); break;
                case "page": Page((int)value!); break;
                case "practiceAwake":
                    practicing=(bool)value!;
                    KeepAwake(audio?.Playing==true);
                    break;
                case "timingRoute":
                    if (GuitarInput.RecordingMode()) ReportRoute();
                    else Send("timingRoute",null);
                    break;
                case "timingClose": GuitarInput.Playback(); break;
                case "practice":
                    matcher.Stop();
                    if(value is JsonObject data && data["names"] is JsonArray targets){
                        var token=(int)data["id"]!;
                        var namesForRound=targets.Select(n=>(string)n!).Take(128).ToArray();
                        matcher.Match(new LiveChords(namesForRound,0,true, Math.Clamp((double?)data["threshold"] ?? .004,.001,.02),(bool?)data["clean"]==true),sample=>{
                            if (sample=="ready") ReportRoute();
                            Send("practice",new JsonObject {["id"]=token,["sample"]=sample});
                        });
                    }
                    break;
                case "match":
                    matcher.Stop();
                    if(value is JsonObject options && options["names"] is JsonArray names) {
                        var candidates=names.Select(n=>(string)n!).Take(128).ToArray();
                        var shift=Math.Clamp((int?)options["shift"]??0,-12,12);
                        if(LiveChords.Candidates(candidates,shift).Count==0) { Send("heard","unsupported"); break; }
                        matcher.Match(new LiveChords(candidates,shift),name=>{if(name=="ready") ReportRoute(); Send("heard",name);});
                    }
                    break;
                case "play":
                    if (audio==null) break;
                    if (audio.Playing) audio.Pause();
                    else {
                        if(!matcher.Capturing && !GuitarInput.ActivatePlayback()) { Error("Audio unavailable. Tap Play to retry."); break; }
                        if (audio.CurrentTime >= audio.Duration-.05) audio.CurrentTime=0;
                        if (!audio.Play()) Error("Could not start playback.");
                    }
                    Tick(); break;
                case "barTap":
                    if (audio!=null && song!=null)
                        Send("barTime",new JsonObject {["id"]=Path.GetFileName(Path.GetDirectoryName(folder)),["time"]=audio.CurrentTime,["tap"]=value?.DeepClone()});
                    break;
                case "seek": if (audio!=null) audio.CurrentTime=Math.Clamp((double)value!,0,audio.Duration); Tick(); break;
                case "speed": if (audio!=null) audio.Rate=(float)Math.Clamp((double)value!, .5, 1.5); break;
                case "volume": if (audio!=null) audio.Volume=(float)Math.Clamp((double)value!,0,1); break;
                case "loop":
                    loopA=(double?)value?["a"]; loopB=(double?)value?["b"]; break;
                case "close": CloseSong(); break;
            }
        }
        catch (Exception ex) { Console.WriteLine(ex.Message); Error("Could not open this item. Check the offline files and sync again."); }
    }

    void Choose(JsonNode? edits)
    {
        var host = Platform.GetCurrentUIViewController();
        if (host==null || picker!=null) {Send("cancel");return;}
        picker=new UIDocumentPickerViewController([UTTypes.Folder],false);
        // Start at the library when upgrading a user who previously picked Import.
        // This is a navigation hint only. Files must grant access to the selected URL.
        var saved=NSUserDefaults.StandardUserDefaults.DataForKey(Bookmark);
        using var previous=saved==null?null:NSUrl.FromBookmarkData(saved,0,null,out _,out _);
        if(previous?.Path is string last){
            var directory=new DirectoryInfo(last);
            if(directory.Name.Equals("Import",StringComparison.OrdinalIgnoreCase) && directory.Parent!=null)
                picker.DirectoryUrl=NSUrl.FromFilename(directory.Parent.FullName);
            else picker.DirectoryUrl=previous;
        }
        picker.WasCancelled += (_,_)=>{ picker=null; Send("cancel"); };
        picker.DidPickDocumentAtUrls += (_,args)=>{
            picker=null;
            if (args.Urls.FirstOrDefault() is NSUrl url) _=Sync(url,edits,choosing:true);
            else Error("Files couldn’t open this folder. Check access or choose another folder.");
        };
        host.PresentViewController(picker,true,null);
        WatchPicker(picker,()=>Send("cancel"));
    }
    static void WriteCatalog(string path,Action<string> action)
    {
        using var url=NSUrl.FromFilename(path);
        using var coordinator=new NSFileCoordinator();
        Exception? failed=null;
        var done=false;
        coordinator.CoordinateWrite(url,0,out var error,item=>{
            try { action(item.Path!); done=true; }
            catch(Exception ex){failed=ex;}
        });
        if(!done) throw failed ?? new IOException(error?.LocalizedDescription ?? "Catalog unavailable.");
    }
    void ProcessSong(string path) => LocalAnalysis.Run(path,Progress).GetAwaiter().GetResult();
    async Task ImportFolder(string? name,JsonObject? change=null,bool remove=false,JsonObject? staged=null,string? words=null,string? copyTitle=null)
    {
        syncing=true;
        string? importedId=null;
        processing=!remove && (change!=null || name!=null || staged!=null);
        if(processing)KeepAwake(true);
        try {
            var pro=(name!=null || staged!=null) && await HasPro();
            var data=NSUserDefaults.StandardUserDefaults.DataForKey(Bookmark);
            using var url=data==null?null:NSUrl.FromBookmarkData(data,0,null,out _,out _);
            var local=data==null && (staged!=null || change!=null);
            if(!local && (url?.Path==null || !url.StartAccessingSecurityScopedResource()))
                throw new IOException("Open Settings → Sync between devices and choose your folder again.");
            try {
                var root=local?PhoneRoot:ConnectedRoot(url!.Path!);
                if(local)CloudLibrary.Prepare(root,WriteCatalog);
                if(change!=null){
                    Send("progress",remove?"Removing song…":"Reprocessing… Keep the app open.");
                    var sid=(string)change["id"]!;
                    var hash=(string)change["revision"]!;
                    if(!store.Current(sid,hash))throw new IOException("Sync and try again.");
                    await Task.Run(()=>FolderImport.Manage(root,sid,hash,remove,ReadFile,WriteCatalog,ProcessSong));
                    if(remove){store.Forget(sid);ListSongs();}
                } else if(staged!=null){
                    Send("progress","Adding song…");
                    importedId=await Task.Run(()=>CreateStaged(root,staged,pro));
                    AddReset();
                } else if(name==null){
                    var choices=await Task.Run(()=>FolderImport.Folders(root));
                    Send("imports",new JsonObject{
                        ["details"]=await Task.Run(()=>FolderImport.Details(root,choices)),
                        ["folder"]=FolderName(root),
                        ["songs"]=new JsonArray(choices.Select(x=>(JsonNode?)JsonValue.Create(x)).ToArray())});
                    return;
                }
                else {
                    Send("progress","Importing "+Path.GetFileName(name)+"…");
                    importedId=await Task.Run(()=>FolderImport.Create(root,name,ReadFile,Mp3Seconds,PdfPages,WriteCatalog,ProcessSong,words,copyTitle,pro));
                }
            } finally {if(!local)url!.StopAccessingSecurityScopedResource();}
            if(local)await SyncPhone(importedId);
            else await Sync(url!,null,importedId);
        } catch(Exception ex){Error((staged!=null?"":change==null?"Import: ":"Song: ")+ex.Message);}
        finally {syncing=false;processing=false;KeepAwake(audio?.Playing==true);}
    }
    void ResumeSync(JsonNode? edits)
    {
        var data=NSUserDefaults.StandardUserDefaults.DataForKey(Bookmark);
        if (data==null) { Send("cancel"); return; }
        var url=NSUrl.FromBookmarkData(data,0,null,out _,out _);
        if (url==null) { Error("Open Settings → Sync between devices and choose your folder again."); return; }
        _=Sync(url,edits);
    }
    static void ReadFile(string path, Action<string> callback)
    {
        using var url=NSUrl.FromFilename(path);
        using var coordinator=new NSFileCoordinator();
        Exception? failed=null;
        bool done=false;
        coordinator.CoordinateRead(url,0,out var error, item=>{
            try { callback(item.Path!); done=true; }
            catch (Exception ex) { failed=ex; }
        });
        if (!done) throw failed ?? new IOException(error?.LocalizedDescription ?? "File unavailable");
    }
    void Progress(string text) => MainThread.BeginInvokeOnMainThread(()=>Send("progress",text));
    // A separate snapshot per writer prevents iCloud from merging unrelated clients.
    static void Exchange(string root, JsonArray catalog, JsonNode? edits, JsonArray incoming)
    {
        var dir=Path.Combine(root,"Edits");
        if (new DirectoryInfo(dir).LinkTarget!=null) throw new InvalidDataException();
        if (edits?["rows"] is JsonObject rows && rows.Count>0 &&
            Guid.TryParseExact((string?)edits["writer"],"N",out var writer))
        {
            var allowed=catalog.Select(e=>Guid.Parse((string)e!["id"]!).ToString("N")).ToHashSet();
            var local=new JsonObject();
            foreach(var row in rows)
                if(allowed.Contains(row.Key)) local[row.Key]=row.Value?.DeepClone();
            if(local.Count>0)
            {
                Directory.CreateDirectory(dir);
                var file=Path.Combine(dir,writer.ToString("N")+".json");
                if(new FileInfo(file).LinkTarget!=null) throw new InvalidDataException();
                var content=local.ToJsonString();
                using var target=NSUrl.FromFilename(file);
                using var coordinator=new NSFileCoordinator();
                bool done=false;
                Exception? failed=null;
                coordinator.CoordinateWrite(target,0,out var error,item=>{
                    try {
                        var path=item.Path!;
                        if(!File.Exists(path)||File.ReadAllText(path)!=content){
                            var tmp=path+"."+Guid.NewGuid().ToString("N")+".tmp";
                            File.WriteAllText(tmp,content);
                            File.Move(tmp,path,true);
                        }
                        done=true;
                    } catch(Exception ex){failed=ex;}
                });
                if(!done) throw failed??new IOException(error?.LocalizedDescription);
            }
        }
        if(!Directory.Exists(dir)) return;
        foreach(var file in Directory.EnumerateFiles(dir,"*.json")){
            var name=Path.GetFileNameWithoutExtension(file);
            if(name!="pi"&&!Guid.TryParseExact(name,"N",out _)) continue;
            if(new FileInfo(file).LinkTarget!=null)continue;
            ReadFile(file,path=>{
                if(new FileInfo(path).Length>16000000)throw new InvalidDataException();
                incoming.Add(SongStore.Read(path));
            });
        }
    }
    async Task Sync(NSUrl url,JsonNode? edits,string? importedId=null,bool choosing=false)
    {
        syncing=true;
        bool access=url.StartAccessingSecurityScopedResource();
        try
        {
            if (!access || url.Path==null) throw new IOException("Folder unavailable");
            Send("progress","Checking cloud folder…");
            var bookmark=url.CreateBookmarkData(NSUrlBookmarkCreationOptions.MinimalBookmark,null,null,out _);
            if(bookmark==null)throw new IOException("Unable to remember this folder.");
            var child=choosing?await Task.Run(()=>CloudLibrary.NeedsChild(url.Path)):UseChild;
            var root=CloudLibrary.Root(url.Path,child);
            var libraryKey=SongStore.LibraryKey(root);
            var target=new SongStore(Cache,libraryKey);
            if(libraryKey!=store.Library)edits=null;
            var visible=new HashSet<string>();
            int updated=0, skipped=0;
            var incoming=new JsonArray();
            var openIds=new HashSet<string>();
            if(Guid.TryParse((string?)song?["id"],out var activeId))openIds.Add(activeId.ToString("N"));
            if(Guid.TryParse(sheetKey,out var alternate))openIds.Add(alternate.ToString("N"));
            bool importedReady=false;
            bool retryEdits=false;
            var riffWriter=RiffWriter();
            string[] adopted=[];
            await Task.Run(()=>{
                if(choosing)CloudLibrary.Prepare(root,WriteCatalog);
                JsonArray? songs=null;
                try { ReadFile(Path.Combine(root,"library.json"),path=>{
                    songs=SongStore.Catalog(path);
                }); }
                catch when (!child && !File.Exists(Path.Combine(root,"library.json")) && !File.Exists(Path.Combine(root,".library.json.icloud"))) { }
                var waiting=CloudLibrary.PhoneSongs(PhoneRoot);
                if(waiting.Length>0){
                    // Keep the private library in use rather than hide its songs.
                    if(songs==null)throw new IOException("Shared library is not ready.");
                    Progress("Copying songs from this device…");
                    adopted=CloudLibrary.Adopt(PhoneRoot,root,ReadFile,WriteCatalog);
                    skipped+=waiting.Length-adopted.Length;
                    ReadFile(Path.Combine(root,"library.json"),path=>songs=SongStore.Catalog(path));
                    foreach(var id in adopted)CloudLibrary.MoveEdits(Cache,PhoneKey,libraryKey,id);
                }
                if (songs!=null)
                {
                    try { Exchange(root,songs,edits,incoming); }
                    catch(Exception ex){Console.WriteLine(ex.Message);retryEdits=true;}
                    int index=0;
                    foreach (var entry in songs)
                    {
                        index++;
                        try {
                            var id=Guid.Parse((string)entry!["id"]!).ToString("N");
                            var hash=(string)entry["sha256"]!;
                            visible.Add(id);
                            if (target.Reuse(id,hash)) { importedReady |= id==importedId; continue; }
                            Progress($"Downloading {index} of {songs.Count}");
                            ReadFile(Path.Combine(root,"Songs",id+".zip"), file=>target.Import(file,id,hash));
                            updated++;
                            importedReady |= id==importedId;
                            // An open player still holds its old immutable package. Forward
                            // newly committed timeline clocks without restarting playback.
                            if(openIds.Contains(id)){
                                var fresh=SongStore.Read(Path.Combine(target.Folder(id),"song.json"));
                                var row=new JsonObject();
                                foreach(var kind in new[]{"main","simple"}){
                                    if(fresh[kind+"Clock"] is not JsonObject clock ||
                                       fresh[kind=="main"?"chordAnalysis":"simpleChordAnalysis"]?["changes"] is not JsonArray changes)continue;
                                    var edit=clock.DeepClone();
                                    edit["value"]=new JsonObject{["audio"]=((string?)fresh["audioHash"]??(string?)fresh["audioFile"]??"").ToLowerInvariant(),["changes"]=changes.DeepClone()};
                                    row[kind+"Timeline"]=edit;
                                }
                                if(fresh["rhythmClock"] is JsonObject rc && fresh["rhythm"] is JsonObject rhythm){
                                    var mark=rc.DeepClone();
                                    mark["value"]=new JsonObject{
                                        ["audio"]=((string?)fresh["audioHash"]??(string?)fresh["audioFile"]??"").ToLowerInvariant(),
                                        ["rhythm"]=rhythm.DeepClone()};
                                    row["rhythm"]=mark;
                                }
                                if(row.Count>0)incoming.Add(new JsonObject{[id]=row});
                            }
                        } catch (Exception ex) { Console.WriteLine(ex.Message); skipped++; }
                    }
                }
                var groups=new Dictionary<string,Dictionary<string,string>>(StringComparer.OrdinalIgnoreCase);
                foreach (var file in Directory.EnumerateFiles(root))
                {
                    if (Path.GetFileName(file).StartsWith('.') || new FileInfo(file).LinkTarget!=null) continue;
                    var ext=Path.GetExtension(file).ToLowerInvariant();
                    if (ext is not (".mp3" or ".m4a" or ".wav" or ".pdf")) continue;
                    var title=Path.GetFileNameWithoutExtension(file);
                    string field=ext==".pdf" ? "pdfFile" : "audioFile";
                    if (title.EndsWith("-backing",StringComparison.OrdinalIgnoreCase) && ext!=".pdf")
                    { field="backingFile"; title=title[..^8]; }
                    else if (title.EndsWith("-original",StringComparison.OrdinalIgnoreCase)) title=title[..^9];
                    if (!groups.TryGetValue(title,out var group)) groups[title]=group=new();
                    if (!group.TryAdd(field,file) && songs==null) throw new InvalidDataException("Duplicate track");
                }
                // A managed library offers loose recordings on the Add song screen. Keep
                // showing one that was already listed until its processed song replaces it.
                if(songs!=null)foreach(var (title,files) in groups.ToArray())
                    if(songs.Any(e=>string.Equals(((string?)e!["title"])?.Normalize(),title.Normalize(),StringComparison.OrdinalIgnoreCase)) ||
                       files.Values.Any(f=>f.EndsWith(".mp3",StringComparison.OrdinalIgnoreCase)) && !target.ShowsLoose(title))
                        groups.Remove(title);
                if (songs==null && groups.Count==0 && !FolderImport.NewLibrary(root))
                    throw new IOException("No songs");
                foreach (var (title,files) in groups)
                {
                    try {
                        var local=new Dictionary<string,string>();
                        var temp=Directory.CreateTempSubdirectory();
                        try {
                            foreach (var (key,file) in files) {
                                var dest=Path.Combine(temp.FullName,Path.GetFileName(file));
                                ReadFile(file,path=>File.Copy(path,dest));
                                local[key]=dest;
                            }
                            visible.Add(target.ImportLoose(title,local));
                            updated++;
                        } finally { temp.Delete(true); }
                    } catch { skipped++; }
                }
                target.SetVisible(visible);
                if(songs!=null)try{
                    RiffExchange.Sync(root,Path.Combine(Cache,"RiffEdits",libraryKey),target,
                        songs.Select(e=>Guid.Parse((string)e!["id"]!).ToString("N")),riffWriter,ReadFile,WriteCatalog);
                }catch(Exception ex){Console.WriteLine(ex.Message);retryEdits=true;}
                if(songs!=null)try{
                    ImageExchange.Sync(root,Cache,target,songs.Select(e=>Guid.Parse((string)e!["id"]!).ToString("N")),ReadFile,WriteCatalog);
                }catch(Exception ex){Console.WriteLine(ex.Message);retryEdits=true;}
            });
            NSUserDefaults.StandardUserDefaults.SetValueForKey(bookmark,new NSString(Bookmark));
            NSUserDefaults.StandardUserDefaults.SetString(libraryKey,ActiveLibrary);
            NSUserDefaults.StandardUserDefaults.SetBool(child,ChildKey);
            NSUserDefaults.StandardUserDefaults.SetString(FolderName(root),FolderLabel);
            CloudLibrary.Release(PhoneRoot,adopted.Where(target.Has));
            bool sameLibrary=store.Library==target.Library;
            store=target;
            CloudState();
            if(sameLibrary && song!=null && updated>0)ImageUpdate();
            ListSongs();
            Send("edits",incoming);
            Send("done",new JsonObject {["imported"]=updated,["skipped"]=skipped,["retryEdits"]=retryEdits});
            if(importedReady) Send("imported",importedId);
        }
        catch (Exception ex) { Console.WriteLine(ex.Message); Error("Check folder access and wait for your files to sync, then try again."); }
        finally { if (access) url.StopAccessingSecurityScopedResource(); syncing=false; }
    }

    void Open(string id)
    {
        CloseSong();
        riffRevision=folder=SongFolder(id);
        openSongId=id;
        song=SongStore.Read(Path.Combine(folder,"song.json"));
        LoadLocalRiffs();
        LoadImages(id);
        var detail=new JsonObject {["id"]=id,["simple"]=File.Exists(Path.Combine(folder,"simple.pdf"))};
        foreach (var key in new[]{"title","duration","audioHash","mainClock","simpleClock","rhythmClock","audioFile","backingFile","vocalsFile","pdfFile","cues","timedLyrics","notes","chordAnalysis","simpleChordAnalysis","updated","rhythm","lessonUrl","images","riffs"})
            detail[key]=song[key]?.DeepClone();
        Send("song",detail);
        if (!string.IsNullOrEmpty((string?)song["audioFile"])) Track("original");
        else if (!string.IsNullOrEmpty((string?)song["backingFile"])) Track("backing");
        if (!string.IsNullOrEmpty((string?)song["pdfFile"])) Sheet("main");
    }
    void Attachment(JsonObject request)
    {
        var result=new JsonObject { ["ticket"]=request["ticket"]?.DeepClone() };
        try
        {
            var kind=(string?)request["kind"];
            if (kind is not ("images" or "riffs")) throw new InvalidDataException();
            var item=kind=="images" && request["imageKey"]!=null
                ? song![kind]!.AsArray().First(i=>(string?)i?["imageKey"]==(string?)request["imageKey"])!
                : song![kind]![(int)request["index"]!]!;
            var file=kind=="riffs" && item["devicePdf"] is JsonValue local ? SongStore.Media(RiffRoot,(string)local!) : SongStore.Media(kind=="riffs"?riffRevision:(bool?)item["pending"]==true?imageDir:imageRevision,(string)item["file"]!);
            if (kind=="images")
            {
                using var image=UIImage.FromFile(file) ?? throw new InvalidDataException();
                using var bytes=image.AsJPEG(.92f) ?? throw new InvalidDataException();
                result["image"]=Convert.ToBase64String(bytes.ToArray());
            }
            else if (Path.GetExtension(file).Equals(".txt",StringComparison.OrdinalIgnoreCase))
                result["tab"]=File.ReadAllText(file);
            else
            {
                using var document=new PdfDocument(NSUrl.FromFilename(file));
                int number=(int)request["page"]!;
                if (number<1 || number>document.PageCount) throw new InvalidDataException();
                using var page=document.GetPage(number-1) ?? throw new InvalidDataException();
                using var image=page.GetThumbnail(new CGSize(850,1100),PdfDisplayBox.Crop);
                using var bytes=image.AsJPEG(.9f) ?? throw new InvalidDataException();
                result["pages"]=(int)document.PageCount;
                result["image"]=Convert.ToBase64String(bytes.ToArray());
            }
        }
        catch (Exception ex) { Console.WriteLine(ex.Message); result["error"]="Attachment unavailable. Try syncing the library."; }
        Send("attachment",result);
    }

    void Track(string track,bool announce=false)
    {
        if (song==null) return;
        var file=(string?)song[track switch { "backing"=>"backingFile", "vocals"=>"vocalsFile", _=>"audioFile" }];
        if (string.IsNullOrEmpty(file)) return;
        var next=AVAudioPlayer.FromUrl(NSUrl.FromFilename(SongStore.Media(folder,file)));
        if (next==null) { Error("Track unavailable."); return; }
        bool resume=audio?.Playing==true;
        next.EnableRate=true;
        next.Rate=audio?.Rate??1;
        next.Volume=audio?.Volume??1;
        next.CurrentTime=Math.Min(audio?.CurrentTime??0,next.Duration);
        // A segment ending at the track boundary can finish between timer ticks.
        next.FinishedPlaying += (sender,args) => {
            if (sender==audio && args.Status && loopA is double start && loopB is double end && end>start && audio!=null) {
                audio.CurrentTime=start;
                audio.Play();
            }
        };
        next.PrepareToPlay();
        audio?.Stop(); audio?.Dispose(); audio=next;
        if (resume) audio.Play();
        Send("track",new JsonObject {["name"]=track,["announce"]=announce,["duration"]=audio.Duration});
        clock??=NSTimer.CreateRepeatingScheduledTimer(.08,_=>Tick());
        Tick();
    }
    bool keepingAwake, practicing, processing;
    void KeepAwake(bool playing)
    {
        playing |= practicing || processing;
        if (keepingAwake==playing) return;
        UIApplication.SharedApplication.IdleTimerDisabled=playing;
        keepingAwake=playing;
    }
    void Tick()
    {
        if (audio==null) return;
        if (audio.Playing && loopA is double start && loopB is double end && end>start && audio.CurrentTime>=end)
            audio.CurrentTime=start;
        KeepAwake(audio.Playing);
        Send("clock",new JsonObject {["t"]=audio.CurrentTime,["playing"]=audio.Playing});
    }
    string sheetKey="main",sheetPath="",openSongId="";
    void SharePdf(JsonObject request)
    {
        // Only share the exact PDF that PDFKit opened. Never accept a path from the web view.
        if(pdf==null || song==null || (string?)request["key"]!=sheetKey || (string?)request["id"]!=openSongId ||
            !sheetPath.EndsWith(".pdf",StringComparison.OrdinalIgnoreCase)){
            Error("Wait for the PDF to load and try again.");return;
        }
        var title=(string?)song["title"]??"Guitar Lab";
        RoutineFiles.SharePdf(sheetPath,title+(sheetKey=="simple"?" - Simple":sheetKey=="main"?"":" - Auto"));
    }
    void Sheet(string variant)
    {
        if (song==null) return;
        var dir=variant is "main" or "simple" ? folder : SongFolder(variant);
        var source=dir==folder?song:SongStore.Read(Path.Combine(dir,"song.json"));
        if (dir!=folder && (string?)source["audioHash"]!=(string?)song["audioHash"])
            throw new InvalidDataException("Different audio for this sheet");
        bool simple=variant=="simple";
        string file=simple?"simple.pdf":(string)source["pdfFile"]!;
        var sourcePath=SongStore.Media(dir,file);
        var next=new PdfDocument(NSUrl.FromFilename(sourcePath));
        if (next.PageCount==0) { next.Dispose(); Error("Unable to read sheet."); return; }
        pdf?.Dispose(); pdf=next; sheetKey=variant; sheetPath=sourcePath;
        var detail=new JsonObject { ["key"]=variant,
            ["blueChords"]=source["blueChords"]?.DeepClone(),
            ["generated"]=!simple && (string?)source["mobileSheet"]=="v1",
            ["owner"]=Guid.TryParse((string?)source["id"],out var owner)?owner.ToString("N"):null,
            ["syncAudio"]=(source["audioHash"]??source["audioFile"])?.DeepClone(),
            ["clock"]=source[simple?"simpleClock":"mainClock"]?.DeepClone(),
            ["analysis"]=source[simple?"simpleChordAnalysis":"chordAnalysis"]?.DeepClone(),
            ["cues"]=(simple ? source["simpleCues"] ?? source["cues"] : source["cues"])?.DeepClone() };
        string pattern=simple?"simple-*":Path.GetFileNameWithoutExtension(file);
        foreach (var version in new[]{"v2","v1"})
        {
            var map=Directory.GetFiles(dir,$"chords-{version}-{pattern}-continuous-v1.json").OrderDescending().FirstOrDefault();
            if (map==null) continue;
            try {
                if (JsonNode.Parse(File.ReadAllText(map)) is JsonArray positions) {
                    detail["positions"]=positions;
                    break;
                }
            } catch (System.Text.Json.JsonException) { }
        }
        // A page-specific index is more precise on PDFs with unequal page widths.
        foreach (var version in new[]{"v2","v1"})
        {
            var raw=Directory.GetFiles(dir,$"chords-{version}-{pattern}.json")
                .Where(p=>!p.EndsWith("-continuous-v1.json",StringComparison.Ordinal))
                .OrderDescending().FirstOrDefault();
            if(raw==null)continue;
            try {
                if(JsonNode.Parse(File.ReadAllText(raw)) is JsonArray pages && pages.Count==next.PageCount){
                    detail["tapPages"]=pages;
                    break;
                }
            } catch(System.Text.Json.JsonException) { }
        }
        if(detail["positions"]==null && source[simple?"simplePositions":"sheetPositions"] is JsonArray imported)
            detail["positions"]=imported.DeepClone();
        if(detail["positions"]==null && next.PageCount<=100){
            var temp=Path.Combine(Path.GetTempPath(),Guid.NewGuid().ToString("N")+".json");
            try {
                if(GLSheetMap(SongStore.Media(dir,file),temp)==0)
                    detail["positions"]=JsonNode.Parse(File.ReadAllBytes(temp));
            } finally {File.Delete(temp);}
        }
        Send("sheet",detail);
        Page(1);
    }
    void Page(int number)
    {
        if (pdf==null || number<1 || number>pdf.PageCount) return;
        using var page=pdf.GetPage(number-1);
        if (page==null) return;
        var lines=new JsonArray();
        var box=page.GetBoundsForBox(PdfDisplayBox.Crop);
        using var selection=page.GetSelection(box);
        foreach (var row in selection?.SelectionsByLine() ?? Array.Empty<PdfSelection>())
        {
            using (row)
            {
                var line=row.Text?.Trim();
                if (string.IsNullOrEmpty(line) || box.Height<=0) continue;
                var rect=row.GetBoundsForPage(page);
                double y=1-(rect.Y+rect.Height*.5-box.Y)/box.Height;
                if (y>=0 && y<=1) lines.Add(new JsonObject {["text"]=line,["y"]=y,["height"]=(double)rect.Height/box.Height,["x"]=(double)rect.X});
            }
        }
        using var image=page.GetThumbnail(new CGSize(750,1050),PdfDisplayBox.Crop);
        using var data=image.AsJPEG(.86f);
        if (data!=null) Send("page",new JsonObject {
            ["key"]=sheetKey,["lines"]=lines,["id"]=song?["id"]?.DeepClone(),["number"]=number,["total"]=(int)pdf.PageCount,["image"]=Convert.ToBase64String(data.ToArray())
        });
    }
    public bool Capturing => matcher.Capturing;
    public void Pause() { audio?.Pause(); matcher.Stop(); Tick(); }
    public void CloseSong()
    {
        matcher.Stop();
        KeepAwake(false);
        clock?.Invalidate(); clock?.Dispose(); clock=null;
        audio?.Stop(); audio?.Dispose(); audio=null;
        pdf?.Dispose(); pdf=null; sheetPath=openSongId=""; song=null; loopA=loopB=null;
    }
}
