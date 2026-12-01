using System.IO.Compression;
using System.Security.Cryptography;
using System.Text.Json;

var options = new JsonSerializerOptions(JsonSerializerDefaults.Web) { WriteIndented = true };
var repo = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "../../../../../"));
var fixtureRoot = Path.Combine(repo, "tests/fixtures/song-analysis");
string? reportPath = null;
string? audioMapPath = null;
bool establish = args.Contains("--establish-baseline");
for (int i = 0; i < args.Length; i++)
{
    if (args[i] == "--report" && i + 1 < args.Length) reportPath = args[++i];
    else if (args[i] == "--audio-map" && i + 1 < args.Length) audioMapPath = args[++i];
}
var audioMap = audioMapPath is null ? null : JsonSerializer.Deserialize<Dictionary<string,AudioFiles>>(File.ReadAllText(audioMapPath),options)!;
var reports = new List<object>();
int failures = 0, checkedPoints = 0, invariantChecks = 0;
void Check(bool good, string message)
{
    if (!good) { failures++; Console.Error.WriteLine("FAIL " + message); }
}
string? At(List<SongChordAnalysis.SongChordChange> changes, double time) => changes.LastOrDefault(c => c.Time <= time)?.Name;
List<(double[] Chroma, double[] Bass)?> Frames(List<Frame> values) => values.Select(f => f.Chroma is null ? ((double[], double[])?)null : (f.Chroma, f.Bass!)).ToList();

