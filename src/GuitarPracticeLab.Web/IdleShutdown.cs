// Fresh desktop input/playback state owns the timer; browser activity also resets it.
public sealed class IdleShutdown : BackgroundService
{
    public sealed record State(DateTimeOffset? ShutdownAt, bool ShuttingDown, string? Error,
        string Status = "starting", double IdleSeconds = 0, DateTimeOffset? CheckedAt = null);
    readonly object gate = new();
    readonly BatteryProtection protection;
    readonly Func<double?> idleSeconds;
    readonly Func<CancellationToken, Task<UpsMonitor.Status>> battery;
    readonly Func<CancellationToken, Task> shutdown;
    readonly TimeProvider clock;
    DateTimeOffset activeAt;
    DateTimeOffset? deadline;
    bool shuttingDown;
    string? error;
    string status = "starting";
    double observedIdle;
    DateTimeOffset? checkedAt, unavailableSince;
    (bool Enabled, int Minutes, bool BatteryOnly)? previous;

    public IdleShutdown(BatteryProtection protection) : this(protection, Lessons.DesktopIdleSeconds,
        UpsMonitor.Read, Lessons.QueueBatteryShutdown, TimeProvider.System) { }
    public IdleShutdown(BatteryProtection protection, Func<double?> idleSeconds,
        Func<CancellationToken, Task<UpsMonitor.Status>> battery, Func<CancellationToken, Task> shutdown, TimeProvider clock)
    {
        this.protection = protection; this.idleSeconds = idleSeconds; this.battery = battery;
        this.shutdown = shutdown; this.clock = clock; activeAt = clock.GetUtcNow();
    }
    public State Snapshot() { lock (gate) return new(deadline, shuttingDown, error, status, observedIdle, checkedAt); }
    public void Activity()
    {
        lock (gate) { activeAt = clock.GetUtcNow(); observedIdle = 0; if (!shuttingDown) { deadline = null; error = null; status = "active"; } }
    }
    public async Task Check(CancellationToken cancellation = default)
    {
        var settings = protection.Snapshot();
        var options = (settings.IdleShutdownEnabled, settings.IdleMinutes, settings.IdleOnBatteryOnly);
        var sample = settings.IdleOnBatteryOnly ? await battery(cancellation) : null;
        var desktopIdle = idleSeconds();
        lock (gate)
        {
            var now = clock.GetUtcNow();
            checkedAt = now;
            if (previous != options) { previous = options; activeAt = now; deadline = null; error = null; shuttingDown = false; unavailableSince = null; }
            if (shuttingDown) return;
            if (!settings.IdleShutdownEnabled || settings.ShuttingDown)
            { activeAt = now; deadline = null; error = null; status = settings.ShuttingDown ? "battery-shutdown" : "disabled"; observedIdle = 0; return; }
            bool batteryKnown = sample?.Available == true && sample.SampledAt is { } at &&
                now - at >= TimeSpan.FromSeconds(-1) && now - at <= TimeSpan.FromSeconds(15);
            bool desktopKnown = desktopIdle is not null && double.IsFinite(desktopIdle.Value) && desktopIdle.Value >= 0;
            if (!desktopKnown || settings.IdleOnBatteryOnly && !batteryKnown)
            {
                // A missing reading is not user activity. Preserve the idle
                // origin, and allow a short monitoring gap without restarting
                // a warning. Never issue a shutdown while status is unknown.
                unavailableSince ??= now;
                if (now - unavailableSince >= TimeSpan.FromSeconds(15)) deadline = null;
                status = !desktopKnown ? "desktop-unavailable" : "battery-unavailable";
                return;
            }
            unavailableSince = null;
            if (settings.IdleOnBatteryOnly && sample!.State != "discharging")
            { activeAt = now; deadline = null; error = null; status = "external-power"; observedIdle = 0; return; }
            double idle = Math.Min(desktopIdle.GetValueOrDefault(), Math.Max(0, (now - activeAt).TotalSeconds));
            observedIdle = idle;
            double timeout = settings.IdleMinutes * 60;
            if (idle < timeout - 120) { deadline = null; error = null; status = "waiting"; return; }
            // Start a full two-minute warning before the selected idle limit.
            deadline ??= now.AddSeconds(120);
            status = "countdown";
            if (now < deadline) return;
            shuttingDown = true;
            status = "shutting-down";
        }
        try { await shutdown(cancellation); }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        { lock (gate) { error = e.Message; status = "shutdown-failed"; } }
    }
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try { await Check(stoppingToken); await Task.Delay(TimeSpan.FromSeconds(3), stoppingToken); }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
        }
    }
}
