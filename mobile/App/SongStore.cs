using System.IO.Compression;
using System.Security.Cryptography;
using System.Text.Json.Nodes;

namespace GuitarLab.Mobile;

// Only complete, checksum-verified revisions become visible to the player.
public sealed class SongStore(string root, string? library=null)
{
    public static JsonObject Read(string file) => JsonNode.Parse(File.ReadAllBytes(file))!.AsObject();
    static string Id(string value) => Guid.Parse(value).ToString("N");
    // Read the selected sheet without loading audio, attachments or PDF pages.
    public static JsonObject PracticeSource(JsonObject request, Func<string,JsonObject> read)
    {
        var id=Id((string)request["id"]!);
        var song=read(id);
        var sheet=(string?)request["sheet"]??"main";
        var owner=sheet is "simple" or "main"?id:Id(sheet);
        var source=owner==id?song:read(owner);
        if(owner!=id && (string?)source["audioHash"]!=(string?)song["audioHash"])
            throw new InvalidDataException("Different audio for this sheet");
        bool simple=sheet=="simple" && source["simpleChordAnalysis"]!=null;
        return new JsonObject {
            ["id"]=id,["owner"]=owner,["simple"]=simple,
            ["audio"]=(song["audioHash"]??song["audioFile"])?.DeepClone(),
            ["sheetAudio"]=(source["audioHash"]??source["audioFile"])?.DeepClone(),
            ["clock"]=source[simple?"simpleClock":"mainClock"]?.DeepClone(),
            ["changes"]=source[simple?"simpleChordAnalysis":"chordAnalysis"]?["changes"]?.DeepClone(),
            ["rhythm"]=song["rhythm"]?.DeepClone(),["rhythmClock"]=song["rhythmClock"]?.DeepClone()
        };
    }
    static string Leaf(string name) =>
        name.Length > 0 && name != "." && name != ".." && !name.Contains('/') && !name.Contains('\\')
        ? name : throw new InvalidDataException("Invalid file name");
    static string Hash(string value) =>
        value.Length == 64 && value.All(Uri.IsHexDigit) ? value : throw new InvalidDataException("Invalid revision");
    // Keep content-addressed media shared. Only the active revision and
    // membership index belong to a particular document-picker folder.
    public static string LibraryKey(string path) => Convert.ToHexStringLower(
        SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(Path.GetFullPath(path).TrimEnd('/'))));
    public string? Library => library;
    string Index => Path.Combine(root,"library-"+Hash(library!)+".json");
    string Pointer(string id) => Path.Combine(root,Id(id),library==null?"current":"current-"+Hash(library));
    public void SetVisible(IEnumerable<string> ids)
    {
        Directory.CreateDirectory(root);
        var members=new JsonArray();
        foreach(var id in ids.Select(Id).Distinct())members.Add(id);
        var temp=Index+"."+Guid.NewGuid().ToString("N");
        File.WriteAllText(temp,members.ToJsonString());
        File.Move(temp,Index,true);
    }
    public bool Reuse(string id,string revision)
    {
        if(Current(id,revision))return true;
        var dir=Path.Combine(root,Id(id),Hash(revision));
        if(!File.Exists(Path.Combine(dir,"summary.json")) || !File.Exists(Path.Combine(dir,"song.json")))return false;
        if(File.Exists(Pointer(id)))return false;
        File.WriteAllText(Pointer(id),revision);
        return true;
    }
    public bool Has(string id) => File.Exists(Pointer(Id(id)));
    static string LooseId(string title) => new Guid(SHA256.HashData(
        System.Text.Encoding.UTF8.GetBytes(title.Normalize().ToUpperInvariant()))[..16]).ToString("N");
    // Whether this library already showed an unprocessed root recording under this title.
    public bool ShowsLoose(string title)
    {
        var id=LooseId(title);
        return library!=null && File.Exists(Index) && Has(id) &&
            JsonNode.Parse(File.ReadAllText(Index))!.AsArray().Any(x=>(string?)x==id) &&
            !string.IsNullOrEmpty((string?)Read(Path.Combine(Folder(id),"song.json"))["audioFile"]);
    }
    public string Folder(string id) => Path.Combine(root, Id(id), Hash(File.ReadAllText(Pointer(id))));
    public static string Media(string directory, string name) => Path.Combine(directory,Leaf(name));
    public JsonArray List()
    {
        var result = new JsonArray();
        Directory.CreateDirectory(root);
        if(library!=null && !File.Exists(Index))return result;
        var visible=library==null ? null : JsonNode.Parse(File.ReadAllText(Index))!.AsArray()
            .Select(x=>(string)x!).ToHashSet();
        foreach (var dir in Directory.EnumerateDirectories(root))
        {
            var id = Path.GetFileName(dir);
            if (visible!=null && !visible.Contains(id))continue;
            if (!Guid.TryParseExact(id,"N",out _) || !File.Exists(Pointer(id))) continue;
            var file = Path.Combine(Folder(id),"summary.json");
            if (!File.Exists(file)) continue;
            var summary=Read(file);
            var source=Read(Path.Combine(Folder(id),"song.json"));
            foreach(var key in new[]{"lessonUrl","audioHash","pdfStem","pdfKind"})
                summary[key]=source[key]?.DeepClone();
            if(!new[]{"audioFile","pdfFile","backingFile"}.Any(k=>Path.GetFileNameWithoutExtension((string?)source[k])==k))summary["revision"]=Path.GetFileName(Folder(id));
            result.Add(summary);
        }
        return result;
    }

    public static JsonArray Catalog(string path)
    {
        var doc = Read(path);
        if ((int?)doc["version"] != 1) throw new InvalidDataException("Unsupported catalog version");
        return doc["songs"]!.AsArray();
    }
    public bool Current(string id, string hash) => File.Exists(Pointer(id)) &&
        File.ReadAllText(Pointer(id)) == hash && File.Exists(Path.Combine(Folder(id),"summary.json"));

    public void Forget(string id) { if(File.Exists(Pointer(id))) File.Delete(Pointer(id)); }

    public void Import(string path,string id,string hash)
    {
        id = Id(id);
        Hash(hash);
        using var source = File.OpenRead(path);
        if (Convert.ToHexStringLower(SHA256.HashData(source)) != hash)
            throw new InvalidDataException("Incomplete song download");
        source.Position = 0;
        Publish(id,hash,dir => Extract(source,dir));
    }

    public static void Extract(Stream source,string dir)
    {
            using var zip = new ZipArchive(source,ZipArchiveMode.Read);
            long left = 512L * 1024 * 1024;
            foreach (var entry in zip.Entries)
            {
                if ((left -= entry.Length) < 0) throw new InvalidDataException("Song too large");
                entry.ExtractToFile(Media(dir,entry.FullName));
            }
    }

    void Publish(string id,string hash,Action<string> extract)
    {
        var parent = Directory.CreateDirectory(Path.Combine(root,id)).FullName;
        var stage = Directory.CreateDirectory(Path.Combine(parent,Guid.NewGuid().ToString("N"))).FullName;
        try
        {
            extract(stage);
            var song = Read(Path.Combine(stage,"song.json"));
            if (Id((string)song["id"]!) != id) throw new InvalidDataException("Song ID mismatch");
            foreach (var field in new[]{"audioFile","backingFile","vocalsFile","pdfFile"})
                if ((string?)song[field] is {Length:>0} name && !File.Exists(Media(stage,name)))
                    throw new InvalidDataException("Missing media");
            if (File.Exists(Pointer(id)) && File.Exists(Path.Combine(Folder(id),"song.json")))
            {
                var old = Read(Path.Combine(Folder(id),"song.json"));
                if (DateTimeOffset.TryParse((string?)old["updated"],out var previous) &&
                    (!DateTimeOffset.TryParse((string?)song["updated"],out var updated) || updated <= previous)
                    && !JsonNode.DeepEquals(old,song))
                    throw new InvalidDataException("Conflicting revision kept offline");
            }
            var use = Path.Combine(stage,"library-use.json");
            var summary = File.Exists(use) ? Read(use) : new JsonObject();
            summary["id"] = id;
            foreach (var key in new[]{"title","duration","updated","pages","lessonUrl"})
                summary[key] = song[key]?.DeepClone();
            summary["backing"] = !string.IsNullOrEmpty((string?)song["backingFile"]);
            summary["audio"] = !string.IsNullOrEmpty((string?)song["audioFile"]);
            File.WriteAllText(Path.Combine(stage,"summary.json"),summary.ToJsonString());
            var version = Path.Combine(parent,hash);
            if (!Directory.Exists(version)) Directory.Move(stage,version);
            var tmp = Pointer(id)+".tmp";
            File.WriteAllText(tmp,hash);
            File.Move(tmp,Pointer(id),true);
        }
        finally { if (Directory.Exists(stage)) Directory.Delete(stage,true); }
    }

    public string ImportLoose(string title, Dictionary<string,string> files)
    {
        var id = LooseId(title);
        using var combined = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        var song = new JsonObject { ["id"]=id, ["title"]=title };
        DateTime updated = DateTime.MinValue;
        foreach (var (key,file) in files.OrderBy(pair=>pair.Key))
        {
            using var stream = File.OpenRead(file);
            combined.AppendData(System.Text.Encoding.UTF8.GetBytes(key));
            combined.AppendData(SHA256.HashData(stream));
            song[key] = key + Path.GetExtension(file);
            var time = File.GetLastWriteTimeUtc(file);
            if (time > updated) updated = time;
        }
        var hash = Convert.ToHexStringLower(combined.GetHashAndReset());
        if (Reuse(id,hash)) return id;
        song["updated"] = updated.ToString("O");
        Publish(id,hash,dir => {
            foreach (var (key,file) in files) File.Copy(file,Media(dir,(string)song[key]!));
            File.WriteAllText(Path.Combine(dir,"song.json"),song.ToJsonString());
        });
        return id;
    }
}