foreach (string path in Directory.GetFiles(fixtureRoot, "*.json.gz").Order())
{
    Fixture fixture;
    using (var input = new GZipStream(File.OpenRead(path), CompressionMode.Decompress))
        fixture = JsonSerializer.Deserialize<Fixture>(input, options)!;
    var candidates = SongChordAnalysis.Candidates(fixture.Sequence, 0);
    var originalFrames = Frames(fixture.Original);
    var backingFrames = fixture.Backing is null ? null : Frames(fixture.Backing);
    if (audioMap is not null)
    {
        if (!audioMap.TryGetValue(fixture.Id, out var files)) throw new ArgumentException("Missing audio paths for " + fixture.Id);
        originalFrames = await SongChordAnalysis.MeasureFrames(files.Original,CancellationToken.None);
        if (fixture.Backing is not null)
            backingFrames = await SongChordAnalysis.MeasureFrames(files.Backing ?? throw new ArgumentException("Missing backing for " + fixture.Id),CancellationToken.None);
    }
    var modes = new Dictionary<string, List<(double[] Chroma, double[] Bass)?>> { ["original"] = originalFrames };
    if (fixture.Backing is not null)
    {
        modes["backing"] = backingFrames!;
        var combined = originalFrames.ToList();
        SongChordAnalysis.CombineAlignedFrames(combined, backingFrames!);
        modes["combined"] = combined;
    }
    if(modes.TryGetValue("combined",out var combinedFrames))modes["pdf-guided"]=combinedFrames;
    foreach (var (mode, frames) in modes)
    {
        var timeline = SongChordAnalysis.BuildTimeline(frames, candidates, fixture.Sequence,mode=="pdf-guided",lyricHints:mode=="pdf-guided"?fixture.LyricHints:null,barTimings:fixture.BarTimings);
        double step = (double)ChordDetector.Size / ChordDetector.Rate;
        int drift = 0;
        if (fixture.Baselines.TryGetValue(mode, out var baseline))
        {
            for (int i = 0; i < frames.Count; i++)
                if (At(timeline, i * step) != At(baseline, i * step)) drift++;
        }
        else if (!establish && mode!="pdf-guided") Check(false, $"{fixture.Id}/{mode}: missing baseline");
        // Baselines detect changes, not correctness. Updating one requires listening
        // and reviewing the reported differences; it is never done in a normal run.
        if (!establish && mode!="pdf-guided") Check(drift == 0, $"{fixture.Id}/{mode}: {drift * step:F3}s changed from reviewed baseline");
        foreach (var label in fixture.Checkpoints.Where(c => (c.Mode=="combined"?"pdf-guided":c.Mode)==mode))
        {
            checkedPoints++;
            Check(At(timeline, label.Time) == label.Chord,
                $"{fixture.Id}/{mode} at {label.Time:F3}: expected {label.Chord}, got {At(timeline,label.Time)} ({label.Note})");
        }
        foreach (var span in fixture.Spans.Where(c => (c.Mode=="combined"?"pdf-guided":c.Mode)==mode))
        {
            checkedPoints++;
            for (double time = span.Start; time <= span.End; time += step)
                Check(At(timeline,time) == span.Chord,$"{fixture.Id}/{mode} passage {span.Start:F1}–{span.End:F1}: expected {span.Chord} at {time:F3}, got {At(timeline,time)}");
        }
        if (mode == "pdf-guided" && fixture.ExpectedSequence is {Length: >0})
        {
            string[] Collapse(IEnumerable<string?> names) => names.Where(n=>n is not null).Aggregate(new List<string>(),(list,name)=>{
                if(list.Count==0 || list[^1]!=name) list.Add(name!);return list;
            }).ToArray();
            var actual=Collapse(timeline.Select(c=>c.Name));
            var expected=Collapse(fixture.ExpectedSequence);
            var distance=Enumerable.Range(0,expected.Length+1).ToArray();
            foreach(var name in actual)
            {
                var next=new int[expected.Length+1];next[0]=distance[0]+1;
                for(int j=0;j<expected.Length;j++) next[j+1]=Math.Min(Math.Min(next[j]+1,distance[j+1]+1),distance[j]+(name==expected[j]?0:1));
                distance=next;
            }
            checkedPoints++;
            double similarity=1-(double)distance[^1]/Math.Max(actual.Length,expected.Length);
            Console.WriteLine($"REVIEW {fixture.Id}: PDF-order similarity {similarity:P1}, {distance[^1]} insertions/deletions/substitutions ({actual.Length} detected vs {expected.Length} printed chord runs). This is not measured audio accuracy. {fixture.ReferenceNote}");
        }
        if (mode == "pdf-guided" && fixture.RequireFullTrackReview)
        {
            bool complete = fixture.VerifiedTimeline is {Count: >0} && fixture.VerifiedTimeline[0].Time == 0
                && fixture.VerifiedThrough >= frames.Count*step-step && !string.IsNullOrWhiteSpace(fixture.ReviewSource);
            if(!complete) Console.WriteLine($"REVIEW {fixture.Id}: full-track reference unavailable; accuracy is not measured. Manual draft review remains available.");
            // Full accuracy and no-regression scoring are performed by quality.py
            // against this independent reference, not by snapshot equality here.
        }
        reports.Add(new { fixture.Id, mode, duration = frames.Count * step, changedSeconds = drift * step,
            changeCount = timeline.Count, changes = timeline, previousChanges = baseline, baselineAvailable = fixture.Baselines.ContainsKey(mode) });
        if (establish) fixture.Baselines[mode] = timeline;
        // Transposing the same evidence and candidate pitches must not change the
        // written labels or timing. This catches root-/key-specific scoring bugs.
        for (int shift = 1; shift < 12; shift++)
        {
            double[] Rotate(double[] input) => Enumerable.Range(0, 12).Select(i => input[(i - shift + 12) % 12]).ToArray();
            var rotated = frames.Select(f => f is { } v ? ((double[], double[])?) (Rotate(v.Chroma), Rotate(v.Bass)) : null).ToList();
            var transposed = SongChordAnalysis.BuildTimeline(rotated, SongChordAnalysis.Candidates(fixture.Sequence, shift), fixture.Sequence,mode=="pdf-guided",lyricHints:mode=="pdf-guided"?fixture.LyricHints:null,barTimings:fixture.BarTimings);
            invariantChecks++;
            Check(timeline.SequenceEqual(transposed), $"{fixture.Id}/{mode}: pitch-shift {shift} changes written timeline");
        }
        Console.WriteLine($"Checked {fixture.Id}/{mode}: {timeline.Count} changes, " + (fixture.Baselines.ContainsKey(mode)?$"{drift * step:F3}s baseline drift":"new draft for comparison; no inherited snapshot"));
    }
    if (establish && failures == 0)
    {
        using var output = new GZipStream(File.Create(path), CompressionLevel.SmallestSize);
        JsonSerializer.Serialize(output, fixture, options);
    }
}

