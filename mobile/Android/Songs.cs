using System.IO.Compression;
using Android.Media;
using System.Text.Json.Nodes;
using Path = System.IO.Path;

namespace GuitarLab.Mobile;

public sealed partial class MainActivity
{
    readonly Dictionary<string,JsonObject> demos=new();
    MediaPlayer? player;
    JsonObject? song;
    double? loopStart,loopEnd;
    float speed=1,volume=1;

    void Command(string action, JsonNode? value)
    {
        switch(action) {
            case "lesson":
                if(Uri.TryCreate((string?)value,UriKind.Absolute,out var link)&&link.Scheme=="https"&&link.Host.Length>0){
                    var intent=new Android.Content.Intent(Android.Content.Intent.ActionView,Android.Net.Uri.Parse(link.AbsoluteUri));
                    intent.AddCategory(Android.Content.Intent.CategoryBrowsable);
                    StartActivity(intent);
                }else Emit("error","Choose an HTTPS lesson link.");
                break;
            case "background": MoveTaskToBack(true);break;
#if PHONE_PREVIEW
            case "previewFree":case "previewPro":RefreshPlans(action);break;
#endif
            case "planStatus":case "planPrices":case "planRestore":case "planMonthly":case "planYearly":RefreshPlans(action);break;
            case "list":
                if(demos.Count==0)foreach(var id in Assets!.List("DemoSongs")!){
                    if(!Guid.TryParseExact(id,"N",out _))continue;
                    using var archive=ZipFile.OpenRead(ApplicationInfo!.SourceDir!);
                    using var input=archive.GetEntry($"assets/DemoSongs/{id}/v1/song.json")!.Open();
                    using var reader=new StreamReader(input);
                    demos[id]=JsonNode.Parse(reader.ReadToEnd())!.AsObject();
                }
                var list=Store.List();
                foreach(var (id,d) in demos)list.Add(new JsonObject{
                    ["id"]=id,["demo"]=true,["title"]=(string?)d["title"],["duration"]=(double?)d["duration"],
                    ["audioHash"]=(string?)d["audioHash"],["audio"]=true,["backing"]=true,
                    ["pages"]=d["sheetPositions"]!.AsArray().Count
                });
                Emit("list",new JsonObject{["library"]=ActiveKey,["linked"]=Linked,["songs"]=list});
                break;
            case "practiceSource":
                Emit("practiceSource",SongStore.PracticeSource(value!.AsObject(),id=>{
                    if(demos.TryGetValue(id,out var demo))return demo;
                    if(!Store.List().Any(row=>(string?)row!["id"]==id))throw new IOException("Unknown song");
                    return SongStore.Read(Path.Combine(Store.Folder(id),"song.json"));
                }));
                break;
            case "open":
                CloseSong();

                var sid=Guid.Parse((string)value!).ToString("N");
                if(!demos.TryGetValue(sid,out song)){
                    if(!Store.List().Any(row=>(string?)row!["id"]==sid))throw new IOException("Unknown song");
                    songDir=Store.Folder(sid);
                    song=SongStore.Read(Path.Combine(songDir,"song.json"));
                    song["id"]=sid;
                    song["simple"]=File.Exists(Path.Combine(songDir,"simple.pdf"));
                }
                song=song.DeepClone().AsObject();
                editKey=ActiveKey;
                riffRevision=songDir??"";
                LoadLocalRiffs();
                LoadImages();
                Emit("song",song.DeepClone());
                if(songDir==null||song["audioFile"]!=null)Track("original",false);
                else if(song["backingFile"]!=null)Track("backing",false);
                if(songDir==null||song["pdfFile"]!=null)Sheet("main");
                break;
            case "sheet":Sheet((string)value!);break;
            case "addPick":Pick((string?)value switch {"audio"=>PickMp3,"pdf"=>PickPdf,_=>PickText});break;
            case "addReset":Queue(()=>{if(Directory.Exists(Stage))Directory.Delete(Stage,true);});break;
            case "addPaste":
                var clip=(Android.Content.ClipboardManager?)GetSystemService(ClipboardService);
                AddReply("paste",new JsonObject{["text"]=clip?.PrimaryClip?.GetItemAt(0)?.Text??""});break;
            case "cloudState":CloudState();break;
            case "drivePick":PickDrive();break;
            case "driveConnect":ConnectDrive(value as JsonObject);break;
            case "driveDisconnect":DisconnectDrive();break;
            case "choose":choosingEdits=value as JsonObject;Pick(PickFolder);break;
            case "cloudPractice":Practice(value!.AsObject());break;
            case "sync":case "imports":case "import":case "addSong":case "removeSong":case "reprocess":
                Queue(()=>SyncLibrary(action,value),awake:action is "import" or "addSong" or "reprocess");break;
            case "page":Page((int)value!);break;
            case "track":if(song!=null)Track((string)value!,true);break;
            case "play" when foreground && player!=null:
                if(player.IsPlaying)PauseSong();
                else {
                    if(player.CurrentPosition>=player.Duration-50)player.SeekTo(0);
                    player.Start();ApplySpeed();Tick();
                }
                break;
            case "pause":PauseSong();break;
            case "seek" when player!=null:
                player.SeekTo((int)Math.Clamp((double)value!*1000,0,player.Duration));break;
            case "speed":speed=(float)Math.Clamp((double)value!,.5,1.5);ApplySpeed();break;
            case "volume":volume=(float)Math.Clamp((double)value!,0,1);player?.SetVolume(volume,volume);break;
            case "loop":loopStart=(double?)value?["a"];loopEnd=(double?)value?["b"];break;
            case "barTap" when player!=null:
                Emit("barTime",new JsonObject{["id"]=(string?)song!["id"],["time"]=player.CurrentPosition/1000d,["tap"]=value?.DeepClone()});break;
            case "close":CloseSong();break;

            case "mic":case "practice":case "match":Capture(action,value);break;
            case "practiceAwake":web.KeepScreenOn=(bool?)value==true;break;
            case "timingRoute":Emit("timingRoute",new JsonObject{["key"]="android",["label"]="Android audio"});break;
            case "routinePaste":case "routineLink":case "sharePdf":case "scoreShare":
                ShareAction(action,value);break;
            case "routineReady":routineReady=true;OfferRoutine();break;
            case "timingClose":break;
            case "refreshRiffs":RefreshRiffs();break;
            case "pickImage":ChoosePhoto((string)value!);break;
            case "imageEdit":ImageUpdate(value!.AsObject());break;
            case "riffAction":_=RiffAction(value!.AsObject());break;
            case "attachment":Attachment(value!.AsObject());break;
            default:Emit("error","This feature is not available in the Android preview yet.");break;
        }
    }

