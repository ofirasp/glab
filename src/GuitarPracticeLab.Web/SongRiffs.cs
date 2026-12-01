using System.Text;
public static partial class SongLibrary
{
    public sealed record RiffSpot(int Page,double X,double Y,double Width,double Height);
    public sealed record RiffNote(double Beat,int String,int Fret,double Length=1,string Technique="",RiffSpot? Spot=null);
    public sealed record RiffPart(Guid Id,string Name,string File,int Pages,double Start,double Bpm,int BeatsPerBar,List<RiffNote> Notes,int Revision=1,double End=0,bool Reviewed=false,int DraftVersion=0,string ExtractionMessage="");
    public sealed record RiffEdit(int Revision,string Name,double Start,double Bpm,int BeatsPerBar,List<RiffNote> Notes,double End,bool Reviewed);
    static void MapRiffs(RouteGroupBuilder api)
    {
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
                    File.Delete(path);
                    if(incoming.SequenceEqual(stored))return Results.Ok(View(song));
                    return Results.Conflict(new{message="A different riff PDF already has this name. Rename the PDF or remove the old riff first; its notes and sync were kept."});
                }
                string info=await Run("pdfinfo",path);var match=System.Text.RegularExpressions.Regex.Match(info,@"Pages:\s+(\d+)");
                int pages=match.Success?int.Parse(match.Groups[1].Value):0;if(pages<1||pages>10)throw new ArgumentException("Choose a riff part with 1–10 pages.");
                int meter=SongRhythm.BeatsPerBar(song.Rhythm?.Meter) is >0 and var b?b:4;
                var notes=await ExtractRiffDraft(path,pages,meter,Folder(id),rid);
                double bpm=song.Rhythm?.Bpm??90;
                song=Read(id);song.Riffs.Add(new(rid,title,file,pages,0,bpm,meter,notes,End:Math.Min(song.Duration,notes.Count>0?(notes.Max(n=>n.Beat+n.Length))*60/bpm:8),Reviewed:true,DraftVersion:4,ExtractionMessage:await RiffDiagnostic(path,notes.Count)));await Save(song);return Results.Ok(View(song));
            }catch{File.Delete(path);throw;}
        }));
        api.MapPost("/{id:guid}/riffs/{riffId:guid}/extract",(Guid id,Guid riffId,RiffExtraction input)=>Guard(async()=>{
            var song=Read(id);int index=song.Riffs.FindIndex(r=>r.Id==riffId);if(index<0)throw new FileNotFoundException("Riff not found.");var part=song.Riffs[index];
            if(part.Revision!=input.Revision)return Results.Conflict(new{message="This riff changed. Refresh before extracting."});
            if(part.Notes.Count>0)return Results.Conflict(new{message="This riff already has notes. They were kept."});
            var notes=await ExtractRiffDraft(Path.Combine(Folder(id),Path.GetFileName(part.File)),part.Pages,part.BeatsPerBar,Folder(id),riffId);
            song.Riffs[index]=part with {Notes=notes,Reviewed=true,DraftVersion=4,ExtractionMessage=await RiffDiagnostic(Path.Combine(Folder(id),Path.GetFileName(part.File)),notes.Count),Revision=part.Revision+1};await Save(song);return Results.Ok(View(song));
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
            if(!double.IsFinite(edit.End)||edit.End<=edit.Start||edit.End>song.Duration||!double.IsFinite(edit.Start)||edit.Start<0||edit.Start>song.Duration||!double.IsFinite(edit.Bpm)||edit.Bpm<20||edit.Bpm>300||edit.BeatsPerBar<1||edit.BeatsPerBar>12||edit.Notes is null||edit.Notes.Count>3000||edit.Notes.Any(n=>!double.IsFinite(n.Beat)||n.Beat<0||n.Beat>10000||n.String<1||n.String>6||n.Fret<0||n.Fret>24||!double.IsFinite(n.Length)||n.Length<=0||n.Length>64||n.Technique is not ("" or "mute" or "bend" or "slide" or "hammer" or "pull")||n.Spot is {} p&&(!double.IsFinite(p.X)||!double.IsFinite(p.Y)||!double.IsFinite(p.Width)||!double.IsFinite(p.Height)||p.Page<1||p.Page>part.Pages||p.X<0||p.Y<0||p.Width<=0||p.Height<=0||p.X+p.Width>1.001||p.Y+p.Height>1.001)))throw new ArgumentException("Check the riff start, tempo and notes.");
            song.Riffs[at]=part with{Name=Clean(edit.Name,120,"Riff"),Start=edit.Start,End=edit.End,Reviewed=true,Bpm=edit.Bpm,BeatsPerBar=edit.BeatsPerBar,Notes=edit.Notes.OrderBy(n=>n.Beat).ThenBy(n=>n.String).ToList(),Revision=part.Revision+1};await Save(song);return Results.Ok(View(song));
        }));
        api.MapDelete("/{id:guid}/riffs/{riffId:guid}",(Guid id,Guid riffId)=>Guard(async()=>{
            var song=Read(id);var part=song.Riffs.FirstOrDefault(r=>r.Id==riffId)??throw new FileNotFoundException("Riff not found.");song.Riffs.Remove(part);await Save(song);File.Delete(Path.Combine(Folder(id),Path.GetFileName(part.File)));return Results.Ok(View(song));
        }));
    }
    static async Task<string> RiffDiagnostic(string path,int count){
        if(count>0)return "";
        string text=await Run("pdftotext","-f","1","-l","1",path,"-");
        return System.Text.RegularExpressions.Regex.IsMatch(text,@"Tuning\s*:\s*B\s+E\s+A\s+D\s+G\b",System.Text.RegularExpressions.RegexOptions.IgnoreCase)
            ?"This PDF is five-string bass tab (B E A D G). Choose six-string guitar tab for the guitar animation."
            :"No readable six-string guitar tab found. Image-only scans or other instruments need manual note entry.";
    }
    public sealed record RiffExtraction(int Revision);
    static async Task<List<RiffNote>> ExtractRiffDraft(string path,int pages,int meter,string folder,Guid riffId)
    {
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
        return notes;
    }

}
