using System.Text.Json;

static void Check(bool condition, string message) { if (!condition) throw new Exception(message); }
string root = Path.Combine(Path.GetTempPath(), "glab-ups-display-" + Guid.NewGuid().ToString("N"));
Directory.CreateDirectory(root);
try
{
    string path = Path.Combine(root, "calibration.json");
    var now = DateTimeOffset.UtcNow;
    void Calibration(double resistance) => File.WriteAllText(path, JsonSerializer.Serialize(new { resistanceOhms = resistance, measuredAt = now }));
    Calibration(.5);
    var display = new UpsChargeDisplay(path);
    // Same underlying battery voltage with a measured 0.5-ohm load/charge response.
    var plugged = display.Update(12.425, .05, 95, now);
    var unplugged = display.Update(12.15, -.5, 88, now.AddSeconds(5));
    Check(plugged.LoadCompensated && plugged.Percent == unplugged.Percent, "Plug/unplug must preserve charge for the calibrated voltage/current step");
    for (int i = 2; i < 60; i++)
    {
        var result = display.Update(i % 2 == 0 ? 12.425 : 12.15, i % 2 == 0 ? .05 : -.5, i % 2 == 0 ? 95 : 88, now.AddSeconds(5 * i));
        Check(result.Percent == plugged.Percent, "Repeated charger transitions must not accumulate charge or percentage offsets");
    }
    // Recorded near-full charger/battery/charger sequence: raw values span 91–95%.
    Calibration(.237091);
    int[] recorded = new (double Voltage, double Current, int Raw)[]
    {
        (12.4064,.0334,95), (12.294,-.403,92), (12.276,-.486,91),
        (12.279,-.419,91), (12.389,.087,94), (12.378,.017,94)
    }.Select(v => new UpsChargeDisplay(path).Update(v.Voltage,v.Current,v.Raw,now).Percent).ToArray();
    Check(recorded.Max()-recorded.Min()<=1, "Measured plug/unplug sequence stays within one displayed point even across restarts");
    // Missing/invalid calibration leaves the estimate usable, without claiming calibration.
    foreach (string text in new[] { "{", "{\"resistanceOhms\":-1}", "{\"resistanceOhms\":99}", "{\"resistanceOhms\":0.5}", "{\"resistanceOhms\":0.5,\"measuredAt\":\"2099-01-01T00:00:00Z\"}" })
    {
        File.WriteAllText(path, text);
        var fallback = new UpsChargeDisplay(path).Update(12.4, .05, 94, now);
        Check(!fallback.LoadCompensated && fallback.Percent == 94, "Invalid calibration must fall back to voltage estimate");
    }
    File.Delete(path);
    var smooth = new UpsChargeDisplay(path);
    int first = smooth.Update(12.408, .05, 95, now).Percent;
    for (int i = 1; i <= 120; i++)
        Check(smooth.Update(i % 2 == 0 ? 12.408 : 12.402, .05, i % 2 == 0 ? 95 : 94, now.AddSeconds(5 * i)).Percent == first,
            "94/95 boundary noise must not flicker");
    var step = new UpsChargeDisplay(path);
    int high = step.Update(12.42, .05, 95, now).Percent;
    int low = step.Update(12.06, -.5, 85, now.AddSeconds(5)).Percent;
    Check(high - low <= 1, "An uncalibrated large step must settle gradually");
    for (int i = 2; i <= 60; i++) low = step.Update(12.06, -.5, 85, now.AddSeconds(5 * i)).Percent;
    Check(low == 85, "A sustained real change must eventually be displayed");
    Check(step.Update(9.54, -.5, 15, now.AddSeconds(305)).Percent == 15, "Low-battery display must react immediately");
    int same = step.Update(12.6, .5, 100, now.AddSeconds(305)).Percent;
    Check(same == 15, "A duplicate sample timestamp must not advance the filter");
    Check(step.Update(12.24, -.5, 90, now.AddSeconds(600)).Percent == 90, "A long sampling gap starts a fresh estimate");
    Calibration(.5);
    Check(new UpsChargeDisplay(path).Update(12.425, .05, 95, now).Percent == plugged.Percent, "Calibration survives a new monitor instance");
    File.WriteAllText(path,JsonSerializer.Serialize(new {resistanceOhms=.237091,measuredAt=now,fullVoltage=12.40,fullMeasuredAt=now}));
    var endpoint = new UpsChargeDisplay(path);
    var knownFull = endpoint.Update(12.40+.05*.237091,.05,94,now);
    Check(knownFull.Percent==100 && knownFull.FullChargeCalibrated,"A measured charge-complete reference establishes the display's 100% point");
    var fullOnBattery=endpoint.Update(12.40-.5*.237091,-.5,91,now.AddSeconds(5));
    Check(fullOnBattery.Percent==100,"Unplugging does not erase the calibrated full reference");
    var partial=new UpsChargeDisplay(path).Update(11.38,0,66,now);
    Check(partial.Percent==70,"A lower voltage must still produce a partial estimate, rather than forcing 100%");
    Check(endpoint.Update(9.54,-.5,15,now.AddSeconds(10)).Percent==15,"Full-point calibration cannot hide a raw low-battery reading");
    foreach(var invalid in new[] {11.5,13.0})
    {
        File.WriteAllText(path,JsonSerializer.Serialize(new {resistanceOhms=.237091,measuredAt=now,fullVoltage=invalid,fullMeasuredAt=now}));
        Check(!new UpsChargeDisplay(path).Update(12.4,0,94,now).FullChargeCalibrated,"Reject an invalid full reference independently of the valid load correction");
    }
    File.WriteAllText(path,JsonSerializer.Serialize(new {resistanceOhms=.237091,measuredAt=now,fullVoltage=12.4}));
    Check(!new UpsChargeDisplay(path).Update(12.4,0,94,now).FullChargeCalibrated,"An unverified endpoint without a measurement time cannot claim full calibration");
    Calibration(.5);
    var indication = new UpsChargeDisplay(path);
    Check(indication.Update(12.4,.008,94,now).State=="idle", "Near-zero current does not assert charging or adapter presence");
    for(int i=1;i<=20;i++)
        Check(indication.Update(12.4,i%2==0?.029:.031,94,now.AddSeconds(i*5)).State=="idle", "30 mA boundary jitter must not flicker the bolt");
    Check(indication.Update(12.4,.2,94,now.AddSeconds(105)).State=="charging", "Clear charging begins immediately");
    for(int i=22;i<=40;i++)
        Check(indication.Update(12.4,i%2==0?.029:.031,94,now.AddSeconds(i*5)).State=="charging", "A charging indication stays steady through threshold noise");
    Check(indication.Update(12.4,.008,94,now.AddSeconds(205)).State=="charging", "One small reading does not clear charging");
    Check(indication.Update(12.4,.008,94,now.AddSeconds(210)).State=="charging", "Two small readings do not clear charging");
    Check(indication.Update(12.4,.008,94,now.AddSeconds(215)).State=="idle", "Sustained near-zero current clears charging");
    Check(indication.Update(12.4,.05,94,now.AddSeconds(220)).State=="idle", "Weak charging needs confirmation");
    Check(indication.Update(12.4,.05,94,now.AddSeconds(225)).State=="idle", "Two weak charging readings do not enable the bolt");
    Check(indication.Update(12.4,.05,94,now.AddSeconds(225)).State=="idle", "Repeated cached read does not count as a new sample");
    Check(indication.Update(12.4,.05,94,now.AddSeconds(230)).State=="charging", "Three distinct small charging readings enable the bolt");
    Check(indication.Update(12.3,-.4,91,now.AddSeconds(235)).State=="discharging", "Unplugging clears the bolt immediately");
    Check(indication.Update(12.4,.005,94,now.AddSeconds(500)).State=="idle", "A long sampling gap cannot preserve a stale charging bolt");
    Console.WriteLine("PASS calibrated plug/unplug continuity, repeated transitions, boundary jitter, gradual settling, immediate low readings, duplicate/stale samples, invalid calibration fallback restart persistence and stable charging indication with immediate strong transitions and measured full-charge endpoint");
}
finally { Directory.Delete(root, true); }
