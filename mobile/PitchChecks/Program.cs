using GuitarLab.Mobile;

var random = new Random(42);
foreach (int rate in new[] { 44100, 48000 })
{
    for (int midi = 38; midi <= 88; midi++)
    {
        double hz = 440 * Math.Pow(2, (midi - 69) / 12.0);
        var samples = new float[rate / 2];
        for (int i = 0; i < samples.Length; ++i)
        {
            double t = (double)i / rate, p = 2 * Math.PI * hz * t;
            samples[i] = (float)(.08 * Math.Exp(-3*t) *
                (Math.Sin(p) + .55*Math.Sin(2*p) + .22*Math.Sin(3*p)) + .001*(random.NextDouble()-.5));
        }
        var detector = new GuitarPitch(rate);
        var readings = new List<double>();
        foreach (var chunk in samples.Chunk(1024)) detector.Feed(chunk, readings.Add);
        if (readings.Count < 6 || readings.Any(v => !(Math.Abs(12*Math.Log2(v/hz)) < (midi <= 64 ? .02 : .25))))
            throw new Exception($"MIDI {midi} at {rate}: {string.Join(", ",readings)}");
    }
    var noise = new GuitarPitch(rate);
    noise.Feed(new float[rate], AssertQuiet);
    noise.Feed(Enumerable.Range(0, rate).Select(_ => .02f*(random.NextSingle()-.5f)).ToArray(), AssertQuiet);
    Console.WriteLine($"PASS {rate} Hz, D2 through E6, silence and noise");
}
static void AssertQuiet(double value)
{
    if (value != 0) throw new Exception($"False detection {value}");
}

foreach(int rate in new[]{44100,48000})
foreach(int shift in new[]{0,2,7,12})
foreach(var (name,notes) in new[]{("Em",new[]{40,47,52,55,59,64}),("C",new[]{48,52,55,60,64}),("G",new[]{43,47,50,55,59,67})})
{
    var source=new LiveChords(["C","D","Em","G"],shift);
    var result=new TaskCompletionSource<string>(TaskCreationOptions.RunContinuationsAsynchronously);
    float[] signal=Enumerable.Range(0,rate/3).Select(i=>(float)notes.Sum(n=>{
        var phase=2*Math.PI*440*Math.Pow(2,(n+shift-69)/12.0)*i/rate;
        return .04*(Math.Sin(phase)+.4*Math.Sin(phase*2)+.2*Math.Sin(phase*3));
    })).ToArray();
    foreach(var chunk in signal.Chunk(1024)) source.Feed(chunk,rate,c=>result.TrySetResult(c));
    var heard=await result.Task.WaitAsync(TimeSpan.FromSeconds(3));
    if(heard!=name)throw new Exception($"Expected {name}, got {heard}");
    Console.WriteLine($"PASS {rate} Hz {name} shift {shift}");
}

foreach(int rate in new[]{44100,48000})
{
    var stream = new LiveChords([],0,true);
    int blocks=0;
    stream.Feed(new float[rate],rate,s=>{
        if(!s.StartsWith("pcm:") || Convert.FromBase64String(s[4..]).Length!=2048)
            throw new Exception("Invalid strum audio block");
        blocks++;
    });
    if(blocks!=16000/1024)throw new Exception($"Wrong PCM rate at {rate}");
    Console.WriteLine($"PASS {rate} Hz to 16 kHz strum stream");
}
