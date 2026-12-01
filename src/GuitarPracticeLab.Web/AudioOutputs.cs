using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text.Json;

public static class AudioOutputs
{
    static readonly SemaphoreSlim Changes=new(1,1);
    public sealed record Output(string Id,string Name,bool Bluetooth,bool Muted);
    public sealed record Status(bool Available,string? Selected,List<Output> Outputs,string? Message=null);
    public sealed record Selection(string Id);
    [DllImport("libc")]static extern uint geteuid();
    static ProcessStartInfo Command(string program,params string[] arguments)
    {
        var start=new ProcessStartInfo(program){RedirectStandardOutput=true,RedirectStandardError=true,UseShellExecute=false};
        foreach(string argument in arguments)start.ArgumentList.Add(argument);
        if(OperatingSystem.IsLinux()){
            string runtime=Environment.GetEnvironmentVariable("XDG_RUNTIME_DIR")??"/run/user/"+geteuid();
            start.Environment["XDG_RUNTIME_DIR"]=runtime;
            if(string.IsNullOrEmpty(Environment.GetEnvironmentVariable("PULSE_SERVER")))start.Environment["PULSE_SERVER"]="unix:"+runtime+"/pulse/native";
        }
        return start;
    }
    static async Task<string> Run(string program,string[] arguments,CancellationToken cancellation)
    {
        using var process=Process.Start(Command(program,arguments))??throw new IOException("Could not start the audio control.");
        var output=process.StandardOutput.ReadToEndAsync();var error=process.StandardError.ReadToEndAsync();
        using var timeout=CancellationTokenSource.CreateLinkedTokenSource(cancellation);timeout.CancelAfter(TimeSpan.FromSeconds(10));
        try{await process.WaitForExitAsync(timeout.Token);}catch(OperationCanceledException){if(!process.HasExited)process.Kill(true);throw;}
        string result=await output;await error;
        if(process.ExitCode!=0)throw new IOException("The Pi could not change its audio output. Check that the speaker is connected, then refresh.");
        return result;
    }
    static Task<string> Pulse(CancellationToken cancellation,params string[] arguments)=>Run(Environment.GetEnvironmentVariable("GUITAR_PACTL")??"pactl",arguments,cancellation);
    static async Task<Status> Read(CancellationToken cancellation)
    {
        using var sinks=JsonDocument.Parse(await Pulse(cancellation,"-f","json","list","sinks"));
        var outputs=new List<Output>();
        foreach(var item in sinks.RootElement.EnumerateArray()){
            string id=item.GetProperty("name").GetString()??"";
            if(string.IsNullOrWhiteSpace(id))continue;
            string name=item.TryGetProperty("description",out var description)?description.GetString()??id:id;
            bool muted=item.TryGetProperty("mute",out var mute)&&mute.ValueKind==JsonValueKind.True;
            outputs.Add(new(id,name,id.StartsWith("bluez_output.",StringComparison.Ordinal),muted));
        }
        string selected=(await Pulse(cancellation,"get-default-sink")).Trim();
        return new(true,outputs.Any(o=>o.Id==selected)?selected:null,outputs,outputs.Count==0?"No audio outputs found. Connect a speaker and refresh.":null);
    }
    static async Task<IResult> Guard(Func<Task<IResult>> action)
    {
        try{return await action();}
        catch(ArgumentException error){return Results.BadRequest(new{message=error.Message});}
        catch(Exception error) when(error is IOException or System.ComponentModel.Win32Exception or JsonException or OperationCanceledException)
        {return Results.Json(new{message="Audio outputs are unavailable. Check the Pi’s audio connection and refresh."},statusCode:503);}
    }
    static async Task<Output> Require(string id,CancellationToken cancellation)
    {
        if(string.IsNullOrWhiteSpace(id)||id.Length>512)throw new ArgumentException("Choose a connected audio output.");
        var state=await Read(cancellation);
        return state.Outputs.FirstOrDefault(o=>o.Id==id)??throw new ArgumentException("This output is no longer connected. Refresh and choose another output.");
    }
    public static void MapEndpoints(WebApplication app)
    {
        app.MapGet("/api/audio/outputs",(CancellationToken cancellation)=>Guard(async()=>Results.Ok(await Read(cancellation))));
        app.MapPut("/api/audio/outputs",(Selection input,HttpContext context)=>Guard(async()=>{
            var cancellation=context.RequestAborted;await Changes.WaitAsync(cancellation);
            try{
                var output=await Require(input.Id,cancellation);
                await Pulse(cancellation,"set-default-sink",output.Id);
                await Pulse(cancellation,"set-sink-mute",output.Id,"0");
                using var streams=JsonDocument.Parse(await Pulse(cancellation,"-f","json","list","sink-inputs"));
                foreach(var stream in streams.RootElement.EnumerateArray()){
                    try{await Pulse(cancellation,"move-sink-input",stream.GetProperty("index").GetRawText(),output.Id);}
                    catch(IOException){/* A stream can close while switching outputs. */}
                }
                return Results.Ok(await Read(cancellation));
            }finally{Changes.Release();}
        }));
        app.MapPost("/api/audio/outputs/test",(Selection input,HttpContext context)=>Guard(async()=>{
            var cancellation=context.RequestAborted;await Changes.WaitAsync(cancellation);string path=Path.Combine(Path.GetTempPath(),"glab-audio-test-"+Guid.NewGuid().ToString("N")+".wav");
            try{
                var output=await Require(input.Id,cancellation);
                await Pulse(cancellation,"set-sink-mute",output.Id,"0");
                // Quiet tone with a short silent lead-in for Bluetooth wake-up.
                const int rate=48000,count=72000;
                using(var writer=new BinaryWriter(File.Create(path))){
                    writer.Write("RIFF"u8.ToArray());writer.Write(36+count*4);writer.Write("WAVEfmt "u8.ToArray());writer.Write(16);writer.Write((short)1);writer.Write((short)2);writer.Write(rate);writer.Write(rate*4);writer.Write((short)4);writer.Write((short)16);writer.Write("data"u8.ToArray());writer.Write(count*4);
                    for(int i=0;i<count;i++){double t=(double)i/rate,phase=t-.5;double gain=phase is >=0 and <.6?Math.Min(1,Math.Min(phase/.025,(.6-phase)/.025)):0;short sample=(short)(short.MaxValue*.04*Math.Max(0,gain)*Math.Sin(2*Math.PI*440*t));writer.Write(sample);writer.Write(sample);}
                }
                await Run(Environment.GetEnvironmentVariable("GUITAR_PAPLAY")??"paplay",["--device="+output.Id,path],cancellation);
                return Results.Ok(new{played=true,message="Test sound played on "+output.Name+"."});
            }finally{File.Delete(path);Changes.Release();}
        }));
    }
}
