using System.Security.Cryptography;

public static partial class SongLibrary
{
    public static void MapPdfUploadEndpoints(WebApplication app)
    {
        var api=app.MapGroup("/api/song-library");
        api.MapGet("/{id:guid}/pdf-variants",(Guid id)=>Guard(()=>{
            var song=Read(id);bool simple;
            try{FindSimplePdf(song);simple=true;}catch(FileNotFoundException){simple=false;}
            return Task.FromResult<IResult>(Results.Ok(new{main=true,simple,mainName=song.PdfStem+".pdf"}));
        }));
        api.MapGet("/{id:guid}/edit-auto-pdf",(Guid id)=>Guard(()=>{
            var song=Read(id);
            if(string.IsNullOrEmpty(song.AudioFile)||song.ChordAnalysis is null||song.ChordAnalysis.Changes.Count==0)
                throw new ArgumentException("Add audio and analyze chords before generating an Auto PDF.");
            return Task.FromResult<IResult>(Results.Ok(new{song=View(song),text=ReadSuppliedLyrics(id),audioSha256=AudioHash(song)}));
        }));
        api.MapPost("/{id:guid}/edit-auto-pdf",(Guid id,HttpRequest request)=>Guard(async()=>{
            Read(id);string upload=Path.Combine(Folder(id),"auto-upload-"+Guid.NewGuid().ToString("N")+".pdf");
            try{
                await Receive(request,upload,20*1024*1024);
                var signature=new byte[5];await using(var stream=File.OpenRead(upload))await stream.ReadExactlyAsync(signature);
                if(!signature.AsSpan().SequenceEqual("%PDF-"u8))throw new ArgumentException("Choose a PDF file.");
                var pages=await ReadPdfPageCount(upload);
                string hash;await using(var stream=File.OpenRead(upload))hash=Convert.ToHexString(await SHA256.HashDataAsync(stream));
                {
                    var source=Read(id);
                    if(!DateTimeOffset.TryParse(request.Query["expectedUpdated"],out var expected)||source.Updated!=expected)
                        return Results.Conflict(new{message="The song changed while generating the Auto PDF. Your Mac draft was kept; refresh and try again."});
                    if(source.ChordAnalysis is null||string.IsNullOrEmpty(source.AudioFile))throw new ArgumentException("Add audio and analyze chords first.");
                    var stem=string.IsNullOrWhiteSpace(source.PdfStem)?source.Title:source.PdfStem;
                    stem=System.Text.RegularExpressions.Regex.Replace(stem,@"-(auto|auto-pdf)$","",System.Text.RegularExpressions.RegexOptions.IgnoreCase)+"-auto";
                    var matches=Directory.EnumerateDirectories(Root).Where(p=>Path.GetFileName(p).Length==32)
                        .Select(p=>Path.Combine(p,"song.json")).Where(File.Exists)
                        .Select(p=>System.Text.Json.JsonSerializer.Deserialize<Song>(File.ReadAllText(p),Json)!)
                        .Where(s=>s.PdfStem.Equals(stem,StringComparison.OrdinalIgnoreCase)).Take(2).ToArray();
                    if(matches.Length>1)throw new ArgumentException("More than one Auto PDF exists for this song. Resolve the duplicate first.");
                    bool fresh=matches.Length==0;var target=fresh?new Song{Id=Guid.NewGuid(),Title=source.Title,PdfStem=stem}:matches[0];
                    var folder=Folder(target.Id);Directory.CreateDirectory(folder);
                    try{
                        if(!fresh){var backup=Path.Combine(folder,"pdf-backups",Guid.NewGuid().ToString("N"));Directory.CreateDirectory(backup);File.Copy(Metadata(target.Id),Path.Combine(backup,"metadata-backup.json"));File.Copy(Path.Combine(folder,target.PdfFile),Path.Combine(backup,"auto.pdf"));}
                        string tag=Guid.NewGuid().ToString("N");
                        var pdf="pdf-"+tag+".pdf";File.Copy(upload,Path.Combine(folder,pdf));await PrepareContinuousPdf(Path.Combine(folder,pdf),pages);
                        var audio="audio-"+tag+".mp3";File.Copy(Path.Combine(Folder(id),source.AudioFile),Path.Combine(folder,audio));
                        var backing="";if(!string.IsNullOrEmpty(source.BackingFile)){backing="backing-"+tag+".mp3";File.Copy(Path.Combine(Folder(id),source.BackingFile),Path.Combine(folder,backing));}
                        target.Title=source.Title;target.PdfFile=pdf;target.PdfHash=hash;target.Pages=pages;target.AudioFile=audio;target.AudioName=source.AudioName;target.AudioHash=source.AudioHash;target.Duration=source.Duration;
                        target.BackingFile=backing;target.BackingName=source.BackingName;target.BackingDuration=source.BackingDuration;target.Rhythm=source.Rhythm;
                        target.ChordAnalysis=new SongChordAnalysis(source.ChordAnalysis.Shift,source.ChordAnalysis.Changes.Select(change=>change with{PdfChordIndex=null}).ToList(),source.ChordAnalysis.Corrected);target.SourceChordAnalysis=target.ChordAnalysis;target.ExtractionRules.Clear();target.Cues.Clear();target.LyricHints=null;
                        await Save(target);
                        var text=ReadSuppliedLyrics(id);if(!string.IsNullOrEmpty(text))await File.WriteAllTextAsync(SuppliedLyricsPath(target.Id),text);
                        return Results.Ok(new{song=View(target.Id==source.Id?target:source),autoSong=View(target),message="Auto PDF generated and saved on the Pi. Choose Auto PDF in the song’s PDF version menu."});
                    }catch{if(fresh&&Directory.Exists(folder))Directory.Delete(folder,true);throw;}
                }
            }finally{if(File.Exists(upload))File.Delete(upload);}
        }));
        api.MapPost("/{id:guid}/pdf-variant",(Guid id,HttpRequest request)=>Guard(async()=>{
            var variant=request.Query["variant"].ToString();
            if(variant is not ("main" or "simple"))throw new ArgumentException("Choose Main or Simple PDF.");
            var folder=Folder(id);Read(id);
            var upload=Path.Combine(folder,"upload-"+Guid.NewGuid().ToString("N")+".pdf");
            try{
                await Receive(request,upload,20*1024*1024);
                var signature=new byte[5];
                await using(var stream=File.OpenRead(upload)){
                    if(stream.Length<5)throw new ArgumentException("Choose a PDF file.");
                    await stream.ReadExactlyAsync(signature);
                }
                if(!signature.AsSpan().SequenceEqual("%PDF-"u8))throw new ArgumentException("Choose a PDF file.");
                var pages=await ReadPdfPageCount(upload);
                string hash;await using(var stream=File.OpenRead(upload))hash=Convert.ToHexString(await SHA256.HashDataAsync(stream));
                {
                    var song=Read(id);
                    if(!DateTimeOffset.TryParse(request.Query["expectedUpdated"],out var expected)||song.Updated!=expected)
                        return Results.Conflict(new{message="This song changed on the Pi. Refresh it before uploading a PDF."});
                    var stem=string.IsNullOrWhiteSpace(song.PdfStem)?song.Title:song.PdfStem;
                    if(string.IsNullOrWhiteSpace(stem)||stem!=Path.GetFileName(stem)||stem.IndexOfAny(Path.GetInvalidFileNameChars())>=0)
                        throw new ArgumentException("The song needs a valid PDF filename before adding a version.");
                    string? oldSimple=null;
                    if(variant=="simple"){
                        if(stem.EndsWith("-simple",StringComparison.OrdinalIgnoreCase))throw new ArgumentException("Choose the main song before adding a Simple PDF.");
                        try{oldSimple=FindSimplePdf(song).FullName;}catch(FileNotFoundException){}
                        if(oldSimple is not null){
                            await using var original=File.OpenRead(oldSimple);
                            if(Convert.ToHexString(await SHA256.HashDataAsync(original))==hash)
                                return Results.Ok(new{song=View(song),message="The same Simple PDF is already saved. Existing edits were kept."});
                        }
                    }else if(song.PdfHash==hash)return Results.Ok(new{song=View(song),message="The same Main PDF is already saved. Existing edits were kept."});
                    var backup=Path.Combine(folder,"pdf-backups",DateTimeOffset.UtcNow.ToString("yyyyMMdd-HHmmss")+"-"+Guid.NewGuid().ToString("N"));
                    Directory.CreateDirectory(backup);File.Copy(Metadata(id),Path.Combine(backup,"metadata-backup.json"));
                    if(variant=="main"){
                        File.Copy(Path.Combine(folder,song.PdfFile),Path.Combine(backup,"main.pdf"));
                        song=await ReplacePdf(song,upload,hash,pages,stem,keepCues:true);
                    }else{
                        Directory.CreateDirectory(Recordings);
                        var destination=oldSimple??Path.Combine(Recordings,stem+"-simple.pdf");
                        if(new FileInfo(destination).LinkTarget is not null)throw new ArgumentException("The Simple PDF path is a symbolic link.");
                        if(File.Exists(destination))File.Copy(destination,Path.Combine(backup,"simple.pdf"));
                        var pending=destination+"."+Guid.NewGuid().ToString("N")+".tmp";
                        try{
                            File.Copy(upload,pending);File.Move(pending,destination,true);
                            song.SimpleChordAnalysis=null;song.SourceSimpleChordAnalysis=null;song.SimpleAnalysisRevision="";song.SimpleExtractionRules.Clear();
                            await Save(song);
                        }catch{
                            var previous=Path.Combine(backup,"simple.pdf");
                            if(File.Exists(previous))File.Copy(previous,destination,true);else if(File.Exists(destination))File.Delete(destination);
                            throw;
                        }finally{if(File.Exists(pending))File.Delete(pending);}
                    }
                    return Results.Ok(new{song=View(song),message=variant=="simple"?"Simple PDF saved on the Pi. Main PDF, audio and main chord edits were kept.":"Main PDF saved on the Pi. Review chord analysis and PDF sync for the new sheet. Previous PDF and metadata were backed up."});
                }
            }finally{if(File.Exists(upload))File.Delete(upload);}
        }));
    }
}
