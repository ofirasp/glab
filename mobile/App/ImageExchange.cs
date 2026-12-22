using System.Text.Json.Nodes;

namespace GuitarLab.Mobile;

// Keep edits outside immutable song revisions until the Mac acknowledges them
// and this device has downloaded at least the revision in that receipt.
internal static class ImageExchange
{
    static string Root(string cache,SongStore store)=>Path.Combine(cache,"ImageEdits",store.Library!);
    internal static string DirectoryFor(string cache,SongStore store,string sid)=>
        Path.Combine(Root(cache,store),Guid.Parse(sid).ToString("N"));

    internal static string Key(JsonNode item)
    {
        var name=(string?)item["name"]??"";
        if(name.StartsWith("Mobile-",StringComparison.Ordinal)&&name.EndsWith(".jpg",StringComparison.Ordinal)
            && name.Length==43 && Guid.TryParseExact(name.Substring(7,32),"N",out var phone))return phone.ToString("N");
        return Guid.Parse((string)item["id"]!).ToString("N");
    }

    internal static JsonArray List(string dir,JsonObject meta)
    {
        var result=new JsonArray();
        var ids=new HashSet<string>();
        foreach(var item in meta["images"]?.AsArray()??new JsonArray()){
            var id=Key(item!);
            if(!File.Exists(Path.Combine(dir,id+".remove")) && ids.Add(id)){
                var row=item!.DeepClone();row["imageKey"]=id;result.Add(row);
            }
        }
        if(Directory.Exists(dir))
            foreach(var file in Directory.GetFiles(dir,"*.add").OrderBy(File.GetLastWriteTimeUtc)){
                var id=Path.GetFileNameWithoutExtension(file);
                if(Guid.TryParseExact(id,"N",out _) && ids.Add(id) && !File.Exists(Path.Combine(dir,id+".remove")))
                    result.Add(new JsonObject{["imageKey"]=id,["file"]=id+".add",["pending"]=true});
            }
        return result;
    }

    static void Atomic(string file,byte[] bytes)
    {
        var tmp=file+"."+Guid.NewGuid().ToString("N")+".tmp";
        try{File.WriteAllBytes(tmp,bytes);File.Move(tmp,file,true);}
        finally{File.Delete(tmp);}
    }

    internal static void Edit(string dir,JsonArray list,JsonObject edit)
    {
        var id=Guid.Parse((string)edit["key"]!).ToString("N");
        bool exists=list.Any(i=>(string?)i?["imageKey"]==id);
        Directory.CreateDirectory(dir);
        if((bool?)edit["remove"]==true){
            if(!exists)throw new InvalidDataException();
            Atomic(Path.Combine(dir,id+".remove"),[]);
            File.Delete(Path.Combine(dir,id+".add"));
        }else{
            if(exists)return;
            if(list.Count>=30)throw new InvalidDataException("Maximum 30 images per song.");
            var bytes=Convert.FromBase64String((string)edit["jpeg"]!);
            if(bytes.Length is <12 or >8388608 || bytes[0]!=255 || bytes[1]!=216 || bytes[2]!=255)
                throw new InvalidDataException("Choose a JPEG under 8 MB.");
            Atomic(Path.Combine(dir,id+".add"),bytes);
        }
    }

    internal static void Sync(string root,string cache,SongStore store,IEnumerable<string> songs,
        Action<string,Action<string>> read,Action<string,Action<string>> write)
    {
        foreach(var sid in songs){
            var local=DirectoryFor(cache,store,sid);
            if(!Directory.Exists(local))continue;
            var cloud=Path.Combine(root,"ImageEdits",sid);
            if(new DirectoryInfo(Path.GetDirectoryName(cloud)!).LinkTarget!=null ||
               new DirectoryInfo(cloud).LinkTarget!=null)throw new IOException();
            Directory.CreateDirectory(cloud);
            foreach(var path in Directory.GetFiles(local)){
                var name=Path.GetFileName(path);
                if(Path.GetExtension(name) is not (".add" or ".remove") ||
                   !Guid.TryParseExact(Path.GetFileNameWithoutExtension(name),"N",out _))continue;
                var destination=Path.Combine(cloud,name);
                var receipt=destination+".done";
                if(new FileInfo(destination).LinkTarget!=null||new FileInfo(receipt).LinkTarget!=null)throw new IOException();
                if(File.Exists(receipt)){
                    var meta=SongStore.Read(Path.Combine(store.Folder(sid),"song.json"));
                    read(receipt,file=>{
                        if(DateTimeOffset.Parse((string)meta["updated"]!)>=DateTimeOffset.Parse((string)SongStore.Read(file)["updated"]!))
                            File.Delete(path);
                    });
                }else if(!File.Exists(destination)&&File.Exists(path)){
                    var bytes=File.ReadAllBytes(path);
                    write(destination,file=>Atomic(file,bytes));
                }
            }
        }
    }
}
