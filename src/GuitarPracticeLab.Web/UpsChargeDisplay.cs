using System.Text.Json;

// Presentation estimate only. Shutdown/dimming continue to use the original UPS reading.
public sealed class UpsChargeDisplay
{
    public sealed record Calibration(double ResistanceOhms, DateTimeOffset MeasuredAt);
    public sealed record Estimate(int Percent, bool LoadCompensated);
    readonly double resistance;
    DateTimeOffset? previous;
    double filtered;
    int displayed;

    public UpsChargeDisplay(string path)
    {
        try
        {
            var value = JsonSerializer.Deserialize<Calibration>(File.ReadAllText(path), new JsonSerializerOptions(JsonSerializerDefaults.Web));
            if (value is not null && double.IsFinite(value.ResistanceOhms) && value.ResistanceOhms is >= 0 and <= 1.5
                && value.MeasuredAt > DateTimeOffset.UnixEpoch && value.MeasuredAt <= DateTimeOffset.UtcNow.AddMinutes(5))
                resistance = value.ResistanceOhms;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or JsonException) { }
    }

    public Estimate Update(double voltage, double current, int rawPercent, DateTimeOffset sampledAt)
    {
        // Positive current enters the pack; subtract its voltage rise. Add back load sag.
        double target = Math.Clamp((voltage - current * resistance - 9) / 3.6 * 100, 0, 100);
        double elapsed = previous is null ? double.PositiveInfinity : (sampledAt - previous.Value).TotalSeconds;
        if (elapsed == 0) return new(displayed, resistance > 0);
        if (elapsed < 0 || elapsed > 120)
        {
            filtered = target;
            displayed = (int)Math.Round(target);
        }
        else
        {
            filtered += (1 - Math.Exp(-elapsed / 45)) * (target - filtered);
            // A dead band keeps a rounded boundary such as 94/95 from flickering.
            if (filtered >= displayed + .75) displayed = (int)Math.Floor(filtered + .25);
            else if (filtered <= displayed - .75) displayed = (int)Math.Ceiling(filtered - .25);
        }
        // Low readings must remain visible immediately, even while the estimate is settling.
        if (rawPercent <= 20 && rawPercent < displayed)
        {
            displayed = rawPercent;
            filtered = Math.Min(filtered, rawPercent);
        }
        previous = sampledAt;
        return new(Math.Clamp(displayed, 0, 100), resistance > 0);
    }
}
