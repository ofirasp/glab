using System.Buffers.Binary;
using System.Diagnostics;
using System.Numerics;

public sealed record SongChordAnalysis(int Shift, List<SongChordAnalysis.SongChordChange> Changes, bool Corrected = false)
{
    public sealed record SongChordChange(double Time, string? Name, int? PdfChordIndex = null);
    public sealed record BarTiming(double Time,double Seconds,double Start);
    public sealed record LyricHint(double Time, int PdfChordIndex, double CtcTime, double AsrTime, string? Chord = null, bool SectionStart = false);
    public sealed record PdfLoop(int Start,int End,int Next);


    public static async Task<SongChordAnalysis> Analyze(string audio, IEnumerable<string> names, int shift, CancellationToken cancellation, string? backing = null, bool pdfGuided = false, IReadOnlyList<LyricHint>? lyricHints = null, IReadOnlyList<BarTiming>? barTimings = null, IReadOnlyList<PdfLoop>? pdfLoops = null, double? pdfStart = null)
    {
        var sequence = names.ToArray();
        var candidates = Candidates(sequence, shift);
        if (candidates.Count == 0)
            throw new ArgumentException("No supported chord names were found in the PDF text.");

        var frames = await MeasureFrames(audio, cancellation);
        if (!string.IsNullOrEmpty(backing))
        {
            try
            {
                var accompaniment = await MeasureFrames(backing, cancellation);
                CombineAlignedFrames(frames, accompaniment);
            }
            catch (Exception error) when (error is IOException or ArgumentException or System.ComponentModel.Win32Exception)
            { Console.Error.WriteLine("Backing analysis unavailable; using original: " + error.Message); }
        }
        return new(shift, BuildTimeline(frames, candidates, sequence, pdfGuided, lyricHints, barTimings, pdfLoops,pdfStart));
    }

    // Shared by the audio pipeline and recording regression checks. This consumes
    // normalized evidence, not song names, titles or per-recording settings.
    internal static void CombineAlignedFrames(List<(double[] Chroma, double[] Bass)?> frames,
        List<(double[] Chroma, double[] Bass)?> accompaniment)
    {
        if (Math.Abs(accompaniment.Count - frames.Count) > 2) return;
        for (int i = 0; i < Math.Min(frames.Count, accompaniment.Count); i++)
        {
            if (accompaniment[i] is not { } instrumental) continue;
            if (frames[i] is not { } original) { frames[i] = instrumental; continue; }
            frames[i] = (original.Chroma.Select((v,p) => .4*v + .6*instrumental.Chroma[p]).ToArray(),
                original.Bass.Select((v,p) => .4*v + .6*instrumental.Bass[p]).ToArray());
        }
    }

    internal static async Task<List<(double[] Chroma, double[] Bass)?>> MeasureFrames(string audio, CancellationToken cancellation)
    {
#if !IOS && !ANDROID
        var info = new ProcessStartInfo("ffmpeg")
        {
            RedirectStandardOutput = true, RedirectStandardError = true, UseShellExecute = false
        };
        foreach (string argument in new[] { "-nostdin", "-v", "error", "-i", audio, "-vn", "-ac", "1",
                     "-ar", "16000", "-f", "s16le", "pipe:1" })
            info.ArgumentList.Add(argument);

#endif
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(cancellation);
        deadline.CancelAfter(TimeSpan.FromMinutes(3));
#if !IOS && !ANDROID
        using var process = Process.Start(info) ?? throw new IOException("Could not start FFmpeg.");
        var errors = process.StandardError.ReadToEndAsync();
#endif
        var bytes = new byte[ChordDetector.Size * 2];
        var samples = new double[ChordDetector.Size];
        var frames = new List<(double[] Chroma, double[] Bass)?>();
        try
        {
#if IOS || ANDROID
            using var stream = File.OpenRead(audio);
#else
            var stream = process.StandardOutput.BaseStream;
#endif
            // Estimate a stable concert-pitch offset from the opening minute.
            // Buffer complete windows, preserving sample positions and duration.
            var opening = new byte[bytes.Length * (ChordDetector.Rate * 60 / ChordDetector.Size)];
            int read = await stream.ReadAtLeastAsync(opening, opening.Length, false, deadline.Token);
            double tuning = EstimateRecordingTuning(opening.AsSpan(0,read));
            var detector = new ChordDetector(tuning);
            void Measure(ReadOnlySpan<byte> window)
            {
                for (int i = 0; i < samples.Length; i++)
                    samples[i] = BinaryPrimitives.ReadInt16LittleEndian(window.Slice(i * 2, 2)) / 32768.0;
                var (_, chroma) = detector.Measure(samples, .003);
                double total = chroma?.Sum() ?? 0;
                if (total <= 1e-9) frames.Add(null);
                else
                {
                    for (int pitch = 0; pitch < chroma!.Length; pitch++) chroma[pitch] /= total;
                    frames.Add((chroma, detector.BassChroma()));
                }
            }
            for (int offset = 0; offset + bytes.Length <= read; offset += bytes.Length)
            {
                deadline.Token.ThrowIfCancellationRequested();
                Measure(opening.AsSpan(offset,bytes.Length));
            }
            if (read == opening.Length)
                while (await stream.ReadAtLeastAsync(bytes, bytes.Length, false, deadline.Token) == bytes.Length)
                    Measure(bytes);
#if !IOS && !ANDROID
            await process.WaitForExitAsync(deadline.Token);
            if (process.ExitCode != 0) throw new ArgumentException("Could not decode the original MP3.");
#endif
        }
        catch (OperationCanceledException) when (!cancellation.IsCancellationRequested)
        {
            throw new ArgumentException("Chord analysis timed out on this recording.");
        }
#if !IOS && !ANDROID
        finally
        {
            if (!process.HasExited) process.Kill(entireProcessTree: true);
            await errors;
        }
#endif
        return frames;
    }