    // Only use bundled filenames. Never accept a filesystem path from a web message.
    string MediaFile(string name)
    {
        var asset=$"DemoSongs/{song!["id"]}/v1/{name}";
        var file=Path.Combine(CacheDir!.AbsolutePath,asset);
        if(!File.Exists(file)){
            Directory.CreateDirectory(Path.GetDirectoryName(file)!);
            using var archive=ZipFile.OpenRead(ApplicationInfo!.SourceDir!);
            using var input=archive.GetEntry("assets/"+asset)!.Open();
            using(var output=File.Create(file+".part")) input.CopyTo(output);
            File.Move(file+".part",file);
        }
        return file;
    }

    void Track(string name,bool announce)
    {
        bool resume=player?.IsPlaying==true;
        var next=new MediaPlayer();
        try {
            var field=name switch {"backing"=>"backingFile","vocals"=>"vocalsFile",_=>"audioFile"};
            next.SetDataSource(songDir!=null?SongStore.Media(songDir,(string)song![field]!):MediaFile(name switch {"backing"=>"backing.mp3","vocals"=>"vocals.mp3",_=>"song.mp3"}));
            next.Prepare();
        } catch (System.Exception error) {
            next.Release();
            next.Dispose();
            Android.Util.Log.Warn("GuitarLab",error.ToString());
            Emit("error","Audio could not start. Reopen the song to try again.");
            return;
        }
        var position=player?.CurrentPosition??0;
        player?.Release();player?.Dispose();player=next;
        next.SetVolume(volume,volume);
        next.SeekComplete+=(_,_)=>{if(next==player)ClockUpdate();};
        next.Completion+=(_,_)=>{
            if(next!=player)return;
            if(foreground && loopStart is double a && loopEnd>a){next.SeekTo((int)(a*1000));next.Start();Tick();}
            else ClockUpdate();
        };
        if(position>0)next.SeekTo(position);
        if(resume){next.Start();ApplySpeed();Tick();}
        Emit("track",new JsonObject{["name"]=name,["announce"]=announce,["duration"]=next.Duration/1000d});
        ClockUpdate();
    }
    void ApplySpeed(){
        if(player?.IsPlaying==true)player.PlaybackParams=player.PlaybackParams!.SetSpeed(speed)!;
    }
    int tickId;
    void Tick()
    {
        int ticket=++tickId;
        void Update(){
            if(ticket!=tickId || player?.IsPlaying!=true)return;
            if(loopStart is double a && loopEnd>a && player.CurrentPosition>=loopEnd*1000)
                player.SeekTo((int)(a*1000));
            ClockUpdate();
            web.PostDelayed(Update,100);
        }
        Update();
    }
    void ClockUpdate(){
        if(player==null)return;
        web.KeepScreenOn=player.IsPlaying;
        Emit("clock",new JsonObject{["t"]=player.CurrentPosition/1000d,["playing"]=player.IsPlaying});
    }
    void PauseSong(){
        tickId++;
        if(player?.IsPlaying==true)player.Pause();
        ClockUpdate();
    }
    void CloseSong(){
        tickId++;StopRecording();
        player?.Release();player?.Dispose();player=null;song=null;songDir=sheetPath=null;
        loopStart=loopEnd=null;speed=volume=1;web.KeepScreenOn=false;
    }

