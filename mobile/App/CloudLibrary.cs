using System.Security.Cryptography;
using System.Text.Json.Nodes;

namespace GuitarLab.Mobile;

internal static class CloudLibrary
{
    public static bool NeedsChild(string parent) =>
        !new DirectoryInfo(parent).Name.Equals("GuitarLab",StringComparison.OrdinalIgnoreCase)
        && !File.Exists(Path.Combine(parent,"library.json"))
        && !File.Exists(Path.Combine(parent,".library.json.icloud"));

    public static string Root(string parent,bool child)
    {
        var root=child?Path.Combine(parent,"GuitarLab"):parent;
        if(new DirectoryInfo(root).LinkTarget!=null || new FileInfo(Path.Combine(root,"library.json")).LinkTarget!=null)
            throw new IOException("Linked folders and catalogs are unsupported.");
        return root;
    }

    public static void Prepare(string root,Action<string,Action<string>> write)
    {
        Directory.CreateDirectory(root);
        var catalog=Path.Combine(root,"library.json");
        if(!FolderImport.NewLibrary(root))return; // Includes cloud placeholders and partially synced libraries.
        write(catalog,path=>{
            if(!FolderImport.NewLibrary(root))return;
            var tmp=Path.Combine(root,".catalog-"+Guid.NewGuid().ToString("N"));
            try {
                File.WriteAllText(tmp,"{\"version\":1,\"songs\":[]}");
                File.Move(tmp,path,false);
            } finally {File.Delete(tmp);}
        });
    }

    static string Hash(string file)
    {
        using var input=File.OpenRead(file);
        return Convert.ToHexStringLower(SHA256.HashData(input));
    }
    static void Atomic(string path,JsonObject doc)
    {
        var tmp=path+"."+Guid.NewGuid().ToString("N")+".tmp";
        try {File.WriteAllText(tmp,doc.ToJsonString());File.Move(tmp,path,true);}
        finally {File.Delete(tmp);}
    }

    // Songs added without a cloud folder live in a private library with the same layout.
    public static string[] PhoneSongs(string phone)
    {
        var catalog=Path.Combine(phone,"library.json");
        return File.Exists(catalog)?SongStore.Catalog(catalog).Select(x=>(string)x!["id"]!).ToArray():[];
    }

    // Copy private songs into a connected library. Safe to repeat after an interruption:
    // the private copy stays until Release confirms the connected library can open the song.
    // An existing shared revision wins, and the differing private package goes to Recovery.
    public static string[] Adopt(string phone,string root,Action<string,Action<string>> read,Action<string,Action<string>> write)
    {
        if(PhoneSongs(phone).Length==0)return [];
        var manifest=Path.Combine(root,"library.json");
        var songs=new DirectoryInfo(Path.Combine(root,"Songs"));
        var recovery=new DirectoryInfo(Path.Combine(root,"Recovery"));
        if(songs.LinkTarget!=null||recovery.LinkTarget!=null||new FileInfo(manifest).LinkTarget!=null)
            throw new IOException("Linked files are unsupported.");
        songs.Create();
        var adopted=new List<string>();
        foreach(var entry in SongStore.Catalog(Path.Combine(phone,"library.json"))){
            var id=Guid.Parse((string)entry!["id"]!).ToString("N");
            var hash=(string)entry["sha256"]!;
            var stage=Path.Combine(songs.FullName,".import-"+Guid.NewGuid().ToString("N"));
            try {
                var source=Path.Combine(phone,"Songs",id+".zip");
                JsonNode? Row(JsonNode catalog)=>catalog["songs"]!.AsArray().FirstOrDefault(x=>Guid.Parse((string)x!["id"]!).ToString("N")==id);
                bool present=false;
                read(manifest,path=>present=(string?)Row(SongStore.Read(path))?["sha256"]==hash);
                if(!present){
                    File.Copy(source,stage);
                    if(Hash(stage)!=hash)throw new InvalidDataException("Damaged private song.");
                    write(manifest,path=>{
                        var catalog=SongStore.Read(path);
                        if((int?)catalog["version"]!=1||catalog["songs"] is not JsonArray rows)throw new IOException("Invalid library.");
                        string Backup(){
                            recovery.Create();
                            return Path.Combine(recovery.FullName,id+"-"+Guid.NewGuid().ToString("N")+".zip");
                        }
                        if(Row(catalog) is { } shared){
                            if((string?)shared["sha256"]!=hash)File.Move(stage,Backup());
                            return;
                        }
                        var target=Path.Combine(songs.FullName,id+".zip");
                        string? previous=null;
                        if(File.Exists(target))File.Move(target,previous=Backup());
                        (catalog["removed"] as JsonObject)?.Remove(id);
                        (catalog["pendingPiRemoval"] as JsonObject)?.Remove(id);
                        rows.Add(entry.DeepClone());
                        File.Move(stage,target);
                        try {Atomic(path,catalog);}
                        catch {
                            File.Delete(target);
                            if(previous!=null)File.Move(previous,target);
                            throw;
                        }
                    });
                }
                adopted.Add(id);
            } catch(Exception ex) when(ex is IOException or InvalidDataException or UnauthorizedAccessException){Console.WriteLine(ex.Message);}
            finally {File.Delete(stage);}
        }
        return adopted.ToArray();
    }