    internal static double EstimateRecordingTuning(ReadOnlySpan<byte> pcm)
    {
        const int size = 8192;
        var histogram = new double[100];
        var fft = new Complex[size];
        int windows = 0;
        for (int offset = 0; offset + size*2 <= pcm.Length; offset += size*2)
        {
            for (int i = 0; i < size; i++)
                fft[i] = new(BinaryPrimitives.ReadInt16LittleEndian(pcm.Slice(offset+i*2,2)) / 32768.0
                    * (.5-.5*Math.Cos(2*Math.PI*i/(size-1))),0);
            for(int i=1,j=0;i<size;i++){int bit=size>>1;for(;(j&bit)!=0;bit>>=1)j^=bit;j^=bit;if(i<j)(fft[i],fft[j])=(fft[j],fft[i]);}
            for(int length=2;length<=size;length<<=1){var step=Complex.FromPolarCoordinates(1,-2*Math.PI/length);for(int i=0;i<size;i+=length){Complex w=1;for(int j=0;j<length/2;j++){var u=fft[i+j];var v=fft[i+j+length/2]*w;fft[i+j]=u+v;fft[i+j+length/2]=u-v;w*=step;}}}
            var peaks = Enumerable.Range(41,1058).Where(k => fft[k].Magnitude > fft[k-1].Magnitude && fft[k].Magnitude > fft[k+1].Magnitude)
                .OrderByDescending(k => fft[k].Magnitude).Take(12);
            foreach (int bin in peaks)
            {
                double left=Math.Log(fft[bin-1].Magnitude+1e-12), middle=Math.Log(fft[bin].Magnitude+1e-12), right=Math.Log(fft[bin+1].Magnitude+1e-12);
                double correction=.5*(left-right)/(left-2*middle+right);
                double midi=69+12*Math.Log2((bin+correction)*ChordDetector.Rate/size/440.0);
                double cents=(midi-Math.Round(midi))*100;
                int bucket=((int)Math.Round(cents)+100)%100;
                histogram[bucket]+=fft[bin].Magnitude;
            }
            windows++;
        }
        if (windows < 8 || histogram.Sum() < 1e-9) return 0;
        double Support(int center) => Enumerable.Range(-5,11).Sum(d => histogram[(center+d+100)%100]);
        int peak=Enumerable.Range(0,100).MaxBy(Support);
        double mass=Support(peak);
        if (mass < histogram.Sum()*.18) return 0;
        double offsetCents=Enumerable.Range(-5,11).Sum(d => d*histogram[(peak+d+100)%100])/mass;
        double tuning=(peak+offsetCents+150)%100-50;
        // The fixed templates tolerate small deviations. Only compensate a
        // substantial, concentrated recording-wide offset, not individual notes.
        return Math.Abs(tuning) >= 20 ? tuning : 0;
    }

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

