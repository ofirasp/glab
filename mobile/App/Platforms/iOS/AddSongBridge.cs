using AVFoundation;
using Foundation;
using PdfKit;
using System.Text.Json.Nodes;
using UIKit;
using UniformTypeIdentifiers;

namespace GuitarLab.Mobile;

// Add a song from files on this device. Without a cloud folder it goes to a private
// library with the same layout, and Sync copies it when a folder is connected.
sealed partial class SongBridge
{
    static readonly string PhoneRoot=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments),"PhoneLibrary");
    // The app container path changes with updates, so this key must not depend on it.
    static readonly string PhoneKey=SongStore.LibraryKey("/unlinked");
    static readonly string AddRoot=Path.Combine(Path.GetTempPath(),"AddSong");
    static bool Linked=>NSUserDefaults.StandardUserDefaults.DataForKey(Bookmark)!=null;

    void AddReply(string kind,JsonObject? data=null)
    {
        data??=new JsonObject();
        data["kind"]=kind;
        Send("add",data);
    }
    void AddReset()
    {
        try{if(Directory.Exists(AddRoot))Directory.Delete(AddRoot,true);}catch(IOException ex){Console.WriteLine(ex.Message);}
    }
    // Apple's file browser is a separate process. If it crashes, the picker can close
    // without reporting a choice or a cancel, which would leave the app waiting forever.
    async void WatchPicker(UIDocumentPickerViewController shown,Action closed)
    {
        do await Task.Delay(700); while(ReferenceEquals(picker,shown)&&shown.PresentingViewController!=null);
        // A normal choice can arrive just after the picker leaves the screen.
        await Task.Delay(700);
        if(!ReferenceEquals(picker,shown))return;
        picker=null;
        closed();
    }
    void AddPick(string kind)
    {
        var host=Platform.GetCurrentUIViewController();
        if(host==null||picker!=null){AddReply("cancel");return;}
        UTType type=kind switch{"audio"=>UTType.CreateFromExtension("mp3")??UTTypes.Audio,"pdf"=>UTTypes.Pdf,_=>UTTypes.PlainText};
        picker=new UIDocumentPickerViewController([type],true);
        picker.WasCancelled+=(_,_)=>{picker=null;AddReply("cancel");};
        picker.DidPickDocumentAtUrls+=(_,args)=>{
            picker=null;
            if(args.Urls.FirstOrDefault()?.Path is string path)_=AddReceive(kind,path);
            else AddReply("cancel");
        };
        host.PresentViewController(picker,true,null);
        WatchPicker(picker,()=>AddReply("cancel"));
    }
    async Task AddReceive(string kind,string path)
    {
        try{AddReply(kind,await Task.Run(()=>kind=="audio"?AddAudio(path):AddWords(path)));}
        catch(Exception ex){
            Console.WriteLine(ex.Message);
            AddReply("error",new JsonObject{["text"]=ex is InvalidDataException?ex.Message:"Could not read this file. Choose another one."});
        }
        finally{
            // The picker supplies a temporary copy.
            try{File.Delete(path);}catch(Exception ex) when(ex is IOException or UnauthorizedAccessException){}
        }
    }
    static string Stage(string path,string name)
    {
        Directory.CreateDirectory(AddRoot);
        var dest=Path.Combine(AddRoot,name);
        File.Copy(path,dest,true);
        return dest;
    }
    static JsonObject AddAudio(string path)
    {
        using var url=NSUrl.FromFilename(path);
        double seconds;
        using(var player=AVAudioPlayer.FromUrl(url))seconds=player?.Duration??0;
        if(!path.EndsWith(".mp3",StringComparison.OrdinalIgnoreCase)||seconds<=0)throw new InvalidDataException("This file isn’t a playable MP3.");
        if(seconds>900)throw new InvalidDataException("Choose a recording of 15 minutes or less.");
        string title="",artist="";
        using(var asset=AVAsset.FromUrl(url))
            foreach(var item in asset.CommonMetadata){
                if(item.CommonKey==AVMetadata.CommonKeyTitle)title=item.StringValue??"";
                else if(item.CommonKey==AVMetadata.CommonKeyArtist)artist=item.StringValue??"";
            }
        Stage(path,"song.mp3");
        return new JsonObject{["file"]=Path.GetFileName(path),["title"]=title.Trim(),["artist"]=artist.Trim(),["duration"]=seconds};
    }
    static JsonObject AddWords(string path)
    {
        var result=new JsonObject{["file"]=Path.GetFileName(path)};
        if(path.EndsWith(".pdf",StringComparison.OrdinalIgnoreCase)){
            using var doc=new PdfDocument(NSUrl.FromFilename(path));
            if(doc.PageCount==0)throw new InvalidDataException("This PDF can’t be opened.");
            // The import reads the words by their position on the page. Text order here is unreliable.
            result["readable"]=!string.IsNullOrWhiteSpace(doc.Text);
            result["title"]=doc.DocumentAttributes?["Title"]?.ToString()??"";
            Stage(path,"chords.pdf");
        }else{
            if(new FileInfo(path).Length>256000)throw new InvalidDataException("This text file is too large.");
            try{result["text"]=new System.Text.UTF8Encoding(false,true).GetString(File.ReadAllBytes(path)).TrimStart('\uFEFF');}
            catch(System.Text.DecoderFallbackException){throw new InvalidDataException("Save this text file as UTF-8, or paste the lyrics.");}
        }
        return result;
    }
    static double Mp3Seconds(string file)
    {
        using var player=AVAudioPlayer.FromUrl(NSUrl.FromFilename(file));
        return player?.Duration>0 ? player.Duration : throw new IOException("Invalid MP3.");
    }
    static int PdfPages(string file)
    {
        using var doc=new PdfDocument(NSUrl.FromFilename(file));
        return doc.PageCount>0 ? (int)doc.PageCount : throw new IOException("Invalid PDF.");
    }
    string CreateStaged(string root,JsonObject request,bool pro)
    {
        var files=new List<(string,string)>{("song.mp3",Path.Combine(AddRoot,"song.mp3"))};
        if((bool?)request["pdf"]==true)files.Add(("chords.pdf",Path.Combine(AddRoot,"chords.pdf")));
        if(files.Any(f=>!File.Exists(f.Item2)))throw new IOException("Choose the files again.");
        return FolderImport.Add(root,(string)request["title"]!,files,ReadFile,Mp3Seconds,PdfPages,WriteCatalog,ProcessSong,(string?)request["lyrics"],pro);
    }
    // Publish the private library to the player. Its packages need no cloud exchange.
    async Task SyncPhone(string? importedId)
    {
        int updated=0,skipped=0;
        var ready=false;
        var target=new SongStore(Cache,PhoneKey);
        await Task.Run(()=>{
            var visible=new HashSet<string>();
            foreach(var entry in SongStore.Catalog(Path.Combine(PhoneRoot,"library.json")))
                try{
                    var id=Guid.Parse((string)entry!["id"]!).ToString("N");
                    var hash=(string)entry["sha256"]!;
                    visible.Add(id);
                    if(!target.Reuse(id,hash)){
                        target.Import(Path.Combine(PhoneRoot,"Songs",id+".zip"),id,hash);
                        updated++;
                    }
                    ready|=id==importedId;
                }catch(Exception ex){Console.WriteLine(ex.Message);skipped++;}
            target.SetVisible(visible);
            // Replaced and removed private packages have no other device to recover them.
            var recovery=Path.Combine(PhoneRoot,"Recovery");
            if(Directory.Exists(recovery))Directory.Delete(recovery,true);
        });
        store=target;
        ListSongs();
        Send("done",new JsonObject{["imported"]=updated,["skipped"]=skipped,["retryEdits"]=false});
        if(ready)Send("imported",importedId);
    }
}
