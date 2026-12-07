using System.Net;
using System.Text.Json;

// The Pi owns the countdown, so changing pages or closing a browser cannot reset it.
public sealed class BatteryProtection : BackgroundService
{
    public sealed record Settings(bool Enabled = true, int ThresholdPercent = 15,
        bool IdleShutdownEnabled = false, int IdleMinutes = 30, bool IdleOnBatteryOnly = true,
        int BrightnessPercent = 100, bool DimOnLowBattery = false, int DimByPercent = 30);
    public sealed record State(bool Enabled, int ThresholdPercent, DateTimeOffset? ShutdownAt,
        bool ShuttingDown, bool Cancelled, string? Error, bool IdleShutdownEnabled, int IdleMinutes,
        bool IdleOnBatteryOnly, IdleShutdown.State? Idle = null, int BrightnessPercent = 100,
        bool DimOnLowBattery = false, int DimByPercent = 30, ScreenBrightness.State? Brightness = null);
    readonly object gate = new();
    readonly Func<CancellationToken, Task<UpsMonitor.Status>> sample;
    readonly Func<CancellationToken, Task> shutdown;
    readonly TimeProvider clock;
    readonly string path;
    Settings settings;
    DateTimeOffset? deadline;
    int lowSamples;
    bool cancelled, shuttingDown;
    string? error;
    static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public BatteryProtection() : this(UpsMonitor.Read, Lessons.QueueBatteryShutdown, TimeProvider.System,
        Path.Combine(Environment.GetEnvironmentVariable("GUITAR_LESSON_BROWSER") ??
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "GuitarPracticeLab", "lesson-browser"), "power-settings.json")) { }

    public BatteryProtection(Func<CancellationToken, Task<UpsMonitor.Status>> sample,
        Func<CancellationToken, Task> shutdown, TimeProvider clock, string path)
    {
        this.sample = sample; this.shutdown = shutdown; this.clock = clock; this.path = path;
        settings = new();
        try
        {
            var saved = JsonSerializer.Deserialize<Settings>(File.ReadAllText(path), Json);
            if (saved is not null && Valid(saved)) settings = saved;
        }
        catch (Exception e) when (e is IOException or JsonException or UnauthorizedAccessException) { }
    }

    static bool Valid(Settings value) => value.ThresholdPercent is >= 5 and <= 50 && value.IdleMinutes is >= 5 and <= 180
        && value.BrightnessPercent is >= 5 and <= 100 && value.DimByPercent is >= 1 and <= 90;
    public Settings Configuration() { lock (gate) return settings; }
    public State Snapshot()
    {
        lock (gate) return new(settings.Enabled, settings.ThresholdPercent, deadline, shuttingDown, cancelled, error,
            settings.IdleShutdownEnabled, settings.IdleMinutes, settings.IdleOnBatteryOnly,
            BrightnessPercent: settings.BrightnessPercent, DimOnLowBattery: settings.DimOnLowBattery, DimByPercent: settings.DimByPercent);
    }
    void Reset() { deadline = null; lowSamples = 0; cancelled = false; shuttingDown = false; error = null; }
    public void Save(Settings value)
    {
        if (!Valid(value)) throw new ArgumentException("Choose a battery threshold from 5–50%, idle time from 5–180 minutes, brightness from 5–100% and dimming from 1–90%.");
        lock (gate)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(path)!);
            var temporary = path + ".tmp";
            File.WriteAllText(temporary, JsonSerializer.Serialize(value, Json));
            File.Move(temporary, path, true);
            if (settings.Enabled != value.Enabled || settings.ThresholdPercent != value.ThresholdPercent) Reset();
            settings = value;
        }
    }
    public void Cancel()
    {
        lock (gate)
        {
            if (deadline is null || shuttingDown) return;
            deadline = null; cancelled = true; lowSamples = 0;
        }
    }

    public async Task Check(CancellationToken cancellation = default)
    {
        var battery = await sample(cancellation);
        lock (gate)
        {
            if (!settings.Enabled) { Reset(); return; }
            // Never act on absent, invalid or stale hardware readings.
            var age = battery.SampledAt is { } at ? clock.GetUtcNow() - at : TimeSpan.MaxValue;
            if (!battery.Available || battery.EstimatedPercent is null || age < TimeSpan.Zero || age > TimeSpan.FromSeconds(15))
            { deadline = null; lowSamples = 0; return; }
            if (battery.State != "discharging" || battery.EstimatedPercent >= settings.ThresholdPercent + 3)
            { Reset(); return; }
            if (shuttingDown || cancelled) return;
            if (battery.EstimatedPercent > settings.ThresholdPercent && deadline is null)
            { lowSamples = 0; return; }
            // Three consecutive samples avoid starting a warning on a single voltage dip.
            if (deadline is null && ++lowSamples >= 3) deadline = clock.GetUtcNow().AddMinutes(2);
            if (deadline is null || clock.GetUtcNow() < deadline) return;
            shuttingDown = true;
        }
        try { await shutdown(cancellation); }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        { lock (gate) { error = e.Message; } }
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try { await Check(stoppingToken); await Task.Delay(TimeSpan.FromSeconds(5), stoppingToken); }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
        }
    }

    static bool CanWrite(HttpContext context) =>
        context.Connection.RemoteIpAddress is { } ip && IPAddress.IsLoopback(ip) &&
        context.Request.Host.Host is "127.0.0.1" or "localhost" or "[::1]" &&
        context.Request.Headers.Origin == context.Request.Scheme + "://" + context.Request.Host;

    public static void MapEndpoints(WebApplication app)
    {
        app.MapGet("/api/power/protection", (BatteryProtection protection, IdleShutdown idle, ScreenBrightness brightness, HttpContext context) =>
        {
            context.Response.Headers.CacheControl = "no-store";
            return Results.Ok(protection.Snapshot() with { Idle = idle.Snapshot(), Brightness = brightness.Snapshot() });
        });
        app.MapPut("/api/power/protection", async (BatteryProtection protection, IdleShutdown idle, ScreenBrightness brightness, Settings value, HttpContext context) =>
        {
            if (!CanWrite(context)) return Results.Json(new { message = "Open Power settings from the Pi app." }, statusCode: 403);
            try { protection.Save(value); idle.Activity(); await brightness.Check(context.RequestAborted); return Results.Ok(protection.Snapshot() with { Idle = idle.Snapshot(), Brightness = brightness.Snapshot() }); }
            catch (ArgumentException e) { return Results.BadRequest(new { message = e.Message }); }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException)
            { return Results.Json(new { message = "Could not save Power settings." }, statusCode: 503); }
        });
        app.MapPut("/api/power/brightness", async (BatteryProtection protection, ScreenBrightness brightness, BrightnessInput value, HttpContext context) =>
        {
            if (!CanWrite(context)) return Results.Json(new { message = "Open Power settings from the Pi app." }, statusCode: 403);
            try
            {
                protection.Save(protection.Configuration() with { BrightnessPercent = value.Percent });
                await brightness.Check(context.RequestAborted);
                return Results.Ok(brightness.Snapshot());
            }
            catch (ArgumentException e) { return Results.BadRequest(new { message = e.Message }); }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException)
            { return Results.Json(new { message = "Could not save display brightness." }, statusCode: 503); }
        });
        app.MapPost("/api/power/protection/cancel", (BatteryProtection protection, IdleShutdown idle, string? reason, HttpContext context) =>
        {
            if (!CanWrite(context)) return Results.Json(new { message = "Open the battery warning from the Pi app." }, statusCode: 403);
            if (reason == "idle") idle.Activity(); else protection.Cancel();
            return Results.Ok(protection.Snapshot() with { Idle = idle.Snapshot() });
        });
        app.MapPost("/api/power/protection/activity", (IdleShutdown idle, HttpContext context) =>
        {
            if (!CanWrite(context)) return Results.Json(new { message = "Open the Pi app to report activity." }, statusCode: 403);
            idle.Activity(); return Results.NoContent();
        });
    }
    public sealed record BrightnessInput(int Percent);
}