    internal static List<SongChordChange> BuildTimeline(List<(double[] Chroma, double[] Bass)?> frames, List<GuitarChord> candidates, IReadOnlyList<string>? sequence = null, bool pdfGuided = false, IReadOnlyList<LyricHint>? lyricHints = null, IReadOnlyList<BarTiming>? barTimings = null, IReadOnlyList<PdfLoop>? pdfLoops = null, double? pdfStart = null)
    {
        const double secondsPerWindow = (double)ChordDetector.Size / ChordDetector.Rate;
        var changes = new List<SongChordChange>();
        var neighborhood = new double[12];
        var bass = new double[12];
        if (frames.Count == 0) return changes;
        // Choose a path through the whole track. Brief weak frames can support a
        // change without having to independently win two hard classification gates.
        const double changeCost = .30;
        int count = candidates.Count;
        var previous = new double[count];
        var scores = new double[count];
        var parents = new int[frames.Count, count];
        var evidenceByFrame = pdfGuided ? new double[frames.Count, count] : null;
        var transitions = new double[count, count];
        var slashBasses = new int[count];
        var triadSlash = new bool[count];
        Array.Fill(slashBasses, -1);
        var ordered = (sequence ?? []).Where(name => candidates.Any(c => c.Name == name)).ToArray();
        for (int target = 0; target < count; target++)
        {
            var chord = candidates[target];
            if (chord.Name.Contains('/'))
            {
                var written = GuitarChord.Parse(chord.Name);
                triadSlash[target] = GuitarChord.Parse(chord.Name.Split('/')[0]).Notes.Length <= 3;
                int shift = (chord.Required[0] - written.Required[0] + 12) % 12;
                slashBasses[target] = (GuitarChord.Parse(chord.Name.Split('/')[1]).Required[0] + shift) % 12;
            }
            for (int from = 0; from < count; from++)
            {
                if (from == target) continue;
                bool adjacent = false, near = false;
                for (int position = 0; position + 1 < ordered.Length; position++)
                {
                    if (ordered[position] != candidates[from].Name) continue;
                    adjacent |= ordered[position + 1] == chord.Name;
                    near |= position + 2 < ordered.Length && ordered[position + 2] == chord.Name;
                }
                // A weak progression prior resolves ties without forcing a sheet's
                // exact order, which may omit an intro or repeat sections.
                var prior = candidates[from];
                bool suspension = prior.Required[0] == chord.Required[0]
                    && prior.Notes.Length == 3 && chord.Notes.Length == 3
                    && prior.Notes.Intersect(chord.Notes).Count() == 2
                    && (prior.Name.Contains("sus") || chord.Name.Contains("sus"));
                // A one-note suspension is often a brief guitar embellishment.
                bool embellishment = prior.Required[0] == chord.Required[0]
                    && Math.Abs(prior.Notes.Length-chord.Notes.Length)==1
                    && (prior.Notes.All(chord.Notes.Contains) || chord.Notes.All(prior.Notes.Contains))
                    && (prior.Name.EndsWith("add11") || chord.Name.EndsWith("add11") || prior.Name.EndsWith("6") || chord.Name.EndsWith("6"));
                double transition = embellishment ? .04 : suspension ? .14 : changeCost;
                transitions[from, target] = transition + (ordered.Length == 0 || adjacent ? 0 : near ? .04 : .12);
            }
        }
        for (int frame = 0; frame < frames.Count; frame++)
        {
            Array.Clear(neighborhood);
            Array.Clear(bass);
            // Keep smoothing local so longer neighboring chords do not bury brief changes.
            for (int offset = -1; offset <= 1; offset++)
            {
                int index = frame + offset;
                if (index < 0 || index >= frames.Count || frames[index] is not { } reading) continue;
                int weight = 2 - Math.Abs(offset);
                for (int pitch = 0; pitch < neighborhood.Length; pitch++)
                {
                    neighborhood[pitch] += weight * reading.Chroma[pitch];
                    bass[pitch] += weight * reading.Bass[pitch];
                }
            }
            double total = neighborhood.Sum(), bassTotal = bass.Sum();
            for (int index = 0; index < count; index++)
            {
                var chord = candidates[index];
                int root = chord.Required[0];
                // Bass lines also land on the third and fifth. A strong fifth
                // supports its parent chord instead of forcing a new root chord.
                double bassSupport = bass[root] + .25 * bass[chord.Required[1]];
                int fifth = (root + 7) % 12;
                if (chord.Notes.Contains(fifth)) bassSupport += .5 * bass[fifth];
                double energy = neighborhood.Sum(value => value * value);
                // Coverage alone rewards adding more notes: an extended chord then
                // beats its plain triad even when the extra notes are not present.
                double coverage = total > 0 ? chord.Notes.Sum(note => neighborhood[note]) / total : 0;
                double similarity = energy > 0 ? chord.Notes.Sum(note => neighborhood[note])
                    / Math.Sqrt(energy * chord.Notes.Length) : 0;
                double evidence = total > 0
                    ? .8 * similarity + .2 * coverage
                        + .34 * (bassTotal > 0 ? bassSupport / bassTotal : 0)
                        - (neighborhood[chord.Required[1]] < total * .035
                            && (bassTotal <= 0 || bass[root]/bassTotal < .55) ? .12 : 0)
                    : 0;
                if (slashBasses[index] >= 0)
                {
                    // Bass alone cannot establish the chord above it: B under
                    // E/G/B is Em, not evidence for C/B when C is absent.
                    // A triad needs its body root; extended guitar voicings may
                    // omit it. Cache that structural distinction outside the loop.
                    bool bodyRoot = !triadSlash[index] || (total > 0 && neighborhood[root] >= total*.035
                        && neighborhood[root] >= neighborhood.Max()*.15);
                    if (bodyRoot && bassTotal > 0) evidence += .3 * bass[slashBasses[index]] / bassTotal;
                    else if (!bodyRoot) evidence -= .12;
                }
                if(evidenceByFrame is not null) evidenceByFrame[frame,index]=evidence;
                int parent = index;
                double best = previous[index];
                for (int from = 0; from < count; from++)
                {
                    double score = previous[from] - transitions[from, index];
                    if (score > best) { best = score; parent = from; }
                }
                scores[index] = best + evidence;
                parents[frame, index] = parent;
            }
            (previous, scores) = (scores, previous);
        }

        // Keep an independent audio path: a short printed sequence may summarize
        // repeats, so consuming it once must not erase clear interior changes.
        int last = Array.IndexOf(previous, previous.Max());
        var path = new int[frames.Count];
        for (int frame = frames.Count - 1; frame >= 0; frame--)
        {
            path[frame] = last;
            last = parents[frame, last];
        }
        last = -1;
        for (int frame = 0; frame < frames.Count; frame++)
        {
            if (frames[frame] is null || path[frame] == last) continue;
            last = path[frame];
            changes.Add(new(Math.Round(frame * secondsPerWindow, 3), candidates[last].Name));
        }
        if (changes.Count > 1 && changes[0].Time < 1 && changes[1].Time - changes[0].Time < .5)
            changes.RemoveAt(0);
        if (pdfGuided && ordered.Length > 1 && ordered.Length <= Math.Min(3000,frames.Count) && frames.Any(f=>f is not null))
        {
            var guided = BuildPdfGuided(evidenceByFrame!,candidates,ordered,lyricHints,barTimings,pdfLoops,pdfStart);
            return RestoreAudioExcursions(guided,changes,evidenceByFrame!,candidates,ordered,barTimings,lyricHints,pdfStart);
        }
        return ordered.Length > 1 && ordered.Length <= 3000
            ? ResolvePdfHints(changes,candidates,ordered,frames) : changes;
    }

