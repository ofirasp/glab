using System.Text.Json;

// Presentation estimate only. Shutdown/dimming continue to use the original UPS reading.
public sealed class UpsChargeDisplay
{
    public sealed record Calibration(double ResistanceOhms, DateTimeOffset MeasuredAt, double? FullVoltage = null, DateTimeOffset? FullMeasuredAt = null);
    public sealed record Estimate(int Percent, bool LoadCompensated, string State, bool FullChargeCalibrated);
    readonly double resistance;
    readonly double fullVoltage = 12.6;
    readonly bool fullChargeCalibrated;
    DateTimeOffset? previous;
    double filtered;
    int displayed;
    string state = "idle", pendingState = "idle";
    int pendingSamples;

    public UpsChargeDisplay(string path)
    {
        try
        {
            var value = JsonSerializer.Deserialize<Calibration>(File.ReadAllText(path), new JsonSerializerOptions(JsonSerializerDefaults.Web));
            if (value is not null && double.IsFinite(value.ResistanceOhms) && value.ResistanceOhms is >= 0 and <= 1.5
                && value.MeasuredAt > DateTimeOffset.UnixEpoch && value.MeasuredAt <= DateTimeOffset.UtcNow.AddMinutes(5))
            {
                resistance = value.ResistanceOhms;
                if (value.FullVoltage is >= 12 and <= 12.8 && value.FullMeasuredAt > DateTimeOffset.UnixEpoch
                    && value.FullMeasuredAt <= DateTimeOffset.UtcNow.AddMinutes(5))
                {
                    fullVoltage = value.FullVoltage.Value;
                    fullChargeCalibrated = true;
                }
            }
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or JsonException) { }
    }

    public Estimate Update(double voltage, double current, int rawPercent, DateTimeOffset sampledAt)
    {
        // Positive current enters the pack; subtract its voltage rise. Add back load sag.
        double target = Math.Clamp((voltage - current * resistance - 9) / (fullVoltage - 9) * 100, 0, 100);
        double elapsed = previous is null ? double.PositiveInfinity : (sampledAt - previous.Value).TotalSeconds;
        if (elapsed == 0) return new(displayed, resistance > 0, state, fullChargeCalibrated);
        if (elapsed < 0 || elapsed > 120)
        {
            filtered = target;
            displayed = (int)Math.Round(target);
            state = current <= -.04 ? "discharging" : current >= .04 ? "charging" : "idle";
            pendingSamples = 0;
        }
        else
        {
            UpdateState(current);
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
        return new(Math.Clamp(displayed, 0, 100), resistance > 0, state, fullChargeCalibrated);
    }

    void UpdateState(double current)
    {
        // A clear plug/unplug transition responds immediately. Near zero, use
        // separate enter/leave thresholds and three fresh readings to avoid chatter.
        string next = current <= -.04 ? "discharging" : current >= .04 ? "charging" : "idle";
        if (state == "charging" && current >= .015) next = "charging";
        else if (state == "discharging" && current <= -.015) next = "discharging";
        if (Math.Abs(current) >= .1) { state = next; pendingSamples = 0; return; }
        if (next == state) { pendingSamples = 0; return; }
        if (next != pendingState) { pendingState = next; pendingSamples = 0; }
        if (++pendingSamples >= 3) { state = next; pendingSamples = 0; }
    }
}
