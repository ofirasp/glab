using Android.App;
using Android.Content;
using Android.Media;
using Android.Provider;
using System.Text.Json.Nodes;
using Uri=Android.Net.Uri;

namespace GuitarLab.Mobile;

public sealed partial class MainActivity
{
    const int PickFolder=60,PickMp3=61,PickPdf=62,PickText=63;
    const ActivityFlags Grants=ActivityFlags.GrantReadUriPermission|ActivityFlags.GrantWriteUriPermission;
    readonly static string PhoneKey=SongStore.LibraryKey("/unlinked");
    string PrivateRoot=>Path.Combine(FilesDir!.AbsolutePath,"PhoneLibrary");
    string Stage=>Path.Combine(CacheDir!.AbsolutePath,"AddSong");
    string LibraryCache=>Path.Combine(FilesDir!.AbsolutePath,"Library");
    ISharedPreferences Prefs=>GetSharedPreferences("library",FileCreationMode.Private)!;
    string ActiveKey=>Prefs.GetString("key",PhoneKey)!;
    SongStore Store=>new(LibraryCache,ActiveKey);
    bool Linked=>DriveLinked||Prefs.Contains("tree");
    JsonObject? choosingEdits;
    static readonly SemaphoreSlim LibraryLock=new(1,1);
    void CloudState(){
        Emit("cloudState",new JsonObject{["library"]=ActiveKey,["phone"]=PhoneKey,["linked"]=Linked,["drive"]=DriveLinked,
            ["folder"]=Prefs.GetString("label","GuitarLab"),["device"]="Android device"});
    }
    void AddReply(string kind,JsonObject? data=null){
        data??=new();data["kind"]=kind;Emit("add",data);
    }
    void UI(Action action)=>RunOnUiThread(()=>{if(!IsDestroyed&&!IsFinishing)action();});
    void Progress(string text)=>UI(()=>Emit("progress",text));
    void Queue(Action job,Action<string>? failure=null,bool awake=false){
        if(awake)web.KeepScreenOn=true;
        var turn=LibraryLock.WaitAsync();
        _=Task.Run(async()=>{
            await turn;
            try{job();}
            catch(System.Exception e){
                Android.Util.Log.Warn("GuitarLab",e.ToString());
                string msg=e is IOException or InvalidDataException?e.Message:"Could not access the files. Check the selected folder and try again.";
                UI(()=>{if(failure!=null)failure(msg);else Emit("error",msg);});
            }finally{
                LibraryLock.Release();
                if(awake)UI(()=>web.KeepScreenOn=player?.IsPlaying==true);
            }
        });
    }
    void Pick(int code){
        var folder=code==PickFolder;
        var intent=new Intent(folder?Intent.ActionOpenDocumentTree:Intent.ActionOpenDocument);
        if(folder)intent.AddFlags(Grants|ActivityFlags.GrantPersistableUriPermission|ActivityFlags.GrantPrefixUriPermission);
        else{
            intent.AddCategory(Intent.CategoryOpenable);
            intent.SetType(code switch {PickMp3=>"audio/mpeg",PickPdf=>"application/pdf",_=>"text/plain"});
        }
        if(Prefs.Contains("tree")){
            var tree=Uri.Parse(Prefs.GetString("tree",null))!;
            var initial=DocumentsContract.BuildDocumentUriUsingTree(tree,Prefs.GetString("doc",null));
            intent.PutExtra("android.provider.extra.INITIAL_URI",initial);
        }
        try{StartActivityForResult(intent,code);}
        catch(ActivityNotFoundException){if(folder)Emit("error","Install a folder provider first.");else AddReply("cancel");}
    }
    protected override void OnActivityResult(int requestCode,Result resultCode,Intent? data){
        base.OnActivityResult(requestCode,resultCode,data);
        if(requestCode==DrivePick){DriveFiles(resultCode,data);return;}
        if(requestCode==DriveConsent){DriveResult(resultCode,data);return;}
        if(requestCode==PhotoRequest){FinishPhoto(resultCode,data);return;}
        if(requestCode is <PickFolder or >PickText)return;
        if(resultCode!=Result.Ok||data?.Data is not Uri uri||uri.Scheme!="content"){
            if(requestCode==PickFolder)Emit("cancel",null);else AddReply("cancel");
            return;
        }
        if(requestCode==PickFolder){
            var edits=choosingEdits;choosingEdits=null;
            Queue(()=>{
                ContentResolver!.TakePersistableUriPermission(uri,Grants);
                try{SyncLibrary("choose",edits,uri);}
                catch{
                    if(uri.ToString()!=Prefs.GetString("tree",null))ReleaseGrant(uri);
                    throw;
                }
            });
        }else Queue(()=>{
            var file=ReceiveFile(requestCode,uri);
            UI(()=>Emit("add",file));
        },msg=>AddReply("error",new JsonObject{["text"]=msg}));
    }
    void ReleaseGrant(Uri uri){
        try{ContentResolver!.ReleasePersistableUriPermission(uri,Grants);}
        catch(System.Exception e){Android.Util.Log.Warn("GuitarLab",e.Message);}
    }
    JsonObject ReceiveFile(int code,Uri uri){
        return StageRecording(code,LibraryTree.Name(ContentResolver!,uri),(path,limit)=>LibraryTree.Copy(ContentResolver!,uri,path,limit));
    }
    JsonObject StageRecording(int code,string name,Action<string,long> download){
        Directory.CreateDirectory(Stage);
        var temp=Path.Combine(Stage,"temp");
        var result=new JsonObject{["file"]=name};
        string kind;
        try{
            download(temp,code==PickText?256000:500L*1024*1024);
            if(code==PickMp3){
                if(!name.EndsWith(".mp3",StringComparison.OrdinalIgnoreCase))throw new InvalidDataException("Choose an MP3 recording.");
                result["duration"]=AndroidAnalysis.Duration(temp);
                using var meta=new MediaMetadataRetriever();
                meta.SetDataSource(temp);
                result["artist"]=meta.ExtractMetadata(MetadataKey.Artist)??"";
                result["title"]=meta.ExtractMetadata(MetadataKey.Title)??"";
                File.Move(temp,Path.Combine(Stage,"song.mp3"),true);
                File.Delete(Path.Combine(Stage,"backing.mp3"));
                File.Delete(Path.Combine(Stage,"simple.pdf"));
                kind="audio";
            }else if(code==PickPdf){
                AndroidAnalysis.Pages(temp);
                using(var pdf=UglyToad.PdfPig.PdfDocument.Open(temp)){
                    result["readable"]=pdf.GetPages().Any(p=>!string.IsNullOrWhiteSpace(p.Text));
                    result["title"]=pdf.Information.Title??"";
                }
                File.Move(temp,Path.Combine(Stage,"chords.pdf"),true);
                File.Delete(Path.Combine(Stage,"simple.pdf"));
                kind="pdf";
            }else{
                result["text"]=File.ReadAllText(temp,new System.Text.UTF8Encoding(false,true)).TrimStart('\uFEFF');
                kind="text";
            }
            result["kind"]=kind;return result;
        }finally{File.Delete(temp);}
    }
    LibraryTree OpenTree(Uri? selected=null){
        bool google=selected==null?DriveLinked:selected.Scheme=="drive";
        var uri=selected??Uri.Parse(google?"drive://files/"+Prefs.GetString("driveRoot",null):Prefs.GetString("tree",null))!;
        var tree=new LibraryTree(ContentResolver!,uri,google?new DriveStorage(AccessToken):null);
        tree.Connect(selected!=null);
        if(selected==null&&tree.Key!=ActiveKey)throw new IOException("Choose the cloud folder again in Settings.");
        return tree;
    }
    void Practice(JsonObject packet){
        var result=new JsonObject{["library"]=(string?)packet["library"]};
        Queue(()=>{
            if(Linked && (string?)packet["library"]==ActiveKey){
                var temp=Directory.CreateTempSubdirectory();
                try{result["files"]=OpenTree().Records(temp.FullName,packet,true);}
                finally{temp.Delete(true);}
            }
            UI(()=>Emit("cloudPractice",result));
        },_=>Emit("cloudPractice",result));
    }
    static void Local(string path,Action<string> callback)=>callback(path);
    string? Modify(string action,JsonNode? value,string root,LibraryTree? cloud){
        void Analyze(string path)=>AndroidAnalysis.Process(path,Progress);
        switch(action){
            case "addSong":
                var files=new List<(string,string)>{("song.mp3",Path.Combine(Stage,"song.mp3"))};
                if((bool?)value!["pdf"]==true)files.Add(("chords.pdf",Path.Combine(Stage,"chords.pdf")));
                foreach(var key in new[]{"backing.mp3","simple.pdf"}){
                    var staged=Path.Combine(Stage,key);
                    if(File.Exists(staged)&&(key!="simple.pdf"||(bool?)value["pdf"]==true))files.Add((key,staged));
                }
                return FolderImport.Add(root,(string)value["title"]!,files,Local,AndroidAnalysis.Duration,AndroidAnalysis.Pages,Local,Analyze,(string?)value["lyrics"],HasPro);
            case "import":
                var options=value as JsonObject;
                var name=(string?)options?["name"]??(string)value!;
                cloud!.Sources(root,name);
                return FolderImport.Create(root,name,Local,AndroidAnalysis.Duration,AndroidAnalysis.Pages,Local,Analyze,
                    (string?)options?["lyrics"],(string?)options?["title"],HasPro);
            case "removeSong":case "reprocess":
                string id=Guid.Parse((string)value!["id"]!).ToString("N");
                var hash=(string)value["revision"]!;
                if(!Store.Current(id,hash))throw new IOException("Song changed. Sync and try again.");
                if(cloud!=null){
                    Directory.CreateDirectory(Path.Combine(root,"Songs"));
                    cloud.Fetch(cloud.Folder(cloud.Root,"Songs")!,id+".zip",Path.Combine(root,"Songs",id+".zip"));
                }
                FolderImport.Manage(root,id,hash,action=="removeSong",Local,Local,Analyze);
                break;
        }
        return null;
    }
    void SyncLibrary(string action,JsonNode? value,Uri? selection=null){
        var temp=Directory.CreateTempSubdirectory();
        try{
            var cloud=selection!=null||Linked?OpenTree(selection):null;
            string root=cloud==null?PrivateRoot:temp.FullName;
            var key=cloud?.Key??PhoneKey;
            var target=new SongStore(LibraryCache,key);
            if(selection?.Scheme=="drive")Progress("Connecting Google Drive…");
            if(action=="imports"){
                if(cloud==null)throw new IOException("Choose a shared folder first.");
                cloud.Sources(root,null);
                var names=FolderImport.Folders(root);
                var choices=new JsonObject{["folder"]=cloud.Label,["details"]=FolderImport.Details(root,names),
                    ["songs"]=new JsonArray(names.Select(x=>(JsonNode?)JsonValue.Create(x)).ToArray())};
                UI(()=>Emit("imports",choices));return;
            }
            var manifest=Path.Combine(root,"library.json");
            if(cloud==null)CloudLibrary.Prepare(root,Local);
            var before=cloud?.Catalog(root,selection!=null);
            var originals=SongStore.Catalog(manifest).ToDictionary(r=>Guid.Parse((string)r!["id"]!).ToString("N"),r=>(string)r!["sha256"]!);
            var adopted=cloud==null?[]:CloudLibrary.Adopt(PrivateRoot,root,Local,Local);
            if(cloud!=null&&adopted.Length!=CloudLibrary.PhoneSongs(PrivateRoot).Length)throw new IOException("Could not copy all local songs. Your local library is safe.");
            var imported=Modify(action,value,root,cloud);
            var catalog=SongStore.Catalog(manifest);
            var visible=new HashSet<string>();
            int updated=0,skipped=0;
            var incoming=new JsonArray();
            var remote=cloud?.Folder(cloud.Root,"Songs",catalog.Count>0);
            var pending=new List<(string id,string path)>();
            foreach(var row in catalog){
                string id=Guid.Parse((string)row!["id"]!).ToString("N"),hash=(string)row["sha256"]!;
                string name=id+".zip",file=Path.Combine(root,"Songs",name);
                if(!visible.Add(id))throw new IOException("Duplicate song in library.");
                bool changed=cloud!=null&&originals.GetValueOrDefault(id)!=hash;
                if(changed)pending.Add((id,file));
                if(target.Reuse(id,hash))continue;
                try{
                    if(!File.Exists(file)&&cloud!=null){
                        Directory.CreateDirectory(Path.Combine(root,"Songs"));
                        cloud.Fetch(remote!,name,file);
                    }
                    if(!changed){target.Import(file,id,hash);updated++;}
                }catch(System.Exception) when(cloud!=null&&!changed&&!adopted.Contains(id)){skipped++;}
            }
            bool retry=false;
            if(cloud!=null){
                cloud.Publish(root,before,pending,originals,visible);
                foreach(var (id,file) in pending){target.Import(file,id,LibraryTree.Hash(file));updated++;}
                foreach(var sid in adopted)CloudLibrary.MoveEdits(LibraryCache,PhoneKey,key,sid);
                try{cloud.SyncMedia(root,LibraryCache,target,visible.Where(target.Has),RiffWriter());}
                catch(System.Exception e){Android.Util.Log.Warn("GuitarLab",e.ToString());retry=true;}
                var packet=key==ActiveKey&&action is "sync" or "choose"?value as JsonObject:null;
                try{incoming=cloud.Records(root,packet,false,catalog);}
                catch(System.Exception e){Android.Util.Log.Warn("GuitarLab",e.Message);retry=true;}
            }
            target.SetVisible(visible);
            if(selection!=null){
                var old=Prefs.GetString("tree",null);
                var settings=Prefs.Edit()!.PutString("key",key)!.PutString("label",cloud!.Label)!;
                if(selection.Scheme=="drive")settings.Remove("tree")!.Remove("doc")!.PutString("driveRoot",cloud.RootId);
                else settings.Remove("driveRoot")!.PutString("tree",selection.ToString())!.PutString("doc",cloud.RootId);
                if(!settings.Commit())throw new IOException("Cannot save the folder selection.");
                if(old!=null&&old!=selection.ToString())ReleaseGrant(Uri.Parse(old)!);
            }
            if(cloud!=null)CloudLibrary.Release(PrivateRoot,adopted.Where(target.Has));
            if(action=="addSong"&&Directory.Exists(Stage))Directory.Delete(Stage,true);
            UI(()=>{
                if(selection!=null)CloudState();
                if(song!=null&&editKey==key&&cloud!=null){ImageUpdate();RefreshRiffs();}
                Command("list",null);
                Emit("edits",incoming);
                Emit("done",new JsonObject{["imported"]=updated,["skipped"]=skipped,["retryEdits"]=retry});
                if(imported!=null)Emit("imported",imported);
            });
        }finally{temp.Delete(true);}
    }
}
