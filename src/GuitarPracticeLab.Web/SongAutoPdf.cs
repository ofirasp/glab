using System.Globalization;
using System.Security.Cryptography;
using System.Text.Json;

public static partial class SongLibrary
{
    static async Task<IResult> AutoPdfGuard(Func<Task<IResult>> work)
    {
        // Draft analysis has its own analysis gate; library reads stay responsive.
        try{return await work();}
        catch(OperationCanceledException){return Results.StatusCode(499);}
        catch(ArgumentException error){return Results.BadRequest(new{message=error.Message});}
        catch(BadHttpRequestException){return Results.BadRequest(new{message="File upload is too large or incomplete."});}
        catch(Exception error) when(error is IOException or JsonException or System.ComponentModel.Win32Exception or KeyNotFoundException)
        {Console.Error.WriteLine(error);return Results.Problem("Could not prepare the Auto PDF chord draft. Check FFmpeg and the recording.");}
    }

    // A temporary recording draft. It creates no song and never changes a saved
    // timeline. The Mac uses this only when the user supplies no chord sheet.
    static void MapAutoPdf(RouteGroupBuilder api)
    {
        api.MapPost("/auto-pdf-analysis", (HttpRequest request) => AutoPdfGuard(async () =>
        {
            int shift=0;
            if(request.Query.ContainsKey("shift")&&!int.TryParse(request.Query["shift"],out shift))throw new ArgumentException("Choose a numeric capo / tuning shift between −12 and +12.");
            if(shift is < -12 or > 12)throw new ArgumentException("Choose a capo / tuning shift between −12 and +12.");
            if(!ChordAnalysisGate.Wait(0))return Results.Conflict(new{message="A song is already being analyzed. Try again when it finishes."});
            string path=Path.Combine(Path.GetTempPath(),"glab-auto-"+Guid.NewGuid().ToString("N")+".mp3");
            try
            {
                await Receive(request,path,100*1024*1024);
                using var probe=JsonDocument.Parse(await Run("ffprobe","-v","error","-show_entries","format=duration:stream=codec_name,codec_type","-of","json",path));
                bool mp3=probe.RootElement.GetProperty("streams").EnumerateArray().Any(s=>
                    s.TryGetProperty("codec_name",out var codec)&&codec.GetString()=="mp3"&&
                    s.TryGetProperty("codec_type",out var type)&&type.GetString()=="audio");
                if(!mp3||!double.TryParse(probe.RootElement.GetProperty("format").GetProperty("duration").GetString(),NumberStyles.Float,CultureInfo.InvariantCulture,out var duration)
                    ||!double.IsFinite(duration)||duration<=0||duration>900)
                    throw new ArgumentException("Auto PDF supports MP3 recordings up to 15 minutes.");
                string[] roots=["C","C#","D","Eb","E","F","F#","G","Ab","A","Bb","B"];
                var names=roots.SelectMany(root=>new[]{root,root+"m"}).ToArray();
                var frames=await SongChordAnalysis.MeasureFrames(path,request.HttpContext.RequestAborted);
                var analysis=new SongChordAnalysis(shift,SongChordAnalysis.BuildTimeline(frames,SongChordAnalysis.Candidates(names,shift)));
                return Results.Ok(new{analysis,duration,audioSha256=Convert.ToHexStringLower(SHA256.HashData(await File.ReadAllBytesAsync(path))),draft=true});
            }
            finally{File.Delete(path);ChordAnalysisGate.Release();}
        }));
    }
}