    // Restore only a sustained, strongly supported departure and return inside a
    // long guided hold. Boundaries already found by PDF decoding are untouched.
    // This is evidence for a repeat, not permission to force a change every bar.
    static List<SongChordChange> RestoreAudioExcursions(List<SongChordChange> guided,
        List<SongChordChange> audio,double[,] evidence,List<GuitarChord> candidates,
        string[] sequence,IReadOnlyList<BarTiming>? grids,IReadOnlyList<LyricHint>? hints,double? pdfStart)
    {
        const double window=(double)ChordDetector.Size/ChordDetector.Rate;
        var durations=audio.Zip(audio.Skip(1),(a,b)=>b.Time-a.Time).Where(d=>d>=1).Order().ToArray();
        if(durations.Length==0)return guided;
        double typical=durations[durations.Length/2];
        var validHints=(hints??[]).Where(h=>h.PdfChordIndex>=0&&h.PdfChordIndex<sequence.Length
            &&double.IsFinite(h.Time)&&h.Time>=0&&h.Time<evidence.GetLength(0)*window
            &&double.IsFinite(h.CtcTime)&&double.IsFinite(h.AsrTime)&&Math.Abs(h.CtcTime-h.AsrTime)<=.5
            &&(h.Chord is null||h.Chord==sequence[h.PdfChordIndex])).ToArray();
        var result=new List<SongChordChange>();
        for(int g=0;g<guided.Count;g++)
        {
            var held=guided[g];result.Add(held);
            double end=g+1<guided.Count?guided[g+1].Time:evidence.GetLength(0)*window;
            var grid=grids?.Where(x=>double.IsFinite(x.Time)&&x.Time<=held.Time&&double.IsFinite(x.Seconds)&&x.Seconds>0).MaxBy(x=>x.Time);
            double bar=grid?.Seconds??typical, minimum=Math.Max(1,bar/2);
            if(end-held.Time<bar*2.5||held.PdfChordIndex is not int position)continue;
            int heldChord=candidates.FindIndex(c=>c.Name==held.Name);
            for(int a=1;a+1<audio.Count;a++)
            {
                var away=audio[a];var back=audio[a+1];
                if(pdfStart is >0&&away.Time<pdfStart.Value)continue;
                if(away.Name==held.Name||audio[a-1].Name!=held.Name||back.Name!=held.Name
                    ||away.Time-held.Time<minimum||end-back.Time<minimum||back.Time-away.Time<minimum
                    ||away.Time-audio[a-1].Time<minimum)continue;
                // The sheet must support this neighboring chord; unrelated roots
                // and a relative-minor opening riff must not be copied into it.
                int pdf=position+1<sequence.Length&&sequence[position+1]==away.Name?position+1:
                    position>0&&sequence[position-1]==away.Name?position-1:-1;
                int chord=candidates.FindIndex(c=>c.Name==away.Name);
                if(pdf<0||chord<0||candidates[chord].Required[0]==candidates[heldChord].Required[0])continue;
                if(validHints.Any(h=>double.IsFinite(h.Time)&&double.IsFinite(h.CtcTime)&&double.IsFinite(h.AsrTime)
                    &&Math.Abs(h.CtcTime-h.AsrTime)<=.5&&h.PdfChordIndex==position
                    &&h.Time>=away.Time&&h.Time<back.Time))continue;
                // Do not map an early audio embellishment to a word-gated section.
                if(validHints.Any(h=>h.SectionStart&&h.PdfChordIndex==pdf&&h.Time>away.Time
                    &&double.IsFinite(h.CtcTime)&&double.IsFinite(h.AsrTime)&&Math.Abs(h.CtcTime-h.AsrTime)<=.5))continue;
                int begin=(int)Math.Round(away.Time/window),finish=(int)Math.Round(back.Time/window);
                double gain=0;int wins=0;
                for(int f=begin;f<finish;f++)
                {
                    double advantage=evidence[f,chord]-evidence[f,heldChord];
                    gain+=advantage;if(advantage>.05)wins++;
                }
                if(finish<=begin||gain/(finish-begin)<.10||wins<(finish-begin)*.75)continue;
                result.Add(away with {PdfChordIndex=pdf});
                result.Add(back with {PdfChordIndex=position});
            }
        }
        return result;
    }

