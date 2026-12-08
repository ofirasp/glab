var folder = Path.Combine(Path.GetTempPath(), "glab-battery-check-" + Guid.NewGuid());
Directory.CreateDirectory(folder);
try
{
    var clock = new TestClock();
    int percentage = 14, calls = 0; string direction = "discharging"; bool available = true, stale = false, fail = false;
    Task<UpsMonitor.Status> Sample(CancellationToken _) => Task.FromResult(available
        ? new UpsMonitor.Status(true, 9 + percentage * .036, direction == "charging" ? .2 : -.5, 5, percentage, direction, clock.Now.AddSeconds(stale ? -30 : 0), DisplayPercent: 100, LoadCompensated: true)
        : new UpsMonitor.Status(false));
    Task Shutdown(CancellationToken _) { calls++; if (fail) throw new IOException("Desktop rejected shutdown"); return Task.CompletedTask; }
    var path = Path.Combine(folder, "settings.json");
    var service = new BatteryProtection(Sample, Shutdown, clock, path);
    void Assert(bool value, string message) { if (!value) throw new Exception(message); }
    async Task Tick(int seconds = 5) { clock.Now = clock.Now.AddSeconds(seconds); await service.Check(); }
    async Task Trigger() { await Tick(); await Tick(); await Tick(); Assert(service.Snapshot().ShutdownAt == clock.Now.AddMinutes(2), "Full 120-second deadline"); }
    Assert(service.Snapshot().Enabled && service.Snapshot().ThresholdPercent == 15, "Default protection");
    await Tick(); await Tick(); Assert(service.Snapshot().ShutdownAt is null, "Ignore transient dip");
    percentage = 20; await Tick(); percentage = 14; await Trigger();
    var deadline = service.Snapshot().ShutdownAt;
    service.Save(new(true,15,true,45,false));Assert(service.Snapshot().ShutdownAt==deadline,"Idle preference changes do not reset battery protection");
    await Tick(119); Assert(calls == 0, "Must not shut down early");
    percentage = 16; await Tick(1); Assert(calls == 1, "Small estimate fluctuations do not freeze countdown");
    await Tick(10); Assert(calls == 1, "One shutdown only");
    direction = "charging"; await Tick(); Assert(service.Snapshot().ShutdownAt is null, "Charging resets state");
    direction = "discharging"; percentage = 14; await Trigger(); service.Cancel(); await Tick(180);
    Assert(calls == 1 && service.Snapshot().Cancelled, "Cancel suppresses this discharge episode");
    percentage = 18; await Tick(); percentage = 14; await Trigger();
    available = false; await Tick(); Assert(service.Snapshot().ShutdownAt is null, "Missing sensor cancels countdown");
    available = true; await Trigger(); stale = true; await Tick(180);
    Assert(calls == 1 && service.Snapshot().ShutdownAt is null, "Stale sensor cannot cause shutdown");
    stale = false; await Trigger(); direction = "charging"; await Tick();
    Assert(service.Snapshot().ShutdownAt is null, "Connecting charger cancels active warning");
    direction = "discharging"; await Trigger(); percentage = 18; await Tick();
    Assert(service.Snapshot().ShutdownAt is null, "Recovery hysteresis cancels warning");
    service.Save(new(false, 20)); percentage = 5; await Tick(180); Assert(calls == 1, "Disabled protection");
    service.Save(new(true, 25)); Assert(new BatteryProtection(Sample, Shutdown, clock, path).Snapshot().ThresholdPercent == 25, "Settings persist");
    foreach (int invalid in new[] { 0, 4, 51, 101 })
    { try { service.Save(new(true, invalid)); throw new Exception("Invalid threshold accepted"); } catch (ArgumentException) { } }
    fail = true; await Trigger(); await Tick(120);
    Assert(calls == 2 && service.Snapshot().Error == "Desktop rejected shutdown", "Report desktop failure");
    await Tick(60); Assert(calls == 2, "Do not repeatedly queue failed shutdowns");
    var idleProtection = new BatteryProtection(Sample, Shutdown, clock, Path.Combine(folder,"idle-settings.json"));
    idleProtection.Save(new(false,15,true,5,true));
    double? desktopIdle=0;bool batteryAvailable=true;string batteryState="discharging";int idleCalls=0;
    Task<UpsMonitor.Status> IdleBattery(CancellationToken _) => Task.FromResult(new UpsMonitor.Status(batteryAvailable,10,-.3,3,28,batteryState,clock.Now));
    var idleService = new IdleShutdown(idleProtection,()=>desktopIdle,IdleBattery,_=>{idleCalls++;return Task.CompletedTask;},clock);
    async Task IdleTick(int seconds){clock.Now=clock.Now.AddSeconds(seconds);if(desktopIdle is not null)desktopIdle+=seconds;await idleService.Check();}
    await idleService.Check();await IdleTick(179);Assert(idleService.Snapshot().ShutdownAt is null,"Idle warning must wait until final two minutes");
    await IdleTick(1);Assert(idleService.Snapshot().ShutdownAt==clock.Now.AddMinutes(2),"Idle warning deadline");
    desktopIdle=0;await idleService.Check();Assert(idleService.Snapshot().ShutdownAt is null,"Interaction resets idle warning");
    await IdleTick(180);Assert(idleService.Snapshot().ShutdownAt is not null,"New idle warning");
    idleService.Activity();Assert(idleService.Snapshot().ShutdownAt is null,"Browser interaction cancels warning");
    desktopIdle=0;await idleService.Check();
    for(int i=0;i<5;i++){clock.Now=clock.Now.AddSeconds(300);desktopIdle=0;await idleService.Check();}
    Assert(idleCalls==0&&idleService.Snapshot().ShutdownAt is null,"Playback keeps desktop idle at zero, even beyond timeout");
    await IdleTick(180);batteryState="charging";await idleService.Check();Assert(idleService.Snapshot().ShutdownAt is null,"Battery-only mode excludes charger");
    batteryState="discharging";batteryAvailable=false;await IdleTick(600);Assert(idleCalls==0,"Battery-only mode requires known power state");
    idleProtection.Save(new(false,15,true,5,false));await idleService.Check();
    await IdleTick(180);Assert(idleService.Snapshot().ShutdownAt is not null,"Always mode works without UPS readings");
    desktopIdle=null;await idleService.Check();Assert(idleService.Snapshot().Status=="desktop-unavailable"&&idleCalls==0,"Unknown desktop state suppresses shutdown");
    await IdleTick(16);Assert(idleService.Snapshot().ShutdownAt is null,"Prolonged unknown state cancels the warning");
    desktopIdle=0;await idleService.Check();await IdleTick(180);await IdleTick(119);Assert(idleCalls==0,"Idle shutdown not early");
    await IdleTick(1);await IdleTick(10);Assert(idleCalls==1,"Idle shutdown exactly once after selected five minutes");
    idleProtection.Save(new(false,15,false,30,false));await idleService.Check();Assert(idleService.Snapshot().ShutdownAt is null,"Disabling idle clears warning");
    var loadedIdle=new BatteryProtection(Sample,Shutdown,clock,Path.Combine(folder,"idle-settings.json")).Snapshot();
    Assert(!loadedIdle.IdleShutdownEnabled&&loadedIdle.IdleMinutes==30&&!loadedIdle.IdleOnBatteryOnly,"Idle preferences persist");
    Console.WriteLine("PASS idle limit and final two-minute warning, input/browser activity, continuous playback, battery-only/always modes, missing UPS/desktop state, disable and exactly-once simulated shutdown");
    var flakyProtection=new BatteryProtection(Sample,Shutdown,clock,Path.Combine(folder,"flaky-idle.json"));
    flakyProtection.Save(new(false,15,true,5,true));
    double elapsedIdle=0;bool missingDesktop=false,missingBattery=false;int flakyCalls=0;
    Task<UpsMonitor.Status> FlakyBattery(CancellationToken _) => Task.FromResult(new UpsMonitor.Status(!missingBattery,11,-.5,5,55,"discharging",clock.Now));
    var flaky=new IdleShutdown(flakyProtection,()=>missingDesktop?null:elapsedIdle,FlakyBattery,_=>{flakyCalls++;return Task.CompletedTask;},clock);
    await flaky.Check();
    for(int i=1;i<=61;i++){
        clock.Now=clock.Now.AddSeconds(3);elapsedIdle+=3;
        missingDesktop=i%20==0;missingBattery=i%20==10;await flaky.Check();
    }
    Assert(flaky.Snapshot().ShutdownAt is not null,"Intermittent missing status must not restart the entire idle interval");
    var flakyDeadline=flaky.Snapshot().ShutdownAt;
    for(int i=62;i<=102;i++){
        clock.Now=clock.Now.AddSeconds(3);elapsedIdle+=3;
        missingDesktop=i%20==0;missingBattery=i%20==10;await flaky.Check();
        if(missingDesktop||missingBattery)Assert(flakyCalls==0,"Never shut down on an unknown sample");
        if(clock.Now<flakyDeadline)Assert(flakyCalls==0,"Full warning during intermittent monitoring gaps");
    }
    Assert(flakyCalls==1,"Idle shutdown completes after transient desktop/battery gaps");
    Assert(flaky.Snapshot().CheckedAt==clock.Now&&flaky.Snapshot().Status=="shutting-down","Live service diagnostics reflect executed checks");
    Console.WriteLine("PASS recurring brief desktop/battery gaps cannot indefinitely reset idle time; fresh data required at shutdown and warning retained through short gaps");
    var displayRoot=Path.Combine(folder,"backlights");var panel=Path.Combine(displayRoot,"test-panel");Directory.CreateDirectory(panel);
    File.WriteAllText(Path.Combine(panel,"brightness"),"255");File.WriteAllText(Path.Combine(panel,"max_brightness"),"255");
    var displayPrefs=new BatteryProtection(Sample,Shutdown,clock,Path.Combine(folder,"display-settings.json"));
    displayPrefs.Save(new(false,15,BrightnessPercent:80,DimOnLowBattery:true,DimByPercent:30));
    int level=30;bool displaySensor=true,displayStale=false;string displayPower="discharging";
    Task<UpsMonitor.Status> DisplayBattery(CancellationToken _)=>Task.FromResult(new UpsMonitor.Status(displaySensor,11,-.3,3,level,displayPower,clock.Now.AddSeconds(displayStale?-30:0),DisplayPercent:100,LoadCompensated:true));
    var display=new ScreenBrightness(displayPrefs,DisplayBattery,displayRoot,clock);
    int Raw()=>int.Parse(File.ReadAllText(Path.Combine(panel,"brightness")));
    async Task DisplayTick(){clock.Now=clock.Now.AddSeconds(5);await display.Check();}
    await DisplayTick();Assert(Raw()==204&&display.Snapshot().Percent==80,"Base brightness controls the actual backlight");
    level=20;await DisplayTick();await display.Check();await display.Check();Assert(!display.Snapshot().Dimmed,"Repeated reads of one low sample cannot trigger dimming");
    await DisplayTick();Assert(!display.Snapshot().Dimmed,"Ignore a short low-battery dip");await DisplayTick();Assert(display.Snapshot().Dimmed&&Raw()==143,"20 percent battery dims by 30 percent of the selected brightness");
    level=21;await DisplayTick();level=20;await DisplayTick();Assert(display.Snapshot().Dimmed&&Raw()==143,"Small battery changes do not flicker brightness");
    displaySensor=false;await DisplayTick();Assert(display.Snapshot().Dimmed&&Raw()==143,"Sensor gaps retain the last dim level");displaySensor=true;
    displayPrefs.Save(displayPrefs.Configuration() with {BrightnessPercent=60});await DisplayTick();Assert(Raw()==107,"Manual baseline changes while dimmed retain the configured relative reduction");
    displayPower="charging";await DisplayTick();Assert(!display.Snapshot().Dimmed&&Raw()==153,"Connecting the charger restores the saved baseline");
    displayPower="discharging";displayStale=true;await DisplayTick();await DisplayTick();await DisplayTick();Assert(!display.Snapshot().Dimmed,"Stale readings cannot initiate dimming");displayStale=false;
    await DisplayTick();await DisplayTick();await DisplayTick();Assert(display.Snapshot().Dimmed,"Automatic dimming works with shutdown protection disabled");
    displayPrefs.Save(displayPrefs.Configuration() with {DimOnLowBattery=false});await DisplayTick();Assert(!display.Snapshot().Dimmed&&Raw()==153,"Unchecking dimming restores brightness");
    displayPrefs.Save(displayPrefs.Configuration() with {BrightnessPercent=5,DimOnLowBattery=true,DimByPercent=90});await DisplayTick();await DisplayTick();await DisplayTick();Assert(Raw()==13&&display.Snapshot().TargetPercent==5,"Automatic reduction cannot black out the display");
    var restored=new BatteryProtection(Sample,Shutdown,clock,Path.Combine(folder,"display-settings.json")).Configuration();Assert(restored.BrightnessPercent==5&&restored.DimByPercent==90&&restored.DimOnLowBattery,"Display preferences survive restart");
    foreach(var invalid in new[]{restored with {BrightnessPercent=4},restored with {BrightnessPercent=101},restored with {DimByPercent=0},restored with {DimByPercent=91}}){try{displayPrefs.Save(invalid);throw new Exception("Invalid brightness accepted");}catch(ArgumentException){}}
    var unsupported=new ScreenBrightness(displayPrefs,DisplayBattery,Path.Combine(folder,"no-display"),clock);await unsupported.Check();Assert(!unsupported.Snapshot().Available,"Unsupported display is reported without breaking power protection");
    Console.WriteLine("PASS real backlight file writes, live baseline control, three fresh low samples, relative dimming at 20%, hysteresis, charging restoration, missing/stale sensors, minimum visible level and saved display settings");
    var previousBridge = Environment.GetEnvironmentVariable("GUITAR_LESSON_BROWSER");
    var bridge = Path.Combine(folder, "desktop"); Directory.CreateDirectory(bridge);
    Environment.SetEnvironmentVariable("GUITAR_LESSON_BROWSER", bridge);
    try
    {
        var session = Guid.NewGuid();
        void Desktop(object? result) => File.WriteAllText(Path.Combine(bridge, "status.json"),
            System.Text.Json.JsonSerializer.Serialize(new { heartbeat = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() / 1000.0,
                desktopControls = true, desktopSessionId = session, desktopResult = result }));
        Desktop(null);
        var queued = Lessons.QueueBatteryShutdown(default);
        using var command = System.Text.Json.JsonDocument.Parse(File.ReadAllText(Path.Combine(bridge, "request.json")));
        var id = command.RootElement.GetProperty("id").GetGuid();
        Assert(command.RootElement.GetProperty("action").GetString() == "poweroff" &&
            command.RootElement.GetProperty("desktopSessionId").GetGuid() == session, "Session-bound poweroff command");
        Desktop(new { id, error = "" }); await queued;
        var rejected = Lessons.QueueBatteryShutdown(default);
        using var request = System.Text.Json.JsonDocument.Parse(File.ReadAllText(Path.Combine(bridge, "request.json")));
        Desktop(new { id = request.RootElement.GetProperty("id").GetGuid(), error = "Not permitted" });
        try { await rejected; throw new Exception("Desktop error ignored"); }
        catch (IOException e) { Assert(e.Message == "Not permitted", "Desktop error propagated"); }
    }
    finally { Environment.SetEnvironmentVariable("GUITAR_LESSON_BROWSER", previousBridge); }
    Console.WriteLine("PASS battery threshold persistence, transient dips, full 120-second countdown, exactly-once shutdown, cancellation, charging/recovery, stale/missing sensor, disabled state, validation and desktop errors. No system shutdown commands executed.");
}
finally { Directory.Delete(folder, true); }

sealed class TestClock : TimeProvider
{
    public DateTimeOffset Now = DateTimeOffset.Parse("2026-12-03T10:00:00Z");
    public override DateTimeOffset GetUtcNow() => Now;
}
