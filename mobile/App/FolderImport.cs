using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;

namespace GuitarLab.Mobile;

public static class FolderImport
{
    static string Hash(string file)
    {
        using var input=File.OpenRead(file);
        return Convert.ToHexStringLower(SHA256.HashData(input));
    }
    public static string[] Folders(string root)
    {
        var dir=new DirectoryInfo(Path.Combine(root,"Import"));
        if (dir.LinkTarget!=null) throw new IOException("Invalid Import directory");
        dir.Create();
        return dir.EnumerateDirectories().Where(d=>!d.Name.StartsWith('.') && d.LinkTarget==null)
            .Select(d=>d.Name).Order().ToArray();
    }
    // Hash both before processing and again under the catalog write coordinator.
    // Never replace a revision published while analysis was running.
    public static void Manage(string root,string id,string expected,bool remove,
        Action<string,Action<string>> read,Action<string,Action<string>> write,Action<string> process)
    {
        if(!Guid.TryParseExact(id,"N",out _) || expected.Length!=64 || !expected.All(Uri.IsHexDigit))
            throw new IOException("Invalid shared song.");
        var songs=Path.Combine(root,"Songs");
        var file=Path.Combine(songs,id+".zip");
        var manifest=Path.Combine(root,"library.json");
        var recovery=Path.Combine(root,"Recovery");
        if(new DirectoryInfo(songs).LinkTarget!=null || new DirectoryInfo(recovery).LinkTarget!=null ||
            new FileInfo(file).LinkTarget!=null || new FileInfo(manifest).LinkTarget!=null)
            throw new IOException("Linked files are unsupported.");
        var temp=Directory.CreateTempSubdirectory();
        var stage=Path.Combine(songs,".replace-"+Guid.NewGuid().ToString("N"));
        try {
            var stamp=DateTimeOffset.UtcNow.ToString("O");
            read(file,path=>{
                if(Hash(path)!=expected)throw new IOException("Song changed. Sync first.");
                if(remove)return;
                using var source=File.OpenRead(path);
                SongStore.Extract(source,temp.FullName);
            });
            string? digest=null;
            if(!remove){
                var meta=Path.Combine(temp.FullName,"song.json");
                var song=SongStore.Read(meta);
                if(Guid.Parse((string)song["id"]!).ToString("N")!=id || string.IsNullOrEmpty((string?)song["audioFile"]))
                    throw new IOException("This song needs an original audio track.");
                if(DateTimeOffset.TryParse((string?)song["updated"],out var previous) && previous>=DateTimeOffset.Parse(stamp))
                    throw new IOException("Check your device clock and retry.");
                song["updated"]=stamp;
                File.WriteAllText(meta,song.ToJsonString());
                process(temp.FullName);
                ZipFile.CreateFromDirectory(temp.FullName,stage,CompressionLevel.NoCompression,false);
                digest=Hash(stage);
            }
            write(manifest,path=>{
                var doc=SongStore.Read(path);
                if((int?)doc["version"]!=1 || doc["songs"] is not JsonArray rows)throw new IOException("Invalid catalog.");
                var row=rows.SingleOrDefault(x=>(string?)x?["id"]==id);
                if(row==null || (string?)row["sha256"]!=expected || Hash(file)!=expected)
                    throw new IOException("Song changed. Sync first.");
                if(remove){
                    rows.Remove(row);
                    doc["removed"]??=new JsonObject();
                    doc["removed"]![id]=stamp;
                    doc["pendingPiRemoval"]??=new JsonObject();
                    doc["pendingPiRemoval"]![id]=stamp;
                }else{
                    row["updated"]=stamp;
                    row["sha256"]=digest;
                    row["processed"]=true;
                }
                Directory.CreateDirectory(recovery);
                var backup=Path.Combine(recovery,id+"-"+Guid.NewGuid().ToString("N")+".zip");
                var tmp=path+"."+Guid.NewGuid().ToString("N")+".tmp";
                try {
                    File.WriteAllText(tmp,doc.ToJsonString());
                    File.Move(file,backup);
                    try {
                        if(!remove)File.Move(stage,file);
                        File.Move(tmp,path,true);
                    } catch {File.Move(backup,file,true);throw;}
                } finally {File.Delete(tmp);}
            });
        } finally {File.Delete(stage);temp.Delete(true);}
    }

