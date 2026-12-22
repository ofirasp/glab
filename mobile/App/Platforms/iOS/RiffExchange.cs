using System.Text.Json.Nodes;
using System.Globalization;

namespace GuitarLab.Mobile;

// Immutable per-edit envelopes. A newer edit wins for its riff only.
// Pi publishes the accepted clock and reference in its normal song package.
internal static class RiffExchange
{
    internal static readonly object Gate=new();
    internal static string Audio(JsonNode song) =>
        ((string?)song["audioHash"] is {Length:>0} hash?hash:(string?)song["audioFile"]??"").ToLowerInvariant();
    internal static string Id(JsonNode p)=>Guid.Parse((string)p["id"]!).ToString("N");
    internal static (long At,string By) Clock(JsonNode? p) =>
        ((long?)p?["riffClock"]?["at"]??0,(string?)p?["riffClock"]?["by"]??"");
    static bool Later((long At,string By) a,(long At,string By) b)=>
        a.At>b.At||a.At==b.At&&string.CompareOrdinal(a.By,b.By)>0;
    internal static void Stamp(JsonObject part,string writer,long time){
        part["riffClock"]=new JsonObject{["at"]=Math.Max(time,Clock(part).At+1),["by"]=writer};
    }
    internal static bool Applies(JsonObject part,JsonNode? packaged,string audio)=>
        ((string?)part["deviceAudio"]??audio)==audio && (packaged==null||Clock(part).At==0&&Clock(packaged).At==0||Later(Clock(part),Clock(packaged)));