    string? songDir,sheetPath;
    string sheetKey="main";
    void Sheet(string variant){
        if(song==null)return;
        sheetKey=songDir==null?"main":variant;
        if(songDir==null){
            Emit("sheet",new JsonObject{["key"]="main",["owner"]=(string?)song["id"],["generated"]=true,
                ["blueChords"]=song["blueChords"]?.DeepClone(),["positions"]=song["sheetPositions"]?.DeepClone(),
                ["syncAudio"]=(string?)song["audioHash"],["cues"]=song["cues"]?.DeepClone(),
                ["analysis"]=song["chordAnalysis"]?.DeepClone()});
            Page(1);return;
        }
        var dir=variant is "main" or "simple"?songDir:Store.Folder(variant);
        var source=dir==songDir?song:SongStore.Read(Path.Combine(dir,"song.json"));
        if(dir!=songDir && (string?)source["audioHash"]!=(string?)song["audioHash"])throw new InvalidDataException();
        bool simple=variant=="simple";
        string file=simple?"simple.pdf":(string)source["pdfFile"]!;
        sheetPath=SongStore.Media(dir,file);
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
                if(JsonNode.Parse(File.ReadAllText(raw)) is JsonArray pages && pages.Count==AndroidAnalysis.Pages(sheetPath)){
                    detail["tapPages"]=pages;
                    break;
                }
            } catch(System.Text.Json.JsonException) { }
        }
        if(detail["positions"]==null && source[simple?"simplePositions":"sheetPositions"] is JsonArray imported)
            detail["positions"]=imported.DeepClone();

        Emit("sheet",detail);
        Page(1);
    }
    static string RenderPdf(string path,int number,out int total){
        using var pdf=new Android.Graphics.Pdf.PdfRenderer(Android.OS.ParcelFileDescriptor.Open(new Java.IO.File(path),Android.OS.ParcelFileMode.ReadOnly)!);
        total=pdf.PageCount;
        if(number<1||number>total)throw new InvalidDataException();
        using var page=pdf.OpenPage(number-1);
        using var image=Android.Graphics.Bitmap.CreateBitmap(1080,Math.Clamp((int)(1080d*page.Height/page.Width),1,3000),Android.Graphics.Bitmap.Config.Argb8888!)!;
        image.EraseColor(Android.Graphics.Color.White);
        page.Render(image,null,null,Android.Graphics.Pdf.PdfRenderMode.ForDisplay);
        using var output=new MemoryStream();
        image.Compress(Android.Graphics.Bitmap.CompressFormat.Jpeg!,90,output);
        return Convert.ToBase64String(output.ToArray());
    }
    void RenderPage(string path,string id,int number){
        var bytes=RenderPdf(path,number,out var total);
        Emit("page",new JsonObject{["id"]=id,["key"]=sheetKey,["number"]=number,["total"]=total,
            ["lines"]=new JsonArray(),["image"]=bytes});
    }
    void Page(int number)
    {
        if(song==null||number<1)return;
        string id=(string)song["id"]!;
        if(sheetPath!=null){RenderPage(sheetPath,id,number);return;}
        using var archive=ZipFile.OpenRead(ApplicationInfo!.SourceDir!);
        using var input=archive.GetEntry("assets/sheets.zip")!.Open();
        using var sheets=new ZipArchive(input,ZipArchiveMode.Read);
        int total=sheets.Entries.Count(e=>e.FullName.StartsWith(id+"/",StringComparison.Ordinal));
        if(number>total)return;
        using var page=sheets.GetEntry($"{id}/{number}.jpg")!.Open();
        using var image=new MemoryStream();
        page.CopyTo(image);
        Emit("page",new JsonObject{["id"]=id,["key"]="main",["number"]=number,["total"]=total,
            ["lines"]=new JsonArray(),["image"]=Convert.ToBase64String(image.ToArray())});
    }
}