    public static void Create(string root,string name,Action<string,Action<string>> read,
        Func<string,double> duration,Func<string,int> pages,Action<string,Action<string>> write,Action<string>? process=null)
    {
        if(!Folders(root).Contains(name)) throw new IOException("Select a folder inside Import.");
        var title=name.Trim().Normalize();
        if(title.Length is 0 or > 240 || title.Any(char.IsControl)) throw new IOException("Invalid song title.");
        var temp=Directory.CreateTempSubdirectory();
        try {
            var files=new Dictionary<string,string>();
            long left=500L*1024*1024;
            foreach(var file in new DirectoryInfo(Path.Combine(root,"Import",name)).EnumerateFiles()){
                var leaf=file.Name.ToLowerInvariant();
                if(leaf.EndsWith(".icloud")) throw new IOException("Download the folder in Files first.");
                if(leaf.StartsWith('.')) continue;
                var key=leaf switch {
                    "simple.pdf"=>"simple.pdf","backing.mp3"=>"backing.mp3",
                    _=>Path.GetExtension(leaf) switch {".mp3"=>"song.mp3",".pdf"=>"chords.pdf",".txt"=>"lyrics.txt",_=>""}
                };
                if(key=="") continue;
                var dest=Path.Combine(temp.FullName,key);
                if(file.LinkTarget!=null || !files.TryAdd(key,dest)) throw new IOException("Duplicate or linked file: "+key);
                read(file.FullName,p=>{
                    long size=new FileInfo(p).Length;
                    if(size==0 || (left-=size)<0 || (key=="lyrics.txt" && size>256000)) throw new IOException("Empty or oversized file.");
                    File.Copy(p,dest);
                });
            }
            if(!files.TryGetValue("song.mp3",out var audio)) throw new IOException("An MP3 is required.");
            if(files.ContainsKey("simple.pdf")&&!files.ContainsKey("chords.pdf")) throw new IOException("Add a main PDF before simple.pdf.");
            var audioHash=Hash(audio);
            var id=Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(title+"\n"+audioHash)))[..32];
            var stamp=DateTime.UtcNow.ToString("O");
            var meta=new JsonObject {["id"]=id,["title"]=title,["updated"]=stamp,["audioHash"]=audioHash,
                ["audioFile"]="song.mp3",["duration"]=duration(audio),["cues"]=new JsonArray()};
            if(files.TryGetValue("backing.mp3",out var backing)){duration(backing);meta["backingFile"]="backing.mp3";}
            if(files.TryGetValue("chords.pdf",out var pdf)){meta["pdfFile"]="chords.pdf";meta["pages"]=pages(pdf);}
            if(files.TryGetValue("simple.pdf",out var simple)) pages(simple);
            if(files.TryGetValue("lyrics.txt",out var lyrics))
                meta["notes"]=File.ReadAllText(lyrics,new UTF8Encoding(false,true));
            File.WriteAllText(Path.Combine(temp.FullName,"song.json"),meta.ToJsonString());
            process?.Invoke(temp.FullName);
            var destDir=new DirectoryInfo(Path.Combine(root,"Songs"));
            if(destDir.LinkTarget!=null) throw new IOException("Invalid Songs directory.");
            destDir.Create();
            var stage=Path.Combine(destDir.FullName,".import-"+Guid.NewGuid().ToString("N"));
            try {
                ZipFile.CreateFromDirectory(temp.FullName,stage,CompressionLevel.NoCompression,false);
                var hash=Hash(stage);
                write(Path.Combine(root,"library.json"),path=>{
                    var catalog=SongStore.Read(path);
                    if((int?)catalog["version"]!=1 || catalog["songs"] is not JsonArray songs) throw new IOException("Invalid library.");
                    if(songs.Any(s=>(string?)s!["id"]==id || string.Equals(((string?)s["title"])?.Normalize(),title,StringComparison.OrdinalIgnoreCase)))
                        throw new IOException("Already in library. No files replaced.");
                    var target=Path.Combine(destDir.FullName,id+".zip");
                    if(File.Exists(target)) throw new IOException("Existing package. Sync and try again.");
                    (catalog["removed"] as JsonObject)?.Remove(id);
                    (catalog["pendingPiRemoval"] as JsonObject)?.Remove(id);
                    songs.Add(new JsonObject {["id"]=id,["title"]=title,["updated"]=stamp,["sha256"]=hash});
                    var tmp=path+"."+Guid.NewGuid().ToString("N")+".tmp";
                    try {
                        File.WriteAllText(tmp,catalog.ToJsonString());
                        File.Move(stage,target);
                        try { File.Move(tmp,path,true); }
                        catch { File.Delete(target);throw; }
                    } finally { File.Delete(tmp); }
                });
            } finally {File.Delete(stage);}
        } finally {temp.Delete(true);}
    }
}
