using System.Text.Json;
using System.Diagnostics;
using System.Text.RegularExpressions;

public static partial class SongLibrary
{
    public sealed record PdfSyncEdit(JsonElement State);
    sealed record PdfSyncPlan(string Key,JsonElement State,int Total,int Aligned,int ToCheck);
    static void MapPdfSync(RouteGroupBuilder api)
    {
        string SyncPath(Guid id, string key)
        {
            if (!Regex.IsMatch(key, @"^guitar-auto-pdf-[a-zA-Z0-9-]{1,100}$"))
                throw new ArgumentException("Invalid PDF sync key.");
            return Path.Combine(Folder(id), key + ".json");
        }
        api.MapGet("/{id:guid}/pdf-sync", (Guid id, string key) => Guard(() =>
        {
            Read(id);
            var path = SyncPath(id, key);
            return Task.FromResult<IResult>(Results.Content(File.Exists(path) ? File.ReadAllText(path) : "null", "application/json"));
        }));
        api.MapPost("/{id:guid}/prepare-pdf-sync",(Guid id,IWebHostEnvironment environment,HttpContext context)=>Guard(async()=>
        {
            var song=Read(id);
            if(song.ChordAnalysis?.Changes.Count is not >0)throw new ArgumentException("Analyze chords before preparing PDF sync.");
            var(pdf,revision,_)=ResolvePdf(song,"");
            var cache=Path.Combine(Folder(id),"chords-v2-"+revision+".json");
            var pages=File.Exists(cache)?JsonSerializer.Deserialize<List<PdfChords.Page>>(await File.ReadAllTextAsync(cache),Json)
                :PdfChords.Parse(await Run("pdftotext","-bbox-layout",pdf,"-"));
            var input=new{song=new{song.Id,song.Title,pdfVersion=string.IsNullOrEmpty(song.PdfHash)?song.PdfFile:song.PdfHash,song.Updated,song.ChordAnalysis,song.ExtractionRules},pages};
            var plan=await PreparePdfSync(input,environment.WebRootPath,context.RequestAborted);
            var path=SyncPath(id,plan.Key);
            if(File.Exists(path))return Results.Ok(new{saved=false,kept=true});
            var temporary=path+"."+Guid.NewGuid().ToString("N")+".tmp";
            try{await File.WriteAllTextAsync(temporary,plan.State.GetRawText());File.Move(temporary,path,false);}
            finally{File.Delete(temporary);}
            return Results.Ok(new{saved=true,kept=false,plan.Total,plan.Aligned,plan.ToCheck});
        }));
        api.MapPut("/{id:guid}/pdf-sync", (Guid id, string key, PdfSyncEdit edit) => Guard(async () =>
        {
            if (edit.State.ValueKind != JsonValueKind.Object || !edit.State.TryGetProperty("anchors", out var anchors)
                || anchors.ValueKind != JsonValueKind.Object || edit.State.GetRawText().Length > 500_000)
                throw new ArgumentException("Invalid PDF sync settings.");
            Read(id);
            var path = SyncPath(id, key);
            var temporary = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
            try { await File.WriteAllTextAsync(temporary, edit.State.GetRawText()); File.Move(temporary, path, true); }
            finally { File.Delete(temporary); }
            return Results.Ok(new { saved = true });
        }));
    }
    static async Task<PdfSyncPlan> PreparePdfSync(object input,string webRoot,CancellationToken cancellation)
    {
        var config=new ProcessStartInfo(Environment.GetEnvironmentVariable("GUITAR_PDF_SYNC_NODE")??"node"){
            RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true,UseShellExecute=false};
        config.ArgumentList.Add(Path.Combine(webRoot,"pdf-sync-runner.cjs"));
        Process process;
        try{process=Process.Start(config)??throw new ArgumentException("Could not start PDF sync.");}
        catch(System.ComponentModel.Win32Exception){throw new ArgumentException("PDF sync tools are missing. Install the latest Pi updater.");}
        using(process){
            var output=process.StandardOutput.ReadToEndAsync();var error=process.StandardError.ReadToEndAsync();
            using var timeout=CancellationTokenSource.CreateLinkedTokenSource(cancellation);timeout.CancelAfter(TimeSpan.FromSeconds(45));
            try{
                await process.StandardInput.WriteAsync(JsonSerializer.Serialize(input,Json).AsMemory(),timeout.Token);process.StandardInput.Close();
                await process.WaitForExitAsync(timeout.Token);
            }catch(OperationCanceledException){if(!process.HasExited)process.Kill(true);throw new ArgumentException("PDF sync was cancelled or timed out. Open Sync PDF to finish.");}
            string text=await output,details=await error;
            if(process.ExitCode!=0)throw new ArgumentException(string.IsNullOrWhiteSpace(details)?"Could not match the PDF chords.":details[..Math.Min(details.Length,1000)]);
            return JsonSerializer.Deserialize<PdfSyncPlan>(text,Json)??throw new ArgumentException("PDF sync returned no result.");
        }
    }

}
