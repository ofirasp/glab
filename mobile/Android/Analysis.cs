using Android.Graphics;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using Path=System.IO.Path;
using Pdf=UglyToad.PdfPig.PdfDocument;

namespace GuitarLab.Mobile;

[JsonSourceGenerationOptions(PropertyNamingPolicy=JsonKnownNamingPolicy.CamelCase)]
[JsonSerializable(typeof(SongRhythm))]
[JsonSerializable(typeof(SongChordAnalysis))]
partial class AndroidAnalysisJson : JsonSerializerContext {}

static partial class AutoSheet
{
    static double GLTextWidth(string text,double size,int bold){
        using var paint=new Paint {TextSize=(float)size,FakeBoldText=bold!=0};
        return paint.MeasureText(text);
    }
    static int GLWriteSheet(string plan,string path){
        using var doc=new Android.Graphics.Pdf.PdfDocument();
        using var paint=new Paint(PaintFlags.AntiAlias);
        int n=0;
        foreach(var page in JsonNode.Parse(File.ReadAllBytes(plan))!.AsArray()){
            using var info=new Android.Graphics.Pdf.PdfDocument.PageInfo.Builder(595,842,++n).Create()!;
            using var current=doc.StartPage(info)!;
            foreach(var item in page!.AsArray()){
                var row=item!;
                paint.TextSize=(float)(double)row["size"]!;
                paint.FakeBoldText=(bool)row["bold"]!;
                paint.Color=(bool)row["chord"]!?Color.Rgb(14,99,172):Color.Black;
                string label=(string)row["text"]!;
                paint.TextScaleX=1;
                paint.TextScaleX=Math.Min(1,(float)(double)row["width"]!/Math.Max(1,paint.MeasureText(label)));
                current.Canvas!.DrawText(label,(float)(double)row["x"]!,(float)(double)row["baseline"]!,paint);
            }
            doc.FinishPage(current);
        }
        using var output=File.Create(path);
        doc.WriteTo(output);
        return 0;
    }
}

