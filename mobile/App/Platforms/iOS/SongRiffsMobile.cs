using System.Text.Json.Nodes;
using System.Runtime.InteropServices;

namespace GuitarLab.Mobile;

#if ANDROID
public sealed partial class MainActivity
#else
sealed partial class SongBridge
#endif
{
#if !ANDROID
    [DllImport("__Internal")]
    static extern int GLScanRiff(string input,string output);


    string RiffRoot => Path.Combine(Cache,"RiffEdits",store.Library ?? "offline",Path.GetFileName(Path.GetDirectoryName(folder))!);
    static string RiffWriter(){
        var defaults=Foundation.NSUserDefaults.StandardUserDefaults;
        var writer=defaults.StringForKey("riffWriter");
        if(Guid.TryParseExact(writer,"N",out _))return writer!;
        writer=Guid.NewGuid().ToString("N");
        defaults.SetString(writer,"riffWriter");
        return writer;
    }
#endif
    string riffRevision="";
    static string RiffKey(JsonNode part)=>Guid.Parse((string)part["id"]!).ToString("N");

    void LoadLocalRiffs()
    {
        if(!Directory.Exists(RiffRoot))return;
        var parts=(JsonArray)(song!["riffs"]??=new JsonArray());
        foreach(var path in Directory.EnumerateFiles(RiffRoot,"*.json").Order())
        {
            try{
                var part=SongStore.Read(path);
                var i=parts.Select((p,k)=>(p,k)).FirstOrDefault(x=>RiffKey(x.p!)==RiffKey(part));
                if(!RiffExchange.Applies(part,i.p,RiffExchange.Audio(song!)))continue;
                if((bool?)part["removed"]==true){if(i.p!=null)parts.RemoveAt(i.k);continue;}
                if(i.p==null)parts.Add(part);else parts[i.k]=part;
            }catch(Exception ex){Console.WriteLine(ex.Message);}
        }
    }

    static JsonArray ParseTab(string tab,int meter,out TextTabDraft.Document doc)
    {
        doc=TextTabDraft.Read(tab,meter);
        var notes=new JsonArray();
        foreach(var n in doc.Notes)
            notes.Add(new JsonObject{["beat"]=n.Beat,["string"]=n.String,["fret"]=n.Fret,["length"]=n.Length,["technique"]=n.Technique,
                ["spot"]=new JsonObject{["x"]=n.X,["y"]=n.Y,["width"]=n.Width,["height"]=n.Height,["page"]=n.Page}});
        return notes;
    }

    static string WriteTab(JsonArray notes,int meter)=>TextTabDraft.Write(notes.Select(n=>new TextTabDraft.Note(
        (double)n!["beat"]!,(int)n["string"]!,(int)n["fret"]!,(double)n["length"]!,(string?)n["technique"]??"",1,0,0,0,0)),meter);

    async Task RiffAction(JsonObject request)
    {
        var reply=new JsonObject{["ticket"]=request["ticket"]?.DeepClone()};
        string? tmp=null;
        try{
            var owner=song ?? throw new InvalidOperationException();
            var meter=(int)request["meter"]!;
            if(meter<1||meter>12)throw new ArgumentException("Choose 1–12 beats per bar.");
            var action=(string)request["op"]!;
            if(action=="parse"){
                reply["notes"]=ParseTab((string)request["text"]!,meter,out _);
            }else if(action=="scan"){
                tmp=Path.Combine(Path.GetTempPath(),Guid.NewGuid().ToString("N"));
                var photo=(string)request["photo"]!;
                if(photo.Length>12000000)throw new ArgumentException("Choose a smaller image.");
                await Task.Run(()=>{
                    File.WriteAllBytes(tmp,Convert.FromBase64String(photo));
                    if(GLScanRiff(tmp,tmp+".pdf")!=0)throw new ArgumentException("Could not read the image. Choose a clear tab or paste text.");
                });
                reply["glyphs"]=JsonNode.Parse(File.ReadAllText(tmp+".pdf.json"));
                reply["scan"]=Path.GetFileName(tmp);
                File.Delete(tmp);
                File.Delete(tmp+".pdf.json");
                tmp=null;
            }else if(action=="remove"){
                var id=Guid.Parse((string)request["id"]!).ToString("N");
                var parts=owner["riffs"]!.AsArray();
                var existing=parts.FirstOrDefault(p=>RiffKey(p!)==id);
                if(existing==null || Guid.Parse((string)owner["id"]!)!=Guid.Parse((string)request["song"]!))
                    throw new ArgumentException("Reopen the song and try again.");
                var marker=new JsonObject{["id"]=id,["removed"]=true,["deviceAudio"]=RiffExchange.Audio(owner),
                    ["riffClock"]=existing["riffClock"]?.DeepClone()};
                lock(RiffExchange.Gate){
                    Directory.CreateDirectory(RiffRoot);
                    var path=Path.Combine(RiffRoot,id+".json");
                    if(File.Exists(path)&&RiffExchange.Clock(SongStore.Read(path)).At>RiffExchange.Clock(existing).At)
                        throw new ArgumentException("This riff changed. Reopen it and try again.");
                    RiffExchange.Stamp(marker,RiffWriter(),DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
                    RiffExchange.Atomic(path,marker.ToJsonString());
                }
                parts.Remove(existing);
                reply["removed"]=request["id"]!.DeepClone();
                if(existing["devicePdf"] is JsonValue old)
                    try{File.Delete(SongStore.Media(RiffRoot,(string)old!));}catch(Exception ex){Console.WriteLine(ex.Message);}
            }else if(action=="save"){
                var part=request["part"]!.AsObject();
                var id=RiffKey(part);
                var parts=(JsonArray)(owner["riffs"]??=new JsonArray());
                var existing=parts.FirstOrDefault(p=>RiffKey(p!)==id);
                if(existing==null && parts.Count>=40)throw new ArgumentException("Use up to 40 riffs per song.");
                if(existing==null && parts.Any(r=>string.Equals((string?)r?["name"],(string?)part["name"],StringComparison.OrdinalIgnoreCase)))
                    throw new ArgumentException("This riff name already exists. Edit it or choose a new name.");
                var notes=part["notes"]!.AsArray();
                if(notes.Count>3000||notes.Any(n=>(double)n!["beat"]! is <0 or >10000))throw new ArgumentException("Check note count and beats.");
                Directory.CreateDirectory(RiffRoot);
                var file=Guid.NewGuid().ToString("N")+".pdf";
                var pdf=Path.Combine(RiffRoot,file);
                var scan=(string?)request["scan"];
                var rewrite=(bool?)request["rewrite"]==true;
                if(rewrite)part["tabText"]=WriteTab(notes,meter);
                if(scan!=null){
                    var src=Path.Combine(Path.GetTempPath(),Guid.ParseExact(scan,"N").ToString("N")+".pdf");
                    File.Copy(src,pdf);
                    part["devicePdf"]=file;
                    part["pages"]=1;
                    part["textBased"]=false;
                }else if((bool?)part["textBased"]==true && (rewrite||existing==null||(string?)existing["tabText"]!=(string?)part["tabText"])){
                    var parsed=ParseTab((string)part["tabText"]!,meter,out var doc);
                    if(rewrite){
                        for(int i=0;i<notes.Count;i++)
                            notes[i]!["spot"]=i<parsed.Count?parsed[i]!["spot"]?.DeepClone():null;
                    }
                    File.WriteAllBytes(pdf,doc.Pdf);
                    part["devicePdf"]=file;
                    part["pages"]=doc.Pages;
                }
                if(part["devicePdf"]==null){
                    File.Copy(SongStore.Media(riffRevision,(string)existing!["file"]!),pdf);
                    part["devicePdf"]=file;
                }
                part["id"]=Guid.Parse(id).ToString();
                part["deviceAudio"]=RiffExchange.Audio(owner);
                var path=Path.Combine(RiffRoot,id+".json");
                lock(RiffExchange.Gate){
                    part["riffClock"]=existing?["riffClock"]?.DeepClone();
                    RiffExchange.Stamp(part,RiffWriter(),DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
                    RiffExchange.Atomic(path,part.ToJsonString());
                }

                if(existing==null)parts.Add(part.DeepClone());else parts[parts.IndexOf(existing)]=part.DeepClone();
                reply["saved"]=part.DeepClone();
                if(existing?["devicePdf"] is JsonValue old && (string?)old!=(string?)part["devicePdf"]){
                    try{File.Delete(SongStore.Media(RiffRoot,(string)old!));}catch(IOException){}
                }
            }
        }catch(Exception ex){reply["error"]=ex is ArgumentException?ex.Message:"Could not complete the riff edit. Check the source and retry.";}
        finally{
            if(tmp!=null)foreach(var suffix in new[]{"",".pdf",".pdf.json"})try{File.Delete(tmp+suffix);}catch(IOException){}
            Send("riffResult",reply);
        }
    }
}