    // Decode chord positions and their times together. A later chord elsewhere
    // on the sheet cannot replace an opening chord just because it fits a riff.
    static List<SongChordChange> BuildPdfGuided(double[,] evidence,List<GuitarChord> candidates,
        string[] sequence,IReadOnlyList<LyricHint>? hints,IReadOnlyList<BarTiming>? barTimings,IReadOnlyList<PdfLoop>? pdfLoops,double? pdfStart=null)
    {
        int frames=evidence.GetLength(0), count=sequence.Length;
        var states=sequence.Select(name=>candidates.FindIndex(c=>c.Name==name)).ToArray();
        const double window=(double)ChordDetector.Size/ChordDetector.Rate;
        // Segment durations, rather than independent frame-to-frame advances,
        // prevent a repeated progression being consumed in a few noisy frames.
        // The broad duration prior permits half/double bars without permitting a
        // whole page to be skipped just to reach a chord favoured much later.
        int leadIn=pdfStart is >0&&double.IsFinite(pdfStart.Value)&&pdfStart.Value<frames*window?(int)Math.Ceiling(pdfStart.Value/window):0;
        double mean=(double)(frames-leadIn)/count;
        int minimum=Math.Min(Math.Max(1,(int)Math.Ceiling(.45/window)),Math.Max(1,frames/count));
        int maximum=Math.Min(frames,Math.Max((int)Math.Ceiling(16/window),(int)Math.Ceiling(mean*8)));
        var cumulative=new double[frames+1,candidates.Count];
        for(int frame=0;frame<frames;frame++)for(int chord=0;chord<candidates.Count;chord++)
            cumulative[frame+1,chord]=cumulative[frame,chord]+evidence[frame,chord];
        var gates=new Dictionary<int,int>();
        var validHints=(hints??[]).Where(h=>h.PdfChordIndex>=0&&h.PdfChordIndex<count&&double.IsFinite(h.Time)&&h.Time>=0&&h.Time<frames*window&&double.IsFinite(h.CtcTime)&&double.IsFinite(h.AsrTime)&&Math.Abs(h.CtcTime-h.AsrTime)<=.5&&(h.Chord is null||h.Chord==sequence[h.PdfChordIndex])).ToArray();
        foreach(var h in validHints.Where(h=>h.SectionStart&&h.PdfChordIndex>0).OrderBy(h=>h.Time))
            gates.TryAdd(h.PdfChordIndex,Math.Max(0,(int)Math.Floor(h.Time/window)));
        // Repeat only explicitly instrumental PDF sections with a reliable
        // following lyric boundary. Sparse ordinary word hints cannot invent loops.
        var loops=(pdfLoops??[]).Where(l=>l.Start>=0&&l.End>=l.Start&&l.Next==l.End+1&&l.Next<count&&gates.ContainsKey(l.Next)).ToArray();
        var bonuses=new double[frames+1,count];
        foreach(var hint in validHints)
        {
            if(hint.PdfChordIndex<0||hint.PdfChordIndex>=count||!double.IsFinite(hint.Time)||hint.Time<0
                ||!double.IsFinite(hint.CtcTime)||!double.IsFinite(hint.AsrTime)||Math.Abs(hint.CtcTime-hint.AsrTime)>.5
                ||(hint.Chord is not null&&hint.Chord!=sequence[hint.PdfChordIndex]))continue;
            int center=(int)Math.Round(hint.Time/window);
            for(int offset=-1;offset<=1;offset++)if(center+offset>=0&&center+offset<frames)
                bonuses[center+offset+1,hint.PdfChordIndex]+=.25/(1+Math.Abs(offset));
        }
        for(int frame=1;frame<=frames;frame++)for(int state=0;state<count;state++)bonuses[frame,state]+=bonuses[frame-1,state];
        var scores=new double[frames+1,count];var starts=new int[frames+1,count];var parents=new int[frames+1,count];
        for(int end=0;end<=frames;end++)for(int state=0;state<count;state++)scores[end,state]=double.NegativeInfinity;
        for(int end=1;end<=frames;end++)for(int state=0;state<count;state++)
        {
            for(int duration=minimum;duration<=Math.Min(maximum+(state==0?leadIn:0),end);duration++)
            {
                int begin=end-duration,parent=state-1;double prior;
                // A manually marked PDF start means the opening recording is
                // not permission to consume the sheet's first verse early.
                if(leadIn>0&&(state>0&&begin<leadIn||state==0&&duration<=leadIn))continue;
                if(gates.Count>0&&gates.Any(g=>(state>=g.Key&&begin<g.Value)||(state<g.Key&&end>g.Value+1)))continue;
                if(state==0){prior=begin==0?0:double.NegativeInfinity;}
                else
                {
                    prior=scores[begin,state-1];
                    // Missing printed chords are possible, but jumping over one
                    // costs more than ordinary ambiguous chord evidence.
                    if(state>1&&scores[begin,state-2]-3>prior){prior=scores[begin,state-2]-3;parent=state-2;}
                }
                foreach(var loop in loops)
                    if(state==loop.Start&&begin>0&&begin<gates[loop.Next]&&scores[begin,loop.End]-.30>prior)
                    {prior=scores[begin,loop.End]-.30;parent=loop.End;}
                foreach(var loop in loops)
                    if(state==loop.Next&&begin>=gates[loop.Next])
                        for(int from=loop.Start;from<=loop.End;from++)
                            if(scores[begin,from]-.30>prior){prior=scores[begin,from]-.30;parent=from;}
                if(double.IsNegativeInfinity(prior))continue;
                double expected=mean;
                if(loops.Length>0&&loops.Any(l=>state>=l.Start&&state<=l.End))
                {
                    var grid=barTimings?.Where(g=>double.IsFinite(g.Time)&&g.Time<=begin*window&&double.IsFinite(g.Seconds)&&g.Seconds>0).MaxBy(g=>g.Time);
                    if(grid is not null)expected=grid.Seconds/window;
                }
                double ratio=(duration-(state==0?leadIn:0))/expected;
                double durationCost=.6*(ratio+1/ratio-2);
                double score=prior+cumulative[end,states[state]]-cumulative[begin,states[state]]-durationCost
                    +bonuses[end,state]-bonuses[begin,state];
                if(score>scores[end,state]){scores[end,state]=score;starts[end,state]=begin;parents[end,state]=parent;}
            }
        }
        // Follow PDF order means covering the printed sequence, not choosing an
        // arbitrary early stopping point because one chord fits a later passage.
        int last=count-1,finish=frames;
        if(double.IsNegativeInfinity(scores[finish,last]))return gates.Count>0?BuildPdfGuided(evidence,candidates,sequence,validHints.Select(h=>h with {SectionStart=false}).ToArray(),barTimings,[],pdfStart):[];
        var segments=new List<(int Start,int State)>();
        while(last>=0){int begin=starts[finish,last];segments.Add((begin,last));last=parents[finish,last];finish=begin;}
        segments.Reverse();var result=new List<SongChordChange>();
        foreach(var segment in segments)
            result.Add(new(Math.Round(segment.Start*window,3),sequence[segment.State],segment.State));
        // Identical printed chords are separate PDF occurrences. Audio alone
        // cannot distinguish their boundaries, so distribute them within their
        // measured held span and use the saved beat grid when it is nearby.
        for(int first=0;first<result.Count;)
        {
            int after=first+1;
            while(after<result.Count&&result[after].Name==result[first].Name)after++;
            if(after-first>1)
            {
                double begin=result[first].Time,end=after<result.Count?result[after].Time:frames*window;
                double spacing=(end-begin)/(after-first);
                bool wordAnchored=validHints.Any(h=>h.PdfChordIndex>=result[first].PdfChordIndex&&h.PdfChordIndex<=result[after-1].PdfChordIndex&&double.IsFinite(h.Time)&&h.Time>=begin&&h.Time<end&&double.IsFinite(h.CtcTime)&&double.IsFinite(h.AsrTime)&&Math.Abs(h.CtcTime-h.AsrTime)<=.5);
                for(int index=first+1;index<after;index++)
                {
                    double time=wordAnchored?result[index].Time:begin+spacing*(index-first);
                    var grid=barTimings?.Where(g=>double.IsFinite(g.Time)&&g.Time<=time&&double.IsFinite(g.Seconds)&&g.Seconds>0&&double.IsFinite(g.Start)).MaxBy(g=>g.Time);
                    if(grid is not null&&!wordAnchored)
                    {
                        double halfBar=grid.Seconds/2;
                        double snapped=grid.Start+Math.Round((time-grid.Start)/halfBar)*halfBar;
                        if(Math.Abs(snapped-time)<=grid.Seconds*.2&&snapped>result[index-1].Time+.01&&snapped<end-.01)time=snapped;
                    }
                    result[index]=result[index] with {Time=Math.Round(time,3)};
                }
            }
            first=after;
        }
        return result;
    }

