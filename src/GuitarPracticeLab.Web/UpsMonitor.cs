using System.Diagnostics;
using System.Text.Json;

public static class UpsMonitor
{
    public sealed record Status(bool Available,double? Voltage=null,double? Current=null,double? Power=null,int? EstimatedPercent=null,string State="unavailable",DateTimeOffset? SampledAt=null,string? Message=null,int? DisplayPercent=null,bool LoadCompensated=false,string? DisplayState=null,bool FullChargeCalibrated=false);
    static readonly SemaphoreSlim Gate=new(1,1);
    static Status cached=new(false,Message:"UPS monitor not detected.");
    static DateTimeOffset checkedAt=DateTimeOffset.MinValue;
    static readonly UpsChargeDisplay Display = new(Environment.GetEnvironmentVariable("GUITAR_UPS_CALIBRATION") ??
        Path.Combine(Environment.GetEnvironmentVariable("GUITAR_LESSON_BROWSER") ??
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "GuitarPracticeLab", "lesson-browser"), "ups-calibration.json"));
    // Read the Waveshare 3S INA219 at 0x41 without changing its configuration.
    // The 10 mΩ shunt and 10 µV register units match the vendor's 16V/5A demo.
    const string Reader="""
import json,time
try:
 from smbus import SMBus
 bus=SMBus(1)
 try:
  def word(register):
   data=bus.read_i2c_block_data(0x41,register,2)
   return data[0]*256+data[1]
  readings=[]
  for i in range(5):
   voltage=(word(2)>>3)*0.004
   raw=word(1);signed=raw-65536 if raw&0x8000 else raw
   readings.append((voltage,signed*0.001))
   if i<4:time.sleep(0.025)
  print(json.dumps({'voltage':sum(x[0] for x in readings)/5,'current':sum(x[1] for x in readings)/5}))
 finally:bus.close()
except (OSError,ImportError):
 print(json.dumps({'unavailable':True}))
""";
    public static Status Interpret(double voltage,double current,DateTimeOffset sampledAt)
    {
        if(!double.IsFinite(voltage)||!double.IsFinite(current)||voltage<6||voltage>13.5||Math.Abs(current)>10)
            return new(false,Message:"UPS returned an invalid reading.");
        // Manufacturer's voltage-based estimate, not a fuel gauge or runtime prediction.
        int percent=(int)Math.Round(Math.Clamp((voltage-9)/3.6*100,0,100));
        string state=current<-.03?"discharging":current>.03?"charging":"idle";
        return new(true,Math.Round(voltage,3),Math.Round(current,3),Math.Round(Math.Abs(voltage*current),2),percent,state,sampledAt);
    }
    static async Task<Status> Sample()
    {
        try{
            var start=new ProcessStartInfo(Environment.GetEnvironmentVariable("GUITAR_UPS_PYTHON")??"python3"){RedirectStandardOutput=true,RedirectStandardError=true,UseShellExecute=false};
            start.ArgumentList.Add("-c");start.ArgumentList.Add(Reader);
            using var process=Process.Start(start)??throw new IOException("UPS reader unavailable.");
            var output=process.StandardOutput.ReadToEndAsync();var error=process.StandardError.ReadToEndAsync();
            using var timeout=new CancellationTokenSource(TimeSpan.FromSeconds(3));
            try{await process.WaitForExitAsync(timeout.Token);}catch(OperationCanceledException){if(!process.HasExited)process.Kill(true);throw;}
            string text=await output;await error;
            if(process.ExitCode!=0)return new(false,Message:"UPS monitor unavailable. Check I²C and its wiring.");
            using var document=JsonDocument.Parse(text);var value=document.RootElement;
            if(value.TryGetProperty("unavailable",out _))return new(false,Message:"UPS monitor not detected. Check I²C and its wiring.");
            var reading=Interpret(value.GetProperty("voltage").GetDouble(),value.GetProperty("current").GetDouble(),DateTimeOffset.UtcNow);
            if(!reading.Available)return reading;
            var display=Display.Update(reading.Voltage!.Value,reading.Current!.Value,reading.EstimatedPercent!.Value,reading.SampledAt!.Value);
            return reading with { DisplayPercent=display.Percent, LoadCompensated=display.LoadCompensated, DisplayState=display.State, FullChargeCalibrated=display.FullChargeCalibrated };
        }catch(Exception e) when(e is IOException or System.ComponentModel.Win32Exception or OperationCanceledException or JsonException or KeyNotFoundException or InvalidOperationException or FormatException){return new(false,Message:"UPS monitor unavailable. Check I²C and its wiring.");}
    }
    public static async Task<Status> Read(CancellationToken cancellation=default)
    {
        await Gate.WaitAsync(cancellation);
        try{if(DateTimeOffset.UtcNow-checkedAt>=TimeSpan.FromSeconds(5)){cached=await Sample();checkedAt=DateTimeOffset.UtcNow;}return cached;}
        finally{Gate.Release();}
    }
    public static void MapEndpoints(WebApplication app)=>app.MapGet("/api/power/ups",async(HttpContext context)=>{
        context.Response.Headers.CacheControl="no-store";
        return Results.Ok(await Read(context.RequestAborted));
    });
}
