using System.Text;
using System.Text.Json.Nodes;
public static partial class SongLibrary
{
    public sealed record RiffSpot(int Page,double X,double Y,double Width,double Height);
    public sealed record RiffNote(double Beat,int String,int Fret,double Length=1,string Technique="",RiffSpot? Spot=null);
    public sealed record RiffPart(Guid Id,string Name,string File,int Pages,double Start,double Bpm,int BeatsPerBar,List<RiffNote> Notes,int Revision=1,double End=0,bool Reviewed=false,int DraftVersion=0,string ExtractionMessage="",string TabText="",bool TextBased=false,EditClock? RiffClock=null);
    public sealed record RiffEdit(int Revision,string Name,double Start,double Bpm,int BeatsPerBar,List<RiffNote> Notes,double End,bool Reviewed);
    static EditClock NextRiffClock(EditClock? prior) =>
        new(Math.Max(DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),(prior?.At??0)+1),"pi");
    static void ValidateRiff(Song song,int pages,RiffEdit edit)
    {
            if(!double.IsFinite(edit.End)||edit.End<=edit.Start||edit.End>song.Duration||!double.IsFinite(edit.Start)||edit.Start<0||edit.Start>song.Duration||!double.IsFinite(edit.Bpm)||edit.Bpm<20||edit.Bpm>300||edit.BeatsPerBar<1||edit.BeatsPerBar>12||edit.Notes is null||edit.Notes.Count>3000||edit.Notes.Any(n=>!double.IsFinite(n.Beat)||n.Beat<0||n.Beat>10000||n.String<1||n.String>6||n.Fret<0||n.Fret>24||!double.IsFinite(n.Length)||n.Length<=0||n.Length>64||n.Technique is not ("" or "mute" or "bend" or "slide" or "hammer" or "pull")||n.Spot is {} p&&(!double.IsFinite(p.X)||!double.IsFinite(p.Y)||!double.IsFinite(p.Width)||!double.IsFinite(p.Height)||p.Page<1||p.Page>pages||p.X<0||p.Y<0||p.Width<=0||p.Height<=0||p.X+p.Width>1.001||p.Y+p.Height>1.001)))throw new ArgumentException("Check the riff start, tempo and notes.");
    }
    public sealed record CloudRiff(string Audio,RiffPart Part,byte[] Pdf);
    static void MapRiffs(RouteGroupBuilder api)
    {
        NormalizeSavedRiffOrigins();
        api.MapPut("/{id:guid}/riff-sync",(Guid id,CloudRiff input)=>Guard(async()=>{
            var song=Read(id);
            var part=input.Part;
            if(part==null||part.Id==Guid.Empty||part.RiffClock is not {} clock||
               !Guid.TryParseExact(clock.By,"N",out _)||clock.At<1||clock.At>DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()+300000||
               !string.Equals(input.Audio,string.IsNullOrEmpty(song.AudioHash)?song.AudioFile:song.AudioHash,StringComparison.OrdinalIgnoreCase))
                throw new ArgumentException("Check the recording and riff identity.");
            int at=song.Riffs.FindIndex(r=>r.Id==part.Id);
            var prior=at<0?null:song.Riffs[at];
            if(prior?.RiffClock is {} old && (clock.At<old.At||clock.At==old.At&&string.CompareOrdinal(clock.By,old.By)<=0))
                return Results.Ok();
            if((at<0&&song.Riffs.Count>=40)||part.Pages is <1 or >10||part.TabText?.Length>50000||
               input.Pdf is not {Length:>4 and <=18000000}||!input.Pdf.AsSpan().StartsWith("%PDF-"u8))
                throw new ArgumentException("Invalid riff reference.");
            ValidateRiff(song,part.Pages,new(0,part.Name,part.Start,part.Bpm,part.BeatsPerBar,part.Notes,part.End,true));
            // Never trust a device path. Commit the new reference before changing metadata.
            var file="riff-"+part.Id.ToString("N")+"-"+Guid.NewGuid().ToString("N")+".pdf";
            string path=Path.Combine(Folder(id),file);
            var clean=new RiffPart(part.Id,Clean(part.Name,120,"Riff"),file,part.Pages,part.Start,part.Bpm,
                part.BeatsPerBar,part.Notes,(prior?.Revision??0)+1,part.End,true,4,"",part.TabText??"",part.TextBased,clock);
            if(prior!=null && prior.TabText==clean.TabText &&
               File.Exists(Path.Combine(Folder(id),Path.GetFileName(prior.File))) &&
               Enumerable.SequenceEqual(input.Pdf,await File.ReadAllBytesAsync(Path.Combine(Folder(id),Path.GetFileName(prior.File))))) {
                song.Riffs[at]=clean with {File=prior.File};
                await Save(song);
                return Results.Ok();
            }
            await File.WriteAllBytesAsync(path,input.Pdf);
            await File.WriteAllTextAsync(Path.ChangeExtension(path,".txt"),clean.TabText);
            foreach(string cached in Directory.EnumerateFiles(Folder(id),".riff-crop-v2-"+part.Id.ToString("N")+"-*.png"))File.Delete(cached);
            if(at<0)song.Riffs.Add(clean);else song.Riffs[at]=clean;
            await Save(song);
            return Results.Ok();
        }));
        api.MapPost("/riffs/start-at-zero",()=>Guard(()=>Task.FromResult<IResult>(Results.Ok(NormalizeSavedRiffOrigins()))));
        api.MapPost("/{id:guid}/riffs/text",(Guid id,TextRiffInput input)=>Guard(async()=>{
            var song=Read(id);int meter=SongRhythm.BeatsPerBar(song.Rhythm?.Meter) is >0 and var b?b:4;
            var document=TextTabDraft.Read(input.Text,meter);string name=Clean(input.Name,120,"Text riff");
            var existing=song.Riffs.FirstOrDefault(r=>r.Name.Equals(name,StringComparison.OrdinalIgnoreCase));
            if(existing is not null){string source=Path.Combine(Folder(id),Path.ChangeExtension(Path.GetFileName(existing.File),".txt"));if(File.Exists(source)&&await File.ReadAllTextAsync(source)==input.Text)return Results.Ok(View(song));return Results.Conflict(new{message="A different riff already has this name. Choose another name; the existing riff was kept."});}
            if(song.Riffs.Count>=40)throw new ArgumentException("Use up to 40 riff parts per song.");
            var rid=Guid.NewGuid();string file="riff-"+rid.ToString("N")+".pdf",path=Path.Combine(Folder(id),file),textPath=Path.ChangeExtension(path,".txt");
            try{
                await File.WriteAllBytesAsync(path,document.Pdf);await File.WriteAllTextAsync(textPath,input.Text);
                var notes=TextRiffNotes(document);double bpm=song.Rhythm?.Bpm??90;
                song.Riffs.Add(new(rid,name,file,document.Pages,0,bpm,meter,notes,End:Math.Min(song.Duration,notes.Max(n=>n.Beat+n.Length)*60/bpm),Reviewed:true,DraftVersion:4,TabText:input.Text,TextBased:true,RiffClock:NextRiffClock(null)));await Save(song);return Results.Ok(View(song));
            }catch{File.Delete(path);File.Delete(textPath);throw;}
        }));
        api.MapPost("/{id:guid}/riffs",(Guid id,HttpRequest request)=>Guard(async()=>
        {
            var song=Read(id);if(song.Riffs.Count>=40)throw new ArgumentException("Use up to 40 riff parts per song.");
            var rid=Guid.NewGuid();string file="riff-"+rid.ToString("N")+".pdf",path=Path.Combine(Folder(id),file);
            try{
                await Receive(request,path,20*1024*1024);
                using(var input=File.OpenRead(path)){var header=new byte[5];if(input.Length<5)throw new ArgumentException("Choose a PDF.");input.ReadExactly(header);if(Encoding.ASCII.GetString(header)!="%PDF-")throw new ArgumentException("Choose a PDF.");}
                string title=Clean(Path.GetFileNameWithoutExtension(request.Query["name"].ToString()),120,"Riff");
                var existing=song.Riffs.FirstOrDefault(r=>r.Name.Equals(title,StringComparison.OrdinalIgnoreCase));
                if(existing is not null){
                    byte[] incoming=System.Security.Cryptography.SHA256.HashData(await File.ReadAllBytesAsync(path));
                    byte[] stored=System.Security.Cryptography.SHA256.HashData(await File.ReadAllBytesAsync(Path.Combine(Folder(id),Path.GetFileName(existing.File))));
                    if(incoming.SequenceEqual(stored)){File.Delete(path);return Results.Ok(View(song));}
                    if(existing.Notes.Count>0){File.Delete(path);return Results.Conflict(new{message="A different riff PDF already has this name. Rename the PDF or remove the old riff first; its notes and sync were kept."});}
                }
                string info=await Run("pdfinfo",path);var match=System.Text.RegularExpressions.Regex.Match(info,@"Pages:\s+(\d+)");
                int pages=match.Success?int.Parse(match.Groups[1].Value):0;if(pages<1||pages>10)throw new ArgumentException("Choose a riff part with 1–10 pages.");
                int meter=existing?.BeatsPerBar??(SongRhythm.BeatsPerBar(song.Rhythm?.Meter) is >0 and var b?b:4);
                var notes=await ExtractRiffDraft(path,pages,meter,Folder(id),rid);
                if(existing is not null){
                    // A corrected image conversion may retry a previously empty
                    // draft. Keep its identity, segment and tempo; never replace
                    // notes or a concurrent edit, and retain the old reference.
                    song=Read(id);int at=song.Riffs.FindIndex(r=>r.Id==existing.Id);
                    if(notes.Count==0||at<0||song.Riffs[at].Revision!=existing.Revision||song.Riffs[at].Notes.Count>0){File.Delete(path);return Results.Conflict(new{message="The existing riff was kept. Reload it before retrying, or choose another name."});}
                    string target=Path.Combine(Folder(id),Path.GetFileName(existing.File)),textPath=Path.ChangeExtension(target,".txt");
                    byte[] previous=await File.ReadAllBytesAsync(target);string? previousText=File.Exists(textPath)?await File.ReadAllTextAsync(textPath):null;
                    if(!File.Exists(target+".original"))File.Copy(target,target+".original");
                    string tab=WriteRiffText(notes,meter),message=await RiffDiagnostic(path,notes.Count);
                    try{
                        File.Move(path,target,true);await File.WriteAllTextAsync(textPath,tab);
                        song.Riffs[at]=existing with {Pages=pages,Notes=notes,Reviewed=true,DraftVersion=4,ExtractionMessage=message,TabText=tab,TextBased=false,RiffClock=NextRiffClock(existing.RiffClock),Revision=existing.Revision+1};await Save(song);
                    }catch{await File.WriteAllBytesAsync(target,previous);if(previousText is null)File.Delete(textPath);else await File.WriteAllTextAsync(textPath,previousText);throw;}
                    foreach(string cached in Directory.EnumerateFiles(Folder(id),".riff-crop-v2-"+existing.Id.ToString("N")+"-*.png"))File.Delete(cached);
                    return Results.Ok(View(song));
                }
                double bpm=song.Rhythm?.Bpm??90;
                await File.WriteAllTextAsync(Path.ChangeExtension(path,".txt"),WriteRiffText(notes,meter));
                song=Read(id);song.Riffs.Add(new(rid,title,file,pages,0,bpm,meter,notes,End:Math.Min(song.Duration,notes.Count>0?(notes.Max(n=>n.Beat+n.Length))*60/bpm:8),Reviewed:true,DraftVersion:4,ExtractionMessage:await RiffDiagnostic(path,notes.Count),TabText:WriteRiffText(notes,meter),RiffClock:NextRiffClock(null)));await Save(song);return Results.Ok(View(song));
            }catch{File.Delete(path);File.Delete(Path.ChangeExtension(path,".txt"));throw;}
        }));
        api.MapPost("/{id:guid}/riffs/{riffId:guid}/extract",(Guid id,Guid riffId,RiffExtraction input)=>Guard(async()=>{
            var song=Read(id);int index=song.Riffs.FindIndex(r=>r.Id==riffId);if(index<0)throw new FileNotFoundException("Riff not found.");var part=song.Riffs[index];
            if(part.Revision!=input.Revision)return Results.Conflict(new{message="This riff changed. Refresh before extracting."});
            if(part.Notes.Count>0)return Results.Conflict(new{message="This riff already has notes. They were kept."});
            var notes=await ExtractRiffDraft(Path.Combine(Folder(id),Path.GetFileName(part.File)),part.Pages,part.BeatsPerBar,Folder(id),riffId);
            song.Riffs[index]=part with {Notes=notes,Reviewed=true,DraftVersion=4,ExtractionMessage=await RiffDiagnostic(Path.Combine(Folder(id),Path.GetFileName(part.File)),notes.Count),RiffClock=NextRiffClock(part.RiffClock),Revision=part.Revision+1,TabText=WriteRiffText(notes,part.BeatsPerBar)};await Save(song);return Results.Ok(View(song));
        }));
        api.MapGet("/{id:guid}/riffs/{riffId:guid}/note-targets",(Guid id,Guid riffId)=>Guard(async()=>{
            var part=Read(id).Riffs.FirstOrDefault(r=>r.Id==riffId)??throw new FileNotFoundException("Riff not found.");
            var notes=await ExtractRiffDraft(Path.Combine(Folder(id),Path.GetFileName(part.File)),part.Pages,part.BeatsPerBar,Folder(id),riffId);
            return Results.Ok(notes);
        }));
        api.MapGet("/{id:guid}/riffs/{riffId:guid}/pdf",(Guid id,Guid riffId)=>Guard(()=>{
            var part=Read(id).Riffs.FirstOrDefault(r=>r.Id==riffId)??throw new FileNotFoundException("Riff not found.");
            return Task.FromResult<IResult>(Results.File(Path.Combine(Folder(id),Path.GetFileName(part.File)),"application/pdf"));
        }));
        api.MapGet("/{id:guid}/riffs/{riffId:guid}/page/{page:int}",(Guid id,Guid riffId,int page)=>Guard(async()=>{
            var part=Read(id).Riffs.FirstOrDefault(r=>r.Id==riffId)??throw new FileNotFoundException("Riff not found.");
            if(page<1||page>part.Pages)throw new ArgumentException("Choose a valid page.");
            string source=Path.Combine(Folder(id),Path.GetFileName(part.File)),prefix=Path.Combine(Folder(id),".riff-crop-v2-"+riffId.ToString("N")+"-"+page);
            if(!File.Exists(prefix+".png"))await Run("pdftoppm","-f",page.ToString(),"-singlefile","-cropbox","-scale-to","1600","-png",source,prefix);
            return Results.File(prefix+".png","image/png");
        }));
        api.MapPut("/{id:guid}/riffs/{riffId:guid}",(Guid id,Guid riffId,RiffEdit edit)=>Guard(async()=>{
            var song=Read(id);int at=song.Riffs.FindIndex(r=>r.Id==riffId);if(at<0)throw new FileNotFoundException("Riff not found.");var part=song.Riffs[at];
            if(edit.Revision!=part.Revision)return Results.Conflict(new{message="This riff changed. Reopen it before saving."});
            ValidateRiff(song,part.Pages,edit);
            var notes=ZeroBasedRiffNotes(edit.Notes);
            bool changed=!notes.SequenceEqual(part.Notes)||edit.BeatsPerBar!=part.BeatsPerBar;
            string tab=changed?WriteRiffText(notes,edit.BeatsPerBar):SavedRiffText(id,part);
            song.Riffs[at]=part with{Name=Clean(edit.Name,120,"Riff"),Start=edit.Start,End=edit.End,Reviewed=true,Bpm=edit.Bpm,BeatsPerBar=edit.BeatsPerBar,Notes=notes,RiffClock=NextRiffClock(part.RiffClock),Revision=part.Revision+1,TabText=tab};await Save(song);await File.WriteAllTextAsync(Path.ChangeExtension(Path.Combine(Folder(id),Path.GetFileName(part.File)),".txt"),tab);return Results.Ok(View(song));
        }));
        api.MapPut("/{id:guid}/riffs/{riffId:guid}/text",(Guid id,Guid riffId,TextRiffEdit input)=>Guard(async()=>{
            var song=Read(id);int at=song.Riffs.FindIndex(r=>r.Id==riffId);if(at<0)throw new FileNotFoundException("Riff not found.");var part=song.Riffs[at];
            string name=Clean(input.Name,120,"Riff");
            if(part.Revision!=input.Revision){if(SavedRiffText(id,part)==input.Text&&part.Name==name)return Results.Ok(View(song));return Results.Conflict(new{message="This riff changed on the Pi. Reload its tab before saving; your existing notes and timing were kept."});}
            if(song.Riffs.Any(r=>r.Id!=riffId&&r.Name.Equals(name,StringComparison.OrdinalIgnoreCase)))return Results.Conflict(new{message="Another riff already uses this name."});
            if(SavedRiffText(id,part)==input.Text){if(name!=part.Name){song.Riffs[at]=part with{Name=name,RiffClock=NextRiffClock(part.RiffClock),Revision=part.Revision+1};await Save(song);}return Results.Ok(View(song));}
            var document=TextTabDraft.Read(input.Text,part.BeatsPerBar);
            string path=Path.Combine(Folder(id),Path.GetFileName(part.File));
            if(!File.Exists(path+".original"))File.Copy(path,path+".original");
            byte[] previous=await File.ReadAllBytesAsync(path);string textPath=Path.ChangeExtension(path,".txt");string? previousText=File.Exists(textPath)?await File.ReadAllTextAsync(textPath):null;
            try{
                await File.WriteAllBytesAsync(path,document.Pdf);await File.WriteAllTextAsync(textPath,input.Text);
                song.Riffs[at]=part with{Name=name,Notes=TextRiffNotes(document),Pages=document.Pages,TabText=input.Text,TextBased=true,Reviewed=true,DraftVersion=4,ExtractionMessage="",RiffClock=NextRiffClock(part.RiffClock),Revision=part.Revision+1};await Save(song);
            }catch{await File.WriteAllBytesAsync(path,previous);if(previousText is null)File.Delete(textPath);else await File.WriteAllTextAsync(textPath,previousText);throw;}
            foreach(string cached in Directory.EnumerateFiles(Folder(id),".riff-crop-v2-"+riffId.ToString("N")+"-*.png"))File.Delete(cached);
            return Results.Ok(View(song));
        }));
        api.MapDelete("/{id:guid}/riffs/{riffId:guid}",(Guid id,Guid riffId)=>Guard(async()=>{
            var song=Read(id);var part=song.Riffs.FirstOrDefault(r=>r.Id==riffId)??throw new FileNotFoundException("Riff not found.");song.Riffs.Remove(part);await Save(song);File.Delete(Path.Combine(Folder(id),Path.GetFileName(part.File))+".original");File.Delete(Path.Combine(Folder(id),Path.GetFileName(part.File)));File.Delete(Path.Combine(Folder(id),Path.ChangeExtension(Path.GetFileName(part.File),".txt")));return Results.Ok(View(song));
        }));
    }
    static async Task<string> RiffDiagnostic(string path,int count){
        if(count>0)return "";
        string text=await Run("pdftotext","-f","1","-l","1",path,"-");
        return System.Text.RegularExpressions.Regex.IsMatch(text,@"Tuning\s*:\s*B\s+E\s+A\s+D\s+G\b",System.Text.RegularExpressions.RegexOptions.IgnoreCase)
            ?"This PDF is five-string bass tab (B E A D G). Choose six-string guitar tab for the guitar animation."
            :"No readable six-string guitar tab found. Image-only scans or other instruments need manual note entry.";
    }
    public sealed record TextRiffEdit(int Revision,string Name,string Text);
    static string WriteRiffText(List<RiffNote> notes,int meter){try{return TextTabDraft.Write(notes.Select(n=>new TextTabDraft.Note(n.Beat,n.String,n.Fret,n.Length,n.Technique,1,0,0,0,0)),Math.Clamp(meter,1,12));}catch(ArgumentException){return "";}}
    static string SavedRiffText(Guid id,RiffPart part){
        if(!string.IsNullOrWhiteSpace(part.TabText))return part.TabText;
        string path=Path.Combine(Folder(id),Path.ChangeExtension(Path.GetFileName(part.File),".txt"));
        return File.Exists(path)?File.ReadAllText(path):WriteRiffText(part.Notes,part.BeatsPerBar);
    }
    public sealed record TextRiffInput(string Name,string Text);
    static List<RiffNote> TextRiffNotes(TextTabDraft.Document document)=>document.Notes.Select(n=>new RiffNote(n.Beat,n.String,n.Fret,n.Length,n.Technique,new(n.Page,n.X,n.Y,n.Width,n.Height))).ToList();
    public sealed record RiffExtraction(int Revision);
    static async Task<List<RiffNote>> ExtractRiffDraft(string path,int pages,int meter,string folder,Guid riffId)
    {
        string textPath=Path.ChangeExtension(path,".txt");
        if(File.Exists(textPath)){var part=Read(Guid.Parse(Path.GetFileName(folder))).Riffs.FirstOrDefault(r=>r.Id==riffId);if(part?.TextBased==true||string.IsNullOrWhiteSpace(part?.TabText)){string text=part?.TabText is {Length:>0} current?current:await File.ReadAllTextAsync(textPath);if(!string.IsNullOrWhiteSpace(text))return TextRiffNotes(TextTabDraft.Read(text,meter));}}
        var notes=new List<RiffNote>();
        for(int page=1;page<=pages;page++){
            string prefix=Path.Combine(folder,".riff-draft-"+riffId.ToString("N")+"-"+Guid.NewGuid().ToString("N"));
            try{
                await Run("pdftoppm","-f",page.ToString(),"-singlefile","-cropbox","-scale-to","1600","-gray",path,prefix);
                string bbox=await Run("pdftotext","-f",page.ToString(),"-l",page.ToString(),"-cropbox","-bbox-layout",path,"-");
                int bars=notes.Count==0?0:(int)Math.Floor(notes.Max(n=>n.Beat)/meter)+1;
                notes.AddRange(TabPdfDraft.Read(bbox,await File.ReadAllBytesAsync(prefix+".pgm"),meter,bars).Select(n=>new RiffNote(n.Beat,n.String,n.Fret,n.Length,n.Technique,new(page,n.X,n.Y,n.Width,n.Height))));
            }catch(Exception error) when(error is IOException or ArgumentException or System.Xml.XmlException){Console.Error.WriteLine("Tab draft unavailable: "+error.Message);}
            finally{File.Delete(prefix+".pgm");}
        }
        return ZeroBasedRiffNotes(notes);
    }

    static List<RiffNote> ZeroBasedRiffNotes(List<RiffNote> notes)
    {
        double first=notes.Count==0?0:notes.Min(n=>n.Beat);
        return notes.Select(n=>n with {Beat=n.Beat-first}).OrderBy(n=>n.Beat).ThenBy(n=>n.String).ToList();
    }
    public sealed record RiffOriginMigration(int Songs,int Riffs,int Notes,List<string> Skipped);
    static RiffOriginMigration NormalizeSavedRiffOrigins()
    {
        int songs=0,riffs=0,totalNotes=0;var skipped=new List<string>();
        foreach(string folder in Directory.EnumerateDirectories(Root)){
            if(!Guid.TryParseExact(Path.GetFileName(folder),"N",out _))continue;
            string path=Path.Combine(folder,"song.json");if(!File.Exists(path))continue;
            try{
                var document=JsonNode.Parse(File.ReadAllText(path)) as JsonObject;
                if(document?["riffs"] is not JsonArray parts)continue;
                int changed=0,count=0;
                foreach(var part in parts){
                    if(part?["notes"] is not JsonArray notes||notes.Count==0)continue;
                    var beats=notes.Select(n=>n?["beat"]?.GetValue<double>()??double.NaN).ToArray();
                    if(beats.Any(b=>!double.IsFinite(b)||b<0)){skipped.Add(Path.GetFileName(folder)+"/"+part?["id"]);continue;}
                    double first=beats.Min();if(first==0)continue;
                    for(int i=0;i<notes.Count;i++)notes[i]!["beat"]=beats[i]-first;
                    part!["revision"]=(part["revision"]?.GetValue<int>()??1)+1;changed++;count+=notes.Count;
                }
                if(changed==0)continue;
                // Change only note origins and revisions. Keep unknown metadata,
                // segment markers and the exact original file for recovery.
                string backup=Path.Combine(folder,"riff-origin-backups",Guid.NewGuid().ToString("N"));Directory.CreateDirectory(backup);File.Copy(path,Path.Combine(backup,"song.json.before"));
                string temporary=path+"."+Guid.NewGuid().ToString("N")+".tmp";
                try{document!["updated"]=DateTimeOffset.UtcNow.ToString("O");File.WriteAllText(temporary,document.ToJsonString(Json));File.Move(temporary,path,true);}
                finally{File.Delete(temporary);}
                songs++;riffs+=changed;totalNotes+=count;
            }catch(Exception error) when(error is IOException or System.Text.Json.JsonException or InvalidOperationException or FormatException){skipped.Add(Path.GetFileName(folder));Console.Error.WriteLine("Riff origin migration skipped: "+error.Message);}
        }
        return new(songs,riffs,totalNotes,skipped);
    }

}
