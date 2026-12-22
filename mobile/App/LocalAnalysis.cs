using System.Runtime.InteropServices;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;

namespace GuitarLab.Mobile;

[JsonSourceGenerationOptions(PropertyNamingPolicy=JsonKnownNamingPolicy.CamelCase)]
[JsonSerializable(typeof(SongRhythm))]
[JsonSerializable(typeof(SongChordAnalysis))]
partial class AnalysisJson : JsonSerializerContext {}

static class LocalAnalysis
{
    [DllImport("__Internal")] static extern int GLPCM(string source,string path,int rate);
    [DllImport("__Internal")] static extern int GLSeparate(IntPtr root,string input,string backing,string vocals,string soloPath,IntPtr callback);
    [DllImport("__Internal")] static extern int GLSpeech(IntPtr root,string input,string output,IntPtr callback,[MarshalAs(UnmanagedType.LPUTF8Str)] string? alphabet);
    [DllImport("__Internal")] static extern int GLHebrewLines(string path,string output);
    [DllImport("__Internal")] static extern int GLSheetMap(string path,string output);

#if INTEL_IOS_SIMULATOR
    [DllImport("__Internal")] static extern int GLAnalyze(string folder);
#endif
    public static async Task Run(string folder,Action<string> report)
    {
        var temp=Directory.CreateTempSubdirectory();
        string Work(string name)=>Path.Combine(temp.FullName,name);
        string Media(string name){
            if(string.IsNullOrWhiteSpace(name)||Path.GetFileName(name)!=name||name is "." or "..")
                throw new InvalidDataException("Invalid media name.");
            return Path.Combine(folder,name);
        }
        void Decode(string input,string name,int rate){
            if(GLPCM(input,Work(name),rate)!=0)throw new IOException("Cannot decode "+name);
        }
        try {
            var meta=Media("song.json");
            var song=JsonNode.Parse(File.ReadAllText(meta))!.AsObject();
            var wordTimes=new List<double[]>();
            var generate=AutoSheet.NeedsSheet(song);
            var audio=Media((string)song["audioFile"]!);
            if((double?)song["duration"] is >900)throw new IOException("Choose a recording of 15 minutes or less.");
#if INTEL_IOS_SIMULATOR
            // Intel Simulator crashes inside BNNS convolution. Isolate the spectral
            // pass so its estimates cannot replace existing manual corrections.
            report("Simulator · reducing vocals and estimating lyric timing…");
            foreach(var key in new[]{"audioFile","pdfFile","backingFile"})
                if((string?)song[key] is {Length:>0} name)File.Copy(Media(name),Work(name),true);
            foreach(var name in new[]{"simple.pdf","lyrics.txt"})
                if(File.Exists(Media(name)))File.Copy(Media(name),Work(name),true);
            File.Copy(meta,Work("song.json"));
            if(GLAnalyze(temp.FullName)!=0)throw new IOException("Simulator audio analysis failed.");
            var preview=JsonNode.Parse(File.ReadAllText(Work("song.json")))!;
            var backing=(string)preview["backingFile"]!;
            if(song["backingFile"]==null){
                File.Copy(Work(backing),Media(backing),true);
                foreach(var field in new[]{"backingFile","backingDuration","backingMethod"})
                    song[field]=preview[field]?.DeepClone();
            }
            song["timedLyrics"]??=preview["timedLyrics"]?.DeepClone();
            var backingPath=Work(backing);
            const string engine="spectral-simulator-v1";
#else
            report("Separating vocals on this device…");
            Decode(audio,"stereo",44100);
            if(GLSeparate(IntPtr.Zero,Work("stereo"),Work("music.m4a"),Work("voice.caf"),Work("solo.m4a"),IntPtr.Zero)!=0)
                throw new IOException("Vocal separation failed. Original kept.");
            File.Delete(Work("stereo"));
            const string soloName="vocals.m4a";
            if(string.Equals((string?)song["audioFile"],soloName,StringComparison.OrdinalIgnoreCase) ||
               string.Equals((string?)song["backingFile"],soloName,StringComparison.OrdinalIgnoreCase) ||
               (File.Exists(Media(soloName)) && (string?)song["vocalsFile"]!=soloName))
                throw new IOException("Conflicting vocal file. Original kept.");
            File.Copy(Work("solo.m4a"),Media(soloName),true);
            song["vocalsFile"]=soloName;
            if(song["backingFile"]==null || (string?)song["backingMethod"] is "spectral-reduction" or "htdemucs" or "spleeter-moderate"){
                if(audio==Media("backing.m4a"))throw new IOException("Conflicting backing file.");
                if((string?)song["backingFile"]=="backing.mp3" && audio!=Media("backing.mp3")) File.Delete(Media("backing.mp3"));
                File.Copy(Work("music.m4a"),Media("backing.m4a"),true);
                song["backingFile"]="backing.m4a";
                song["backingMethod"]="spleeter-moderate";
                song["backingDuration"]=song["duration"]?.DeepClone();
            }
            report("Matching lyrics to vocals…");
            var text=new[]{"lyrics.txt","supplied-lyrics.txt"}.Select(Media).FirstOrDefault(File.Exists);
            if(!generate && text==null && (string?)song["pdfFile"] is {Length:>0} sheet &&
               GLHebrewLines(Media(sheet),Work("hebrew.txt"))==0)
                text=Work("hebrew.txt");
            if(text!=null){
                var lines=File.ReadAllLines(text).Where(x=>!string.IsNullOrWhiteSpace(x)).ToArray();
                bool hebrew=LyricAlignment.IsHebrew(lines);
                bool omni=hebrew || lines.Any(x=>x.Any(c=>char.IsLetter(c)&&c>127));
                var alphabet=omni ? LyricAlignment.OmniAlphabet(lines,hebrew) : null;
                if(lines.Length>0 && (!omni || (OperatingSystem.IsIOSVersionAtLeast(17) && alphabet!.Length>1))){
                    if(omni)report("Matching lyrics with Omnilingual…");
                    Decode(Work("voice.caf"),"speech",16000);
                    var rc=GLSpeech(IntPtr.Zero,Work("speech"),Work("scores"),IntPtr.Zero,alphabet);
                    // An unsupported alphabet must not discard an otherwise usable song.
                    if(rc!=0 && rc!=6)throw new IOException("Could not analyze vocals.");
                    if(rc==0){
                        var timed=LyricAlignment.Align(lines,File.ReadAllBytes(Work("scores")),hebrew,
                            omni ? File.ReadAllBytes(Work("speech")) : null,wordTimes,alphabet);
                        if(timed.Count>0)song["timedLyrics"]=timed;
                        else if(!omni && (string?)song["backingMethod"]=="spleeter-moderate" && song["processingEngine"]==null)
                            song.Remove("timedLyrics");
                    }
                }
            }
            var backingPath=Work("music.m4a");
            const string engine="spleeter-omni-ios-v1";
#endif
            report("Finding beats and tempo…");
            Decode(audio,"beats",8000);
            Decode(audio,"mix",16000);
            Decode(backingPath,"music",16000);
            var ctx=AnalysisJson.Default;
            SongRhythm? rhythm=null;
            if((bool?)song["rhythm"]?["confirmed"]==true)rhythm=song["rhythm"].Deserialize(ctx.SongRhythm);
            else try {
                rhythm=await SongRhythm.Analyze(Work("beats"),CancellationToken.None);
                song["rhythm"]=JsonSerializer.SerializeToNode(rhythm,ctx.SongRhythm);
            } catch(ArgumentException){song.Remove("rhythm");}
            var bars=new List<SongChordAnalysis.BarTiming>();
            if(rhythm is {Bpm:>0} && SongRhythm.BeatsPerBar(rhythm.Meter)>0){
                bars.Add(new(0,60/rhythm.Bpm*SongRhythm.BeatsPerBar(rhythm.Meter),rhythm.FirstDownbeat??0));
                foreach(var p in rhythm.Points??[])
                    if(p.Bpm>0 && SongRhythm.BeatsPerBar(p.Meter)>0)
                        bars.Add(new(p.Time,60/p.Bpm*SongRhythm.BeatsPerBar(p.Meter),p.Time));
            }
            foreach(bool simple in new[]{false,true}){
                var pdf=simple?"simple.pdf":(string?)song["pdfFile"];
                if(simple&&!File.Exists(Media(pdf!)))continue;
                var names=new List<string>();
                if(pdf!=null && (simple || !generate)){
                    report("Reading chord positions from PDF…");
                    if(GLSheetMap(Media(pdf),Work("map"))!=0)throw new IOException("Cannot read PDF.");
                    var pages=JsonNode.Parse(File.ReadAllText(Work("map")))!.AsArray();
                    song[simple?"simplePositions":"sheetPositions"]=pages;
                    foreach(var page in pages)
                        foreach(var hit in page!["chords"]!.AsArray())names.Add((string)hit!["name"]!);
                }
                var key=simple?"simpleChordAnalysis":"chordAnalysis";
                if((bool?)song[key]?["corrected"]==true)continue;
                report(simple?"Matching the simple PDF…":"Analyzing chords and timing…");
                var guided=names.Count>1;
                if(names.Count==0)names.AddRange(from root in "C C# D Eb E F F# G Ab A Bb B".Split()
                    from suffix in new[]{"","m","7","m7","maj7","sus4","sus2","5","dim"} select root+suffix);
                var result=await SongChordAnalysis.Analyze(Work("mix"),names,(int?)song[key]?["shift"]??0,
                    CancellationToken.None,Work("music"),guided,null,bars.Count==0?null:bars);
                if(result.Changes.Count==0)throw new IOException("No reliable chords detected.");
                song[key]=JsonSerializer.SerializeToNode(result,ctx.SongChordAnalysis);
            }
            if(generate){
                report("Creating chord sheet PDF…");
                AutoSheet.Create(song,folder,temp.FullName,wordTimes);
            }
            report("Saving song to iCloud…");
            song["processingEngine"]=engine;
            File.WriteAllText(meta,song.ToJsonString());
        } finally {temp.Delete(true);}
    }

    // Viterbi over alternating blank and label states. Keep only two score rows.
}
