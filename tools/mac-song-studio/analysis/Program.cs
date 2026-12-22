using System.Text.Json;

var json = new JsonSerializerOptions(JsonSerializerDefaults.Web);
if (args[0]=="sheet")
{
    var pages=PdfChords.Parse(File.ReadAllText(args[1]));
    var sequence=PdfChords.Sequence(pages);
    var loops=PdfChords.InstrumentalLoops(pages);
    Console.Write(JsonSerializer.Serialize(new {pages,sequence,loops},json));
    return;
}
var job=JsonSerializer.Deserialize<Job>(File.ReadAllText(args[1]),json)!;
using var deadline=new CancellationTokenSource(TimeSpan.FromMinutes(15));
var rhythm=job.Rhythm;
if(rhythm is null)
{
    try { rhythm=await SongRhythm.Analyze(job.Audio,deadline.Token); }
    catch(ArgumentException e){Console.Error.WriteLine(e.Message);}
}
var bars=new List<SongChordAnalysis.BarTiming>();
if(rhythm is {Bpm:>0} && SongRhythm.BeatsPerBar(rhythm.Meter)>0)
{
    bars.Add(new(0,60/rhythm.Bpm*SongRhythm.BeatsPerBar(rhythm.Meter),rhythm.FirstDownbeat??0));
    foreach(var point in rhythm.Points??[])
        if(point.Bpm>0 && SongRhythm.BeatsPerBar(point.Meter)>0)
            bars.Add(new(point.Time,60/point.Bpm*SongRhythm.BeatsPerBar(point.Meter),point.Time));
}
var guided=job.Sequence.Length>1;
var candidates=job.Sequence.Length>0 ? job.Sequence :
    (from root in "C C# D Eb E F F# G Ab A Bb B".Split()
     from suffix in new[]{"","m","7","m7","maj7","sus4","sus2","5","dim"} select root+suffix).ToArray();
var analysis=await SongChordAnalysis.Analyze(job.Audio,candidates,job.Shift,deadline.Token,
    job.Backing,guided,job.Hints,bars.Count>0?bars:null,job.Loops);
if(analysis.Changes.Count==0)throw new InvalidDataException("No reliable chords detected.");
Console.Write(JsonSerializer.Serialize(new {rhythm,analysis},json));

record Job(string Audio,string Backing,int Shift,string[] Sequence,SongRhythm? Rhythm,
    SongChordAnalysis.LyricHint[]? Hints,SongChordAnalysis.PdfLoop[]? Loops);