    public static void Release(string phone,IEnumerable<string> ids)
    {
        var catalog=Path.Combine(phone,"library.json");
        var remove=ids.ToHashSet();
        if(remove.Count==0||!File.Exists(catalog))return;
        var doc=SongStore.Read(catalog);
        var rows=doc["songs"]!.AsArray();
        foreach(var row in rows.Where(x=>remove.Contains((string)x!["id"]!)).ToArray())rows.Remove(row);
        Atomic(catalog,doc);
        foreach(var id in remove)File.Delete(Path.Combine(phone,"Songs",id+".zip"));
    }

    // Unsent riffs and images are kept per library outside immutable song packages.
    public static void MoveEdits(string cache,string from,string to,string id)
    {
        foreach(var kind in new[]{"RiffEdits","ImageEdits"}){
            var source=Path.Combine(cache,kind,from,id);
            if(!Directory.Exists(source))continue;
            var target=Directory.CreateDirectory(Path.Combine(cache,kind,to,id)).FullName;
            foreach(var file in Directory.EnumerateFiles(source)){
                var dest=Path.Combine(target,Path.GetFileName(file));
                if(!File.Exists(dest))File.Copy(file,dest);
            }
            Directory.Delete(source,true);
        }
    }

    // Each installation owns one file. A cloud provider can deliver devices' updates in any order.
    public static JsonArray Exchange(string root,JsonObject packet,Action<string,Action<string>> read,
        Action<string,Action<string>> write)
    {
        if(!Guid.TryParseExact((string?)packet["writer"],"N",out var writer) ||
            packet["rows"] is not JsonObject rows)throw new InvalidDataException();
        const int limit=4*1024*1024;
        var dir=new DirectoryInfo(Path.Combine(root,"Practice"));
        if(dir.LinkTarget!=null || !Directory.Exists(root))throw new IOException();
        dir.Create();
        var mine=Path.Combine(dir.FullName,writer.ToString("N")+".json");
        var result=new JsonArray();
        long total=0;
        var json=rows.ToJsonString();
        if(System.Text.Encoding.UTF8.GetByteCount(json)>limit)throw new InvalidDataException();
        bool changed=true;
        foreach(var item in dir.EnumerateFiles()){
            var name=item.Name;
            if(name.StartsWith('.') && name.EndsWith(".icloud"))name=name[1..^7];
            if(!name.EndsWith(".json") || !Guid.TryParseExact(name[..^5],"N",out _))continue;
            if(item.LinkTarget!=null)throw new IOException();
            var file=Path.Combine(dir.FullName,name);
            read(file,path=>{
                var info=new FileInfo(path);
                if(info.LinkTarget!=null || info.Length>limit || (total+=info.Length)>limit*5)throw new InvalidDataException();
                var text=File.ReadAllText(path);
                if(file==mine)changed=text!=json;
                result.Add(JsonNode.Parse(text)!.AsObject());
            });
        }
        if(changed && rows.Count>0)write(mine,path=>{
            if(new FileInfo(path).LinkTarget!=null)throw new IOException();
            var tmp=Path.Combine(dir.FullName,"."+Guid.NewGuid().ToString("N"));
            try {File.WriteAllText(tmp,json);File.Move(tmp,path,true);}
            finally {File.Delete(tmp);}
        });
        return result;
    }
}