    static List<SongChordChange> ResolvePdfHints(List<SongChordChange> changes,
        List<GuitarChord> candidates, string[] ordered, List<(double[] Chroma, double[] Bass)?> frames)
    {
        if (changes.Count == 0) return changes;
        var states = ordered.Select(name => candidates.FindIndex(c => c.Name == name)).ToArray();
        var prior = Enumerable.Range(0, states.Length).Select(i => -.06*i).ToArray();
        var parents = new int[changes.Count, states.Length];
        const double window = (double)ChordDetector.Size / ChordDetector.Rate;
        double Fit(GuitarChord chord,double[] tones) => tones.Sum() > 0
            ? chord.Notes.Sum(p => tones[p])/Math.Sqrt(chord.Notes.Length*tones.Sum(x=>x*x)) : 0;
        for (int step = 0; step < changes.Count; step++)
        {
            var source = candidates.First(c => c.Name == changes[step].Name);
            var tones = new double[12];
            var bass = new double[12];
            int start = Math.Clamp((int)Math.Round(changes[step].Time/window),0,frames.Count);
            int end = step+1 < changes.Count ? Math.Clamp((int)Math.Round(changes[step+1].Time/window),start,frames.Count) : frames.Count;
            for(int f=start;f<end;f++) if(frames[f] is {} reading)
                for(int p=0;p<12;p++){tones[p]+=reading.Chroma[p];bass[p]+=reading.Bass[p];}
            var active = Enumerable.Range(0,states.Length).Where(i => double.IsFinite(prior[i])).ToArray();
            var scores = Enumerable.Repeat(double.NegativeInfinity, states.Length).ToArray();
            for (int target = 0; target < states.Length; target++)
            {
                var chord = candidates[states[target]];
                bool identical = source.Notes.Order().SequenceEqual(chord.Notes.Order());
                var removed=source.Notes.Except(chord.Notes).ToArray();
                var added=chord.Notes.Except(source.Notes).ToArray();
                bool suspension = source.Notes.Length==3 && chord.Notes.Length==3
                    && removed.Length==1 && added.Length==1
                    && (source.Name.Contains("sus") || chord.Name.Contains("sus"));
                var difference=removed.Concat(added).ToArray();
                bool colorTone = difference.Length==1
                    && new[]{2,5,9}.Contains((difference[0]-source.Required[0]+12)%12);
                bool related = source.Required[0] == chord.Required[0] && (suspension || colorTone);
                bool shortNeighbor = end-start <= 3 && step>0 && step+1<changes.Count
                    && (chord.Name==changes[step-1].Name || chord.Name==changes[step+1].Name)
                    && Fit(chord,tones) >= Fit(source,tones)-.05;
                bool close = !source.Name.Contains('/') && !chord.Name.Contains('/')
                    && (related || shortNeighbor)
                    && Fit(chord,tones) >= Fit(source,tones)-.10;
                if (!identical && !close) continue;
                // A different slash bass needs direct bass evidence. The PDF
                // may clarify a masked suspension; it cannot invent an inversion.
                if (!identical && chord.Name.Contains('/'))
                {
                    var written=GuitarChord.Parse(chord.Name);
                    int shift=(chord.Required[0]-written.Required[0]+12)%12;
                    int slash=(GuitarChord.Parse(chord.Name.Split('/')[1]).Required[0]+shift)%12;
                    if(bass[slash] < bass[chord.Required[0]]) continue;
                }
                if (!identical && source.Name.Contains('/') && !chord.Name.Contains('/'))
                {
                    var written=GuitarChord.Parse(source.Name);
                    int shift=(source.Required[0]-written.Required[0]+12)%12;
                    int slash=(GuitarChord.Parse(source.Name.Split('/')[1]).Required[0]+shift)%12;
                    if(bass[slash] > bass[chord.Required[0]]) continue;
                }
                double labelCost = source.Name == chord.Name ? 0 : identical ? .03 : .18;
                if (step == 0)
                {
                    // When the opening chord matches, start at the first printed
                    // occurrence instead of jumping into a repeated later verse.
                    bool opening = changes[0].Time <= 3 && candidates[states[0]].Name == source.Name;
                    if (!opening || target==0) scores[target]=prior[target]-labelCost;
                    continue;
                }
                foreach (int from in active)
                {
                    int distance = target-from;
                    double cost = distance == 1 ? 0 : distance == 0 ? .1
                        : distance > 1 ? Math.Min(1.2,.15*(distance-1)) : 2.4+Math.Min(1,-distance*.02);
                    double score = prior[from]-cost-labelCost;
                    if (score > scores[target]) { scores[target]=score;parents[step,target]=from; }
                }
            }
            prior=scores;
        }
        int last = Array.IndexOf(prior, prior.Max());
        var names = new string[changes.Count];
        for (int step = changes.Count-1; step >= 0; step--) { names[step]=ordered[last];last=parents[step,last]; }
        var result = new List<SongChordChange>();
        for (int step = 0; step < changes.Count; step++)
            if (result.Count == 0 || result[^1].Name != names[step]) result.Add(changes[step] with {Name=names[step]});
        return result;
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
