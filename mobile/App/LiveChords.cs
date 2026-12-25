namespace GuitarLab.Mobile;

sealed class LiveChords(IEnumerable<string> names, int shift, bool stream=false, double threshold=.004, bool clean=false)
{
    readonly List<GuitarChord> candidates=clean ? CleanShape(names) : Candidates(names,shift);
    readonly GuitarPitch? pitch=clean ? new GuitarPitch(ChordDetector.Rate) : null;
    readonly float[] noteBlock=new float[ChordDetector.Hop];
    int block;
    double energy;

    // Use the actual fretted pitches, including alternate tunings, capo and omitted strings.
    static List<GuitarChord> CleanShape(IEnumerable<string> targets)
    {
        var notes=targets.Select(n=>int.TryParse(n,out int midi)?midi:-1)
            .Where(n=>n>=0 && n<=127).Select(n=>n%12).Distinct().ToArray();
        return notes.Length<2 ? [] : [new GuitarChord("clean",notes,notes)];
    }
    readonly ChordDetector detector=new();
    readonly double[] window=new double[ChordDetector.Size];
    int count,busy,pcmCount;
    readonly short[] pcm=new short[ChordDetector.Hop];
    double phase,sum;
    int samples;

    // Reduce device-rate samples to the detector's 16 kHz stream.
    // Never queue work behind an older frame on a slow device.
    public void Feed(ReadOnlySpan<float> input,double rate,Action<string> report)
    {
        foreach(float sample in input) {
            sum+=sample; samples++; phase+=ChordDetector.Rate;
            if(phase<rate)continue;
            phase-=rate;
            double value=sum/samples;sum=0;samples=0;
            if(pitch!=null){
                noteBlock[pcmCount++]=(float)value;
                energy+=value*value;
                if(pcmCount==noteBlock.Length){
                    block++;
                    var level=(int)Math.Round(100000*Math.Sqrt(energy/pcmCount));
                    pitch.Feed(noteBlock,hz=>report($"note:{block}:{(int)Math.Round(hz*100)}:{level}"));
                    pcmCount=0;
                    energy=0;
                }
            } else if(stream){
                pcm[pcmCount++]=(short)Math.Clamp(value*32767,-32768,32767);
                if(pcmCount==pcm.Length){
                    pcmCount=0;
                    report("pcm:"+Convert.ToBase64String(System.Runtime.InteropServices.MemoryMarshal.AsBytes(pcm.AsSpan())));
                }
            }
            if(candidates.Count==0)continue;
            window[count++]=value;
            if(count<window.Length)continue;
            if(Interlocked.Exchange(ref busy,1)==0) {
                var frame=(double[])window.Clone();
                int frameEnd=block;
                _=Task.Run(()=>{
                    try {
                        var (_,chroma)=detector.Measure(frame,threshold);
                        var chord=chroma==null?null:MatchLive(chroma,candidates);
                        if(clean){
                            // A single ringing note isn't a failed strum.
                            bool multiple=chroma!=null && chroma.Max()>1e-9 &&
                                chroma.Count(v=>v>=chroma.Max()*.16)>=2;
                            report($"strum:{frameEnd}:{(chord!=null?1:multiple?0:-1)}");
                        } else if(stream||chord!=null)report(chord??"");
                    } finally { Volatile.Write(ref busy,0); }
                });
            }
            count-=ChordDetector.Hop;
            Array.Copy(window,ChordDetector.Hop,window,0,count);
        }
    }

    // Matching rules shared with the Pi's SongChordAnalysis.
    public static List<GuitarChord> Candidates(IEnumerable<string> names, int shift)
    {
        var candidates = new List<GuitarChord>();
        foreach (string name in names.Distinct(StringComparer.Ordinal))
        {
            try
            {
                var chord = GuitarChord.Parse(name);
                // Power chords have two distinct notes, even when played on three strings.
                if (chord.Notes.Length < 2) continue;
                int Transpose(int pitch) => (pitch + shift + 12) % 12;
                candidates.Add(new(name, chord.Notes.Select(Transpose).ToArray(), chord.Required.Select(Transpose).ToArray()));
            }
            catch (ArgumentException) { }
        }
        return candidates;
    }
    public static string? MatchLive(double[] chroma, List<GuitarChord> candidates)
    {
        double total = chroma.Sum(), peak = chroma.Max();
        if (total <= 1e-9) return null;
        string? best = null;
        double highest = 0, second = 0;
        foreach (var chord in candidates)
        {
            if (chord.Required.Any(note => chroma[note] < peak * .12)) continue;
            double coverage = chord.Notes.Sum(note => chroma[note]) / total;
            if (coverage < .70) continue;
            if (coverage > highest) { second = highest; highest = coverage; best = chord.Name; }
            else if (coverage > second) second = coverage;
        }
        return highest - second >= .045 ? best : null;
    }
}
