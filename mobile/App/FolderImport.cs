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
    static readonly HashSet<string> Reserved=new(StringComparer.OrdinalIgnoreCase){
        "Import","Songs","Recovery","Edits","RiffEdits","ImageEdits","Practice"
    };
    public static string[] Folders(string root)
    {
        var names=new List<string>();
        var legacy=new DirectoryInfo(Path.Combine(root,"Import"));
        if(legacy.LinkTarget!=null)throw new IOException("Invalid Import directory.");
        if(legacy.Exists)
            names.AddRange(legacy.EnumerateDirectories().Where(d=>!d.Name.StartsWith('.') && d.LinkTarget==null)
                .Select(d=>d.Name));
        foreach(var d in new DirectoryInfo(root).EnumerateDirectories()){
            if(d.Name.StartsWith('.')||Reserved.Contains(d.Name)||d.LinkTarget!=null)continue;
            // Only show direct children that look like a song, never library internals.
            if(d.EnumerateFiles().Any(f=>f.LinkTarget==null &&
                (f.Name.EndsWith(".mp3",StringComparison.OrdinalIgnoreCase) ||
                 f.Name.EndsWith(".mp3.icloud",StringComparison.OrdinalIgnoreCase))))
                names.Add("./"+d.Name);
        }
        names.AddRange(Loose(root).Select(x=>LoosePrefix+x.Title));
        return names.OrderBy(n=>Path.GetFileName(n),StringComparer.CurrentCultureIgnoreCase).ToArray();
    }
    // Files placed directly in the library folder. "Title.mp3" pairs with "Title.txt",
    // "Title.pdf" and "Title-backing.mp3". The prefix cannot be a real directory name.
    const string LoosePrefix="*/";
    static List<(string Title,List<(string Key,string Path)> Files)> Loose(string root)
    {
        var groups=new Dictionary<string,(string Title,List<(string Key,string Path)> Files)>(StringComparer.OrdinalIgnoreCase);
        foreach(var file in new DirectoryInfo(root).EnumerateFiles()){
            if(file.LinkTarget!=null)continue;
            var leaf=file.Name;
            // A coordinated read of the logical name downloads an iCloud placeholder.
            if(leaf.StartsWith('.')&&leaf.EndsWith(".icloud",StringComparison.OrdinalIgnoreCase))leaf=leaf[1..^7];
            if(leaf.StartsWith('.'))continue;
            var stem=Path.GetFileNameWithoutExtension(leaf);
            var key=Path.GetExtension(leaf).ToLowerInvariant() switch {".mp3"=>"song.mp3",".pdf"=>"chords.pdf",".txt"=>"lyrics.txt",_=>""};
            if(key=="")continue;
            if(key=="song.mp3"&&stem.EndsWith("-backing",StringComparison.OrdinalIgnoreCase)){key="backing.mp3";stem=stem[..^8];}
            else if(key=="song.mp3"&&stem.EndsWith("-original",StringComparison.OrdinalIgnoreCase))stem=stem[..^9];
            stem=stem.Trim().Normalize();
            if(stem.Length==0)continue;
            if(!groups.TryGetValue(stem,out var group))groups[stem]=group=(stem,[]);
            group.Files.Add((key,Path.Combine(root,leaf)));
            if(key=="song.mp3")groups[stem]=(stem,group.Files); // The recording names the song.
        }
        return groups.Values.Where(g=>g.Files.Any(f=>f.Key=="song.mp3")).ToList();
    }
    static (string Title,List<(string Key,string Path)> Files) Source(string root,string name)
    {
        if(name.StartsWith(LoosePrefix,StringComparison.Ordinal))
            return Loose(root).Single(x=>x.Title==name[LoosePrefix.Length..]);
        var direct=name.StartsWith("./",StringComparison.Ordinal);
        var leafName=direct?name[2..]:name;
        var files=new List<(string,string)>();
        foreach(var file in new DirectoryInfo(direct?Path.Combine(root,leafName):Path.Combine(root,"Import",leafName)).EnumerateFiles()){
            var leaf=file.Name.ToLowerInvariant();
            if(leaf.EndsWith(".icloud")) throw new IOException("Download the folder in Files first.");
            if(leaf.StartsWith('.')) continue;
            var key=leaf switch {
                "simple.pdf"=>"simple.pdf","backing.mp3"=>"backing.mp3",
                _=>Path.GetExtension(leaf) switch {".mp3"=>"song.mp3",".pdf"=>"chords.pdf",".txt"=>"lyrics.txt",_=>""}
            };
            if(key!="")files.Add((key,file.FullName));
        }
        return (leafName,files);
    }
    // Android stages only the selected document provider files.
    internal static string[] SourceFiles(string root,string name)
    {
        if(!Folders(root).Contains(name)) throw new IOException("Choose an available song folder.");
        return Source(root,name).Files.Select(file=>file.Path).ToArray();
    }
    // Tell the import screen what accompanies each song without reading its media.
    public static JsonArray Details(string root,IEnumerable<string> names)
    {
        var rows=new JsonArray();
        foreach(var name in names){
            var row=new JsonObject{["name"]=name};
            try {
                var files=Source(root,name).Files;
                row["lyrics"]=files.Any(f=>f.Key=="lyrics.txt");
                row["pdf"]=files.Any(f=>f.Key=="chords.pdf");
            } catch(IOException){} // The import itself reports why these files are unavailable.
            rows.Add(row);
        }
        return rows;
    }
    public static bool NewLibrary(string root)
    {
        var manifest=Path.Combine(root,"library.json");
        if(File.Exists(manifest)||new FileInfo(manifest).LinkTarget!=null ||
           File.Exists(Path.Combine(root,".library.json.icloud")))return false;
        var songs=new DirectoryInfo(Path.Combine(root,"Songs"));
        // Loose song files may already be waiting in a folder prepared on a computer.
        return songs.LinkTarget==null && !(songs.Exists && songs.EnumerateFileSystemInfos().Any());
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

    public static string Create(string root,string name,Action<string,Action<string>> read,
        Func<string,double> duration,Func<string,int> pages,Action<string,Action<string>> write,Action<string>? process=null,string? words=null,string? copyTitle=null,bool pro=false)
    {
        if(!Folders(root).Contains(name)) throw new IOException("Choose an available song folder.");
        var (label,sources)=Source(root,name);
        return Add(root,copyTitle??label,sources,read,duration,pages,write,process,words,pro);
    }
    // Words typed or pasted in the app replace a lyrics file.
    public static string Add(string root,string label,IEnumerable<(string Key,string Path)> sources,Action<string,Action<string>> read,
        Func<string,double> duration,Func<string,int> pages,Action<string,Action<string>> write,Action<string>? process=null,string? words=null,bool pro=false)
    {
        var title=label.Trim().Normalize();
        if(title.Length is 0 or > 240 || title.Any(char.IsControl)) throw new IOException("Invalid song title.");
        var temp=Directory.CreateTempSubdirectory();
        try {
            var files=new Dictionary<string,string>();
            long left=500L*1024*1024;
            foreach(var (key,path) in sources){
                if(key=="lyrics.txt" && words!=null)continue;
                var dest=Path.Combine(temp.FullName,key);
                if(new FileInfo(path).LinkTarget!=null || !files.TryAdd(key,dest)) throw new IOException("Duplicate or linked file: "+key);
                read(path,p=>{
                    long size=new FileInfo(p).Length;
                    if(size==0 || (left-=size)<0 || (key=="lyrics.txt" && size>256000)) throw new IOException("Empty or oversized file.");
                    File.Copy(p,dest);
                });
            }
            // Validate supplied text files. The analyzers read lyrics.txt separately from practice notes.
            if(files.TryGetValue("lyrics.txt",out var lyrics))
                _=File.ReadAllText(lyrics,new UTF8Encoding(false,true));
            if(!string.IsNullOrWhiteSpace(words)){
                if(Encoding.UTF8.GetByteCount(words)>256000)throw new IOException("Lyrics are too long.");
                File.WriteAllText(files["lyrics.txt"]=Path.Combine(temp.FullName,"lyrics.txt"),words);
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
            File.WriteAllText(Path.Combine(temp.FullName,"song.json"),meta.ToJsonString());
            process?.Invoke(temp.FullName);
            var initialize=NewLibrary(root);
            var destDir=new DirectoryInfo(Path.Combine(root,"Songs"));
            if(destDir.LinkTarget!=null) throw new IOException("Invalid Songs directory.");
            destDir.Create();
            var stage=Path.Combine(destDir.FullName,".import-"+Guid.NewGuid().ToString("N"));
            try {
                ZipFile.CreateFromDirectory(temp.FullName,stage,CompressionLevel.NoCompression,false);
                var hash=Hash(stage);
                write(Path.Combine(root,"library.json"),path=>{
                    var create=initialize&&!File.Exists(path);
                    if(new FileInfo(path).LinkTarget!=null || (create && (File.Exists(Path.Combine(root,".library.json.icloud")) ||
                        destDir.EnumerateFiles("*.zip").Any())))throw new IOException("Wait for the shared library to download.");
                    var catalog=create?new JsonObject{["version"]=1,["songs"]=new JsonArray()}:SongStore.Read(path);
                    if((int?)catalog["version"]!=1 || catalog["songs"] is not JsonArray songs) throw new IOException("Invalid library.");
                    if(songs.Any(s=>(string?)s!["id"]==id || string.Equals(((string?)s["title"])?.Normalize(),title,StringComparison.OrdinalIgnoreCase)))
                        throw new IOException("Already in library. No files replaced.");
                    // Recheck inside the coordinated write in case another device added a song.
                    if(!pro && songs.Count>=2)
                        throw new IOException("Free includes two personal songs per library. Upgrade in Settings to add more.");
                    var target=Path.Combine(destDir.FullName,id+".zip");
                    if(File.Exists(target)) throw new IOException("Existing package. Sync and try again.");
                    (catalog["removed"] as JsonObject)?.Remove(id);
                    (catalog["pendingPiRemoval"] as JsonObject)?.Remove(id);
                    songs.Add(new JsonObject {["id"]=id,["title"]=title,["updated"]=stamp,["sha256"]=hash});
                    var tmp=path+"."+Guid.NewGuid().ToString("N")+".tmp";
                    try {
                        File.WriteAllText(tmp,catalog.ToJsonString());
                        File.Move(stage,target);
                        try { File.Move(tmp,path,!create); }
                        catch { File.Delete(target);throw; }
                    } finally { File.Delete(tmp); }
                });
            } finally {File.Delete(stage);}
            return id;
        } finally {temp.Delete(true);}
    }
}