static class AndroidAnalysis
{
    public static int Pages(string file){
        using var pdf=Pdf.Open(file);
        if(pdf.NumberOfPages is <1 or >100)throw new InvalidDataException("Choose a PDF with 1–100 pages.");
        return pdf.NumberOfPages;
    }
    public static double Duration(string file){
        using var mp3=new NLayer.MpegFile(file);
        double seconds=mp3.Duration.TotalSeconds;
        if(seconds<=0 || seconds>900)throw new InvalidDataException("Choose a playable MP3 of up to 15 minutes.");
        return seconds;
    }
    // Produce the same signed 16-bit mono inputs the shared analyzers use on iOS.
    static void Decode(string file,string mix,string? beats){
        using var mp3=new NLayer.MpegFile(file);
        using var output=new BinaryWriter(new BufferedStream(File.Create(mix)));
        using var low=beats==null?null:new BinaryWriter(new BufferedStream(File.Create(beats)));
        var samples=new float[8192];
        int read,phase=0,count=0;
        double sum=0,last=0;
        while((read=mp3.ReadSamples(samples,0,samples.Length))>0){
            for(int i=0;i+mp3.Channels<=read;i+=mp3.Channels){
                double sample=mp3.Channels==1?samples[i]:(samples[i]+samples[i+1])/2;
                int left=16000;
                while(left>0){
                    int step=Math.Min(left,mp3.SampleRate-phase);
                    sum+=sample*step;phase+=step;left-=step;
                    if(phase<mp3.SampleRate)continue;
                    double value=Math.Clamp(sum/mp3.SampleRate,-1,1)*32767;
                    output.Write((short)value);
                    if(++count>16000*901)throw new InvalidDataException("Recording exceeds 15 minutes.");
                    if(count%2==0 && count<=90*16000)low?.Write((short)((last+value)/2));
                    last=value;sum=phase=0;
                }
            }
        }
    }
    static readonly Regex Chord=new(@"^[A-G][#b]?(?:maj|min|dim|aug|sus|m|add)?[0-9]*(?:/[A-G][#b]?)?$");
    static List<string> Map(string file,JsonObject song,bool simple){
        using var doc=Pdf.Open(file);
        var positions=new JsonArray();
        var names=new List<string>();
        foreach(var page in doc.GetPages()){
            var hits=new JsonArray();
            foreach(var word in page.GetWords().OrderByDescending(w=>Math.Round(w.BoundingBox.Bottom/5)).ThenBy(w=>w.BoundingBox.Left)){
                var name=word.Text.Trim('|','(',')');
                if(name.Length>16||!Chord.IsMatch(name))continue;
                var box=word.BoundingBox;
                names.Add(name);
                hits.Add(new JsonObject{["name"]=name,["x"]=box.Left/page.Width,["y"]=(page.Number-box.Top/page.Height)/doc.NumberOfPages,
                    ["width"]=box.Width/page.Width,["height"]=box.Height/page.Height/doc.NumberOfPages});
            }
            positions.Add(new JsonObject{["number"]=page.Number,["chords"]=hits});
        }
        song[simple?"simplePositions":"sheetPositions"]=positions;
        return names;
    }
    public static void Process(string folder,Action<string> report){
        var temp=Directory.CreateTempSubdirectory();
        try{
            string Work(string name)=>Path.Combine(temp.FullName,name);
            string Media(string name)=>SongStore.Media(folder,name);
            var meta=Media("song.json");
            var song=SongStore.Read(meta);
            string audio=Media((string)song["audioFile"]!);
            report("Reading the recording…");
            var duration=Duration(audio);
            Decode(audio,Work("mix"),Work("beats"));
            var lines=File.Exists(Media("lyrics.txt"))
                ? File.ReadLines(Media("lyrics.txt")).Select(x=>x.Trim()).Where(x=>x.Length>0).ToArray()
                : Array.Empty<string>();
            bool hebrew=LyricAlignment.IsHebrew(lines);
            bool matchSpeech=hebrew || lines.Any(x=>x.Any(c=>char.IsLetter(c)&&c>127));
            string? music=null,engine="android-offline-v1";
            const string soloName="vocals.m4a";
            if(string.Equals((string?)song["audioFile"],soloName,StringComparison.OrdinalIgnoreCase) ||
               string.Equals((string?)song["backingFile"],soloName,StringComparison.OrdinalIgnoreCase) ||
               (File.Exists(Media(soloName)) && (string?)song["vocalsFile"]!=soloName))
                throw new IOException("Conflicting vocal file. Original kept.");
            bool replace=song["backingFile"]==null || (string?)song["backingMethod"] is "spectral-reduction" or "htdemucs" or "spleeter-moderate";
            if(replace && audio==Media("backing.m4a"))throw new IOException("Conflicting backing file.");
            try{
                report("Separating vocals on this device…");
                VocalSeparation.Run(audio,temp.FullName,Work("music.m4a"),Work("solo.m4a"),Work("music"),matchSpeech?Work("speech"):null,
                    percent=>report($"Separating vocals on this device… {percent}%"));
                music=Work("music");
            }catch(Exception e) when(e is not IOException){
                // A phone that cannot run the model can still import the song.
                Android.Util.Log.Warn("GuitarLab",e.ToString());
            }
            if(music!=null){
                File.Move(Work("solo.m4a"),Media(soloName),true);
                song["vocalsFile"]=soloName;
                if(replace){
                    if((string?)song["backingFile"]=="backing.mp3" && audio!=Media("backing.mp3"))File.Delete(Media("backing.mp3"));
                    File.Move(Work("music.m4a"),Media("backing.m4a"),true);
                    song["backingFile"]="backing.m4a";
                    song["backingMethod"]="spleeter-moderate";
                    song["backingDuration"]=song["duration"]?.DeepClone();
                }
                engine="spleeter-android-v1";
            }
            var wordTimes=new List<double[]>();
            if(music!=null && matchSpeech){
                var alphabet=LyricAlignment.OmniAlphabet(lines,hebrew);
                try{
                    report("Matching lyrics with Omnilingual…");
                    var speech=File.ReadAllBytes(Work("speech"));
                    var scores=alphabet.Length>1?LyricSpeech.Scores(speech,alphabet,temp.FullName,
                        percent=>report($"Matching lyrics with Omnilingual… {percent}%")):null;
                    if(scores!=null){
                        var timed=LyricAlignment.Align(lines,scores,hebrew,speech,wordTimes,alphabet);
                        if(timed.Count>0){
                            song["timedLyrics"]=timed;
                            song.Remove("lyricTiming");
                            engine="spleeter-omni-android-v1";
                        }
                    }
                }catch(Exception e){
                    // The song is still usable with estimated lyric times.
                    Android.Util.Log.Warn("GuitarLab",e.ToString());
                }
            }
            var ctx=AndroidAnalysisJson.Default;
            report("Finding beats and tempo…");
            if((bool?)song["rhythm"]?["confirmed"]!=true){
                try{
                    var result=SongRhythm.Analyze(Work("beats"),default).GetAwaiter().GetResult();
                    song["rhythm"]=JsonSerializer.SerializeToNode(result,ctx.SongRhythm);
                }catch(ArgumentException){}
            }
            var rhythm=song["rhythm"]?.Deserialize(ctx.SongRhythm);
            var bars=new List<SongChordAnalysis.BarTiming>();
            if(rhythm is {Bpm:>0} && SongRhythm.BeatsPerBar(rhythm.Meter)>0)
                bars.Add(new(0,60/rhythm.Bpm*SongRhythm.BeatsPerBar(rhythm.Meter),rhythm.FirstDownbeat??0));
            bool generate=AutoSheet.NeedsSheet(song);
            foreach(bool simple in new[]{false,true}){
                string? pdf=simple?"simple.pdf":(string?)song["pdfFile"];
                if(simple&&!File.Exists(Media(pdf!)))continue;
                var names=pdf!=null&&(simple||!generate)?Map(Media(pdf),song,simple):[];
                var key=simple?"simpleChordAnalysis":"chordAnalysis";
                if((bool?)song[key]?["corrected"]==true)continue;
                report("Matching chords to the recording…");
                bool guided=names.Count>1;
                if(!guided)names=(from root in "C C# D Eb E F F# G Ab A Bb B".Split()
                    from suffix in new[]{"","m","7","m7","maj7","sus4","sus2","5","dim"} select root+suffix).ToList();
                var analysis=SongChordAnalysis.Analyze(Work("mix"),names,(int?)song[key]?["shift"]??0,default,music,guided,null,bars.Count==0?null:bars).GetAwaiter().GetResult();
                if(analysis.Changes.Count>0)song[key]=JsonSerializer.SerializeToNode(analysis,ctx.SongChordAnalysis);
            }
            if(song["timedLyrics"]==null && lines.Length>0){
                var timed=new JsonArray();
                int total=lines.Sum(l=>l.Length),used=0;
                foreach(var line in lines){
                    timed.Add(new JsonObject{["time"]=duration*used/total,["text"]=line});
                    used+=line.Length;
                }
                song["timedLyrics"]=timed;
                song["lyricTiming"]="estimated";
            }
            if(generate){
                report("Creating chord sheet…");
                AutoSheet.Create(song,folder,temp.FullName,wordTimes);
            }
            song["processingEngine"]=engine;
            File.WriteAllText(meta,song.ToJsonString());
        }finally{temp.Delete(true);}
    }
}