    internal static void Atomic(string path,string content){
        string tmp=path+"."+Guid.NewGuid().ToString("N")+".tmp";
        try{File.WriteAllText(tmp,content);File.Move(tmp,path,true);}
        finally{File.Delete(tmp);}
    }
    static void CheckPdf(byte[] pdf){
        if(pdf.Length>18000000||!pdf.AsSpan().StartsWith("%PDF-"u8))throw new InvalidDataException("Invalid riff PDF");
    }
    internal static void Sync(string root,string local,SongStore store,IEnumerable<string> ids,string writer,
        Action<string,Action<string>> read,Action<string,Action<string>> write)
    {
        var dir=Path.Combine(root,"RiffEdits");
        if(new DirectoryInfo(dir).LinkTarget!=null)throw new InvalidDataException();
        // Keep deletions separate so older readers never expect a PDF for a removal.
        var removals=new HashSet<string>();
        var remote=new Dictionary<string,Dictionary<string,(long At,string By)>>();
        if(Directory.Exists(dir))foreach(var file in Directory.EnumerateFiles(dir)){
            var fields=Path.GetFileName(file).Split('.');
            if(fields.Length!=5||fields[4] is not ("json" or "removed")||!Guid.TryParseExact(fields[0],"N",out _)||!Guid.TryParseExact(fields[1],"N",out _)||
               !Guid.TryParseExact(fields[3],"N",out _)||!long.TryParse(fields[2],NumberStyles.None,CultureInfo.InvariantCulture,out long at)
               ||at<=0||at>DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()+300000)continue;
            if(fields[4]=="removed")removals.Add(file);
            if(!remote.TryGetValue(fields[0],out var group))remote[fields[0]]=group=new();
            if(!group.TryGetValue(fields[1],out var prev)||Later((at,fields[3]),prev))group[fields[1]]=(at,fields[3]);
        }
        var errors=new List<Exception>();
        foreach(var sid in ids){
            var folder=Path.Combine(local,sid);
            var group=remote.GetValueOrDefault(sid)??new();
            if(!Directory.Exists(folder)&&group.Count==0)continue;
            try{
                var revision=store.Folder(sid);
                var song=SongStore.Read(Path.Combine(revision,"song.json"));
                string audio=Audio(song);
                if(audio.Length==0)continue;
                var parts=(song["riffs"]?.AsArray()??new JsonArray()).ToDictionary(p=>Id(p!));
                var keys=group.Keys.ToHashSet();
                if(Directory.Exists(folder))foreach(var f in Directory.EnumerateFiles(folder,"*.json"))
                    if(Guid.TryParseExact(Path.GetFileNameWithoutExtension(f),"N",out var rid))keys.Add(rid.ToString("N"));
                foreach(var rid in keys)try{
                    var path=Path.Combine(folder,rid+".json");
                    var original=parts.GetValueOrDefault(rid);
                    var prior=Clock(original);
                    var cloud=group.GetValueOrDefault(rid);
                    JsonObject? outgoing=null;
                    lock(Gate){
                        if(File.Exists(path)){
                            var edit=SongStore.Read(path);
                            if(Id(edit)!=rid)throw new InvalidDataException();
                            if(Clock(edit).At==0){
                                Stamp(edit,writer,new DateTimeOffset(File.GetLastWriteTimeUtc(path)).ToUnixTimeMilliseconds());
                                edit["deviceAudio"]=audio;
                                Atomic(path,edit.ToJsonString());
                            }
                            if(Applies(edit,original,audio)){
                                prior=Clock(edit);
                                if(Later(prior,cloud)){
                                    if((bool?)edit["removed"]==true){
                                        edit.Remove("deviceAudio");
                                        outgoing=new JsonObject{["audio"]=audio,["part"]=edit};
                                    }else{
                                    var pdf=edit["devicePdf"]!=null?SongStore.Media(folder,(string)edit["devicePdf"]!):
                                        SongStore.Media(revision,(string)edit["file"]!);
                                    var bytes=File.ReadAllBytes(pdf);CheckPdf(bytes);
                                    edit.Remove("devicePdf");edit.Remove("deviceAudio");edit.Remove("file");
                                    outgoing=new JsonObject{["audio"]=audio,["part"]=edit,["pdf"]=Convert.ToBase64String(bytes)};
                                    }
                                }
                            }
                        }
                    }
                    string FileName((long At,string By) c)=>Path.Combine(dir,$"{sid}.{rid}.{c.At}.{c.By}.json");
                    if(outgoing!=null){
                        Directory.CreateDirectory(dir);
                        write((bool?)outgoing["part"]?["removed"]==true?Path.ChangeExtension(FileName(prior),"removed"):FileName(prior),dest=>Atomic(dest,outgoing.ToJsonString()));
                    }else if(Later(cloud,prior)){
                        var source=FileName(cloud);
                        var deletion=Path.ChangeExtension(source,"removed");
                        bool removed=removals.Contains(deletion);
                        if(removed)source=deletion;
                        if(new FileInfo(source).LinkTarget!=null)throw new InvalidDataException();
                        read(source,file=>{
                            if(new FileInfo(file).Length>28000000)throw new InvalidDataException();
                            var item=SongStore.Read(file);
                            if((string?)item["audio"]!=audio)return;
                            var part=item["part"]!.AsObject();
                            if(Id(part)!=rid||Clock(part)!=cloud||removed!=((bool?)part["removed"]==true))
                                throw new InvalidDataException();
                            if(removed){
                                lock(Gate){
                                    if(File.Exists(path)&&!Later(cloud,Clock(SongStore.Read(path))))return;
                                    Directory.CreateDirectory(folder);
                                    var marker=new JsonObject{["id"]=rid,["removed"]=true,["deviceAudio"]=audio,
                                        ["riffClock"]=part["riffClock"]!.DeepClone()};
                                    Atomic(path,marker.ToJsonString());
                                }
                                return;
                            }
                            if(part["notes"] is not JsonArray notes||notes.Count>3000)
                                throw new InvalidDataException();
                            var bytes=Convert.FromBase64String((string)item["pdf"]!);CheckPdf(bytes);
                            lock(Gate){
                                if(File.Exists(path)&&!Later(cloud,Clock(SongStore.Read(path))))return;
                                Directory.CreateDirectory(folder);
                                var name=rid+"-"+cloud.At+"-"+cloud.By+".pdf";
                                File.WriteAllBytes(Path.Combine(folder,name),bytes);
                                part.Remove("file");part["devicePdf"]=name;part["deviceAudio"]=audio;
                                Atomic(path,part.ToJsonString());
                            }
                        });
                    }
                }catch(Exception ex){errors.Add(ex);}
            }catch(Exception ex){errors.Add(ex);}
        }
        if(errors.Count>0)throw new AggregateException(errors);
    }
}