// All twelve keys, not just the original problem's Am/Em/C/B names.
for (int shift = 0; shift < 12; shift++)
{
    double[] Pitches(params (int Pitch, double Value)[] notes)
    {
        var result = new double[12];
        foreach (var (pitch, value) in notes) result[(pitch + shift) % 12] = value;
        return result;
    }
    var minor = Pitches((4,.5),(7,.15),(11,.3),(0,.005));
    var slash = Pitches((0,.25),(4,.25),(7,.25),(11,.25));
    var bass = Pitches((11,1));
    foreach (bool reversed in new[] { false, true })
    {
        var names = new[] { "C", "C/B", "Am", "Em", "Fadd9", "G", "Gsus4" };
        var candidates = SongChordAnalysis.Candidates(reversed ? names.Reverse() : names, shift);
        foreach (var (tones, expected) in new[] { (minor, "Em"), (slash, "C/B") })
        {
            var result = SongChordAnalysis.BuildTimeline(Enumerable.Repeat<(double[],double[])?>((tones,bass),16).ToList(),candidates);
            invariantChecks++;
            Check(result.Count == 1 && result[0].Name == expected, $"slash/body discrimination shift={shift}, reversed={reversed}, expected={expected}");
        }
    }
}

// A wrong-length backing file must not alter the original evidence.
var single = new List<(double[] Chroma,double[] Bass)?> { (new double[12],new double[12]) };
var original = single[0];
SongChordAnalysis.CombineAlignedFrames(single, Enumerable.Repeat<(double[],double[])?>((new double[12],new double[12]),5).ToList());
Check(single[0] == original, "mismatched backing length modified original");
var sources = new[] { "SongChordAnalysis.cs", "ChordDetector.cs", "PdfChords.cs", "SongLibrary.cs" }.ToDictionary(name => name,
    name => Convert.ToHexStringLower(SHA256.HashData(File.ReadAllBytes(Path.Combine(repo,"src/GuitarPracticeLab.Web",name)))));
var fixtures = Directory.GetFiles(fixtureRoot,"*.json.gz").ToDictionary(path => Path.GetFileName(path),
    path => Convert.ToHexStringLower(SHA256.HashData(File.ReadAllBytes(path))));
var report = new { passed = failures == 0, baselineEstablished = establish, inputMode = audioMap is null ? "saved-features" : "audio-replay", failures, checkedPoints, invariantChecks, sources, fixtures,
    scope = "Reported passages and regression/invariance checks; not a whole-song transcription accuracy score.", cases = reports };
if (reportPath is not null) File.WriteAllText(reportPath,JsonSerializer.Serialize(report,options));
Console.WriteLine($"{checkedPoints} passage checkpoints; {invariantChecks} key/order checks; {failures} failures. Whole-song accuracy is not established.");
Environment.ExitCode = failures == 0 ? 0 : 1;

sealed class Frame { public double[]? Chroma {get;set;} public double[]? Bass {get;set;} }
sealed class AudioFiles { public string Original {get;set;}=""; public string? Backing {get;set;} }
sealed class Checkpoint { public string Mode {get;set;}="combined"; public double Time {get;set;} public string Chord {get;set;}=""; public string Note {get;set;}=""; }
sealed class Passage { public string Mode {get;set;}="combined"; public double Start {get;set;} public double End {get;set;} public string Chord {get;set;}=""; }
sealed class Fixture
{
    public string Id {get;set;}="";
    public string[] Sequence {get;set;}=[];
    public SongChordAnalysis.LyricHint[]? LyricHints {get;set;}
    public SongChordAnalysis.BarTiming[]? BarTimings {get;set;}
    public List<Frame> Original {get;set;}=[];
    public List<Frame>? Backing {get;set;}
    public List<Checkpoint> Checkpoints {get;set;}=[];
    public List<Passage> Spans {get;set;}=[];
    public Dictionary<string,List<SongChordAnalysis.SongChordChange>> Baselines {get;set;}=[];
    public Dictionary<string,List<SongChordAnalysis.SongChordChange>> PreviousBaselines {get;set;}=[];
    public string? BaselineReview {get;set;}
    public string[]? ExpectedSequence {get;set;}
    public string? ReferenceNote {get;set;}
    public bool RequireFullTrackReview {get;set;}
    public List<SongChordAnalysis.SongChordChange>? VerifiedTimeline {get;set;}
    public double VerifiedThrough {get;set;}
    public string? ReviewSource {get;set;}
}
