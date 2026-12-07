// Drives the display backlight, never the Pi's activity/power indicator LEDs.
public sealed class ScreenBrightness : BackgroundService
{
    public sealed record State(bool Available = false, int? Percent = null, int TargetPercent = 100,
        bool Dimmed = false, string? Error = null);
    readonly BatteryProtection protection;
    readonly Func<CancellationToken, Task<UpsMonitor.Status>> sample;
    readonly string root;
    readonly TimeProvider clock;
    readonly SemaphoreSlim gate = new(1, 1);
    State state = new();
    bool dimmed;
    int lowSamples;
    DateTimeOffset? lastSample;

    public ScreenBrightness(BatteryProtection protection) : this(protection, UpsMonitor.Read,
        Environment.GetEnvironmentVariable("GUITAR_BACKLIGHT_ROOT") ?? "/sys/class/backlight", TimeProvider.System) { }
    public ScreenBrightness(BatteryProtection protection, Func<CancellationToken, Task<UpsMonitor.Status>> sample,
        string root, TimeProvider clock)
    { this.protection = protection; this.sample = sample; this.root = root; this.clock = clock; }
    public State Snapshot() => Volatile.Read(ref state);

    public async Task Check(CancellationToken cancellation = default)
    {
        await gate.WaitAsync(cancellation);
        try
        {
            var settings = protection.Configuration();
            if (!settings.DimOnLowBattery) { dimmed = false; lowSamples = 0; lastSample = null; }
            else
            {
                var battery = await sample(cancellation);
                var age = battery.SampledAt is {} at ? clock.GetUtcNow() - at : TimeSpan.MaxValue;
                if (battery.Available && battery.EstimatedPercent is not null && age >= TimeSpan.FromSeconds(-1) && age <= TimeSpan.FromSeconds(15))
                {
                    if (battery.State != "discharging" || battery.EstimatedPercent >= 23)
                    { dimmed = false; lowSamples = 0; lastSample = battery.SampledAt; }
                    else if (battery.EstimatedPercent <= 20 && battery.SampledAt != lastSample)
                    { lastSample = battery.SampledAt; if (++lowSamples >= 3) dimmed = true; }
                    else if (!dimmed && battery.EstimatedPercent > 20) lowSamples = 0;
                }
                else lowSamples = 0; // Retain an existing dim level through a sensor gap.
            }
            int target = Math.Clamp((int)Math.Round(settings.BrightnessPercent * (dimmed ? 1 - settings.DimByPercent / 100.0 : 1)), 5, 100);
            string? device = Directory.Exists(root) ? Directory.EnumerateDirectories(root).Order(StringComparer.Ordinal)
                .FirstOrDefault(p => File.Exists(Path.Combine(p, "brightness")) && File.Exists(Path.Combine(p, "max_brightness"))) : null;
            if (device is null) { Volatile.Write(ref state, new(false, TargetPercent: target, Error: "This display has no backlight control.")); return; }
            int maximum = int.Parse(await File.ReadAllTextAsync(Path.Combine(device, "max_brightness"), cancellation));
            if (maximum <= 0) throw new IOException("The display returned an invalid backlight range.");
            string path = Path.Combine(device, "brightness");
            int current = int.Parse(await File.ReadAllTextAsync(path, cancellation));
            int level = Math.Clamp((int)Math.Round(maximum * target / 100.0), 1, maximum);
            if (current != level) await File.WriteAllTextAsync(path, level.ToString(System.Globalization.CultureInfo.InvariantCulture), cancellation);
            Volatile.Write(ref state, new(true, (int)Math.Round(level * 100.0 / maximum), target, dimmed));
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException or FormatException or OverflowException)
        { Volatile.Write(ref state, new(false, TargetPercent: protection.Configuration().BrightnessPercent, Error: "Could not adjust the display backlight.")); }
        finally { gate.Release(); }
    }
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try { await Check(stoppingToken); await Task.Delay(TimeSpan.FromSeconds(5), stoppingToken); }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
        }
    }
}
