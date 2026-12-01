using System.Diagnostics;
static void Check(bool ok,string name){if(!ok)throw new Exception(name);Console.WriteLine("PASS "+name);}
Check(GuitarChord.Parse("Bm11").Notes.SequenceEqual(new[]{1,2,4,6,9,11}),"Bm11 includes minor eleventh chord tones");
Check(!GuitarChord.Parse("Bm11").Required.Contains(6),"Bm11 permits omitted fifth in guitar voicing");
Check(GuitarChord.Parse("Fmaj7/G").Notes.SequenceEqual(new[]{0,4,5,7,9}),"slash chord Fmaj7/G preserves chord tones and bass");
Check(GuitarChord.Parse("C/G").Notes.SequenceEqual(new[]{0,4,7}),"slash inversion does not duplicate pitch classes");
Check(GuitarChord.Parse("F#m7/E").Notes.SequenceEqual(new[]{1,4,6,9}),"accidental root and slash bass");
try{GuitarChord.Parse("C/H");throw new Exception("Invalid bass accepted");}catch(ArgumentException){}
var detector=new ChordDetector();
double[] Signal(int[] midis,int seed=1,double cents=0,bool noise=false) {
 var random=new Random(seed);var phase=midis.Select(_=>random.NextDouble()*6).ToArray();var result=new double[ChordDetector.Size];
 for(int i=0;i<result.Length;i++){
  double time=(double)i/ChordDetector.Rate;
  for(int n=0;n<midis.Length;n++)for(int h=1;h<=7;h++)result[i]+=.045*Math.Sin(2*Math.PI*440*Math.Pow(2,(midis[n]-69+cents/100)/12.0)*h*time+phase[n])/(Math.Pow(h,1.25)*Math.Sqrt(midis.Length));
  if(noise)result[i]+=(random.NextDouble()-.5)*.003;
 }
 return result;
}
var pairs=new[]{("C","G",new[]{48,52,55,60,64},new[]{43,47,50,55,59,67}), ("Am","D",new[]{45,52,57,60,64},new[]{50,57,62,66}), ("Em","A",new[]{40,47,52,55,59,64},new[]{45,52,57,61,64}), ("F","Bm",new[]{41,48,53,57,60,65},new[]{47,54,59,62,66}), ("C","C7",new[]{48,52,55,60,64},new[]{48,52,58,60,64}), ("C","Cmaj7",new[]{48,52,55,60,64},new[]{48,52,55,59,64}), ("Am","Am7",new[]{45,52,57,60,64},new[]{45,52,55,60,64}), ("D","Dsus2",new[]{50,57,62,66},new[]{50,57,62,64})};
var clock=Stopwatch.StartNew();int frames=0;
foreach(var(a,b,ma,mb)in pairs)for(int seed=1;seed<=3;seed++)foreach(double cents in new[]{-12.0,0,12}){
 var first=GuitarChord.Parse(a);var second=GuitarChord.Parse(b);
 var x=detector.Analyze(Signal(ma,seed,cents,true),first,second);Check(x.Name==a,$"polyphonic {a} vs {b}, seed {seed}, tuning {cents}");
 var y=detector.Analyze(Signal(mb,seed,cents,true),first,second);Check(y.Name==b,$"polyphonic {b} vs {a}, seed {seed}, tuning {cents}");frames+=2;
}
Check(detector.Analyze(new double[ChordDetector.Size],GuitarChord.Parse("C"),GuitarChord.Parse("G")).Name is null,"silence is not counted");
Check(detector.Analyze(Signal([60]),GuitarChord.Parse("C"),GuitarChord.Parse("G")).Name is null,"single note is not a chord");
Check(detector.Analyze(Signal([50,57,62,66]),GuitarChord.Parse("C"),GuitarChord.Parse("G")).Name is null,"unrelated chord is rejected");
var round=new OneMinuteRound("C","G");
Check(!round.Observe("C",0)&&round.Observe("C",.13)&&round.Count==1&&round.Target=="G","stable first chord counts and alternates");
for(int i=0;i<20;i++)round.Observe("C",1+i*.13);
Check(round.Count==1,"holding and restrumming previous chord cannot add counts");
Check(!round.Observe("G",4)&&round.Observe("G",4.13)&&round.Count==2&&round.Changes==1,"next stable chord counts as a change");
Check(!round.Observe("C",59.9)&&!round.Observe("C",60)&&round.Count==2,"no count at or after sixty seconds");
try{_ = new OneMinuteRound("C#","Db");throw new Exception("accepted equivalent chord");}catch(ArgumentException){Console.WriteLine("PASS equivalent chord names rejected");}
try{_ = new OneMinuteRound("Am7","C6");throw new Exception("accepted identical notes");}catch(ArgumentException){Console.WriteLine("PASS indistinguishable note sets rejected");}
Console.WriteLine($"{frames} polyphonic frames in {clock.Elapsed.TotalMilliseconds:F0} ms. Synthetic tests do not establish real microphone accuracy.");

var noise=new Random(123);Check(detector.Analyze(Enumerable.Range(0,ChordDetector.Size).Select(_=>(noise.NextDouble()-.5)*.12).ToArray(),GuitarChord.Parse("C"),GuitarChord.Parse("G")).Name is null,"broadband noise rejected");
var input=Signal([48,52,55,60,64]);var bench=Stopwatch.StartNew();for(int i=0;i<50;i++)detector.Analyze(input,GuitarChord.Parse("C"),GuitarChord.Parse("G"));Console.WriteLine($"Detector-only average on this Mac: {bench.Elapsed.TotalMilliseconds/50:F2} ms/frame (Pi timing not measured).");

var songCandidates = SongChordAnalysis.Candidates(["A", "D", "E"], 0);
(double[] Chroma, double[] Bass)? SongFrame(int[] notes)
{
    var (_, chroma) = detector.Measure(Signal(notes), .003);
    return (chroma!.Select(value => value / chroma.Sum()).ToArray(), detector.BassChroma());
}
var aFrame = SongFrame([45, 52, 57, 61, 64]);
var dFrame = SongFrame([50, 57, 62, 66]);
var eFrame = SongFrame([40, 47, 52, 56, 59, 64]);
var timeline = SongChordAnalysis.BuildTimeline([aFrame, aFrame, aFrame, dFrame, dFrame, eFrame, eFrame, eFrame], songCandidates);
Check(timeline.Select(change => change.Name).SequenceEqual(["A", "D", "E"]), "a brief D survives between longer A and E sections");
Check(SongChordAnalysis.MatchLive(dFrame!.Value.Chroma, songCandidates) == "D", "live song match recognizes D");
var (_, loneNote) = detector.Measure(Signal([62]), .003);
Check(SongChordAnalysis.MatchLive(loneNote!, songCandidates) is null, "live song match rejects a single note");

var bassD = Signal([26]);
detector.Measure(bassD, .003);
var lowBass = detector.BassChroma();
Check(lowBass[2] > .55, "bass chroma includes a low D below the guitar range");

var majorSong = SongChordAnalysis.Candidates(["G", "C", "D", "Em"], 0);
var gFrame = SongFrame([43, 47, 50, 55, 59, 67]);
var cFrame = SongFrame([48, 52, 55, 60, 64]);
var maskedD = new double[12];
maskedD[2] = .23;
maskedD[4] = .34;
maskedD[6] = .09;
maskedD[9] = .06;
maskedD[1] = .07;
maskedD[7] = .05;
maskedD[5] = .16;
var softD = (maskedD, lowBass);
timeline = SongChordAnalysis.BuildTimeline(
    [gFrame, gFrame, gFrame, gFrame, softD, softD, softD, softD, softD,
        gFrame, gFrame, gFrame, gFrame, cFrame, cFrame, cFrame, cFrame,
        gFrame, gFrame, gFrame, gFrame, softD, softD, softD, softD, softD], majorSong);
Check(timeline.Select(change => change.Name).SequenceEqual(["G", "D", "G", "C", "G", "D"]),
    "neighboring frames recover short D and G changes in order");

var invertedG = new double[12];
invertedG[2] = .26; invertedG[7] = .23; invertedG[6] = .10;
invertedG[4] = .09; invertedG[11] = .08; invertedG[1] = .05; invertedG[9] = .06;
var fifthBass = new double[12];
fifthBass[2] = .66; fifthBass[7] = .32;
(double[] Chroma, double[] Bass)? gOverD = (invertedG, fifthBass);
timeline = SongChordAnalysis.BuildTimeline(
    [dFrame, dFrame, dFrame, gOverD, gOverD, gOverD, gOverD, gOverD, gOverD, gOverD, gOverD, dFrame, dFrame, dFrame],
    SongChordAnalysis.Candidates(["G", "D", "Em", "Bm", "F#7"], 0));
Check(timeline.Select(change => change.Name).SequenceEqual(["D", "G", "D"]),
    "a G chord with prominent D bass is retained between D sections");

var powers = SongChordAnalysis.Candidates(["G5","D5","A5"],0);
Check(powers.Count==3,"song matching keeps two-note power chords");
foreach(var (name,notes) in new[]{("G5",new[]{43,50,55}),("D5",new[]{50,57,62}),("A5",new[]{45,52,57})})
{
    for(int seed=1;seed<=3;seed++){
        var (_,powerChroma)=detector.Measure(Signal(notes,seed,0,true),.003);
        Check(SongChordAnalysis.MatchLive(powerChroma!,powers)==name,$"live song match recognizes {name}, seed {seed}");
    }
}
var shiftedPowers=SongChordAnalysis.Candidates(["G5","D5"],2);
var (_,shiftedPower)=detector.Measure(Signal([45,52,57]),.003);
Check(SongChordAnalysis.MatchLive(shiftedPower!,shiftedPowers)=="G5","power chord matching retains recording pitch shift");
var noFifth=new double[12];noFifth[7]=1;
Check(SongChordAnalysis.MatchLive(noFifth,powers)is null,"power chord requires fifth evidence as well as the root");

var mixedPowerCandidates=SongChordAnalysis.Candidates(["G5","G","C","D"],0);
var (_,mixedPower)=detector.Measure(Signal([43,50,55]),.003);
Check(SongChordAnalysis.MatchLive(mixedPower!,mixedPowerCandidates)=="G5","G5 remains distinct when G major is also a candidate");
var (_,fullMajor)=detector.Measure(Signal([43,47,50,55,59,67]),.003);
Check(SongChordAnalysis.MatchLive(fullMajor!,mixedPowerCandidates)=="G","full G major remains distinct from G5");

var extensions=SongChordAnalysis.Candidates(["A","Amaj7","Bm11","Dmaj9/F#"],0);
Check(extensions.Any(c=>c.Name=="Dmaj9/F#"),"slash chords participate in song analysis");
var plainA=new double[12];plainA[9]=.4;plainA[1]=.3;plainA[4]=.3;var aBass=new double[12];aBass[9]=1;
var majorSeven=(double[])plainA.Clone();majorSeven[8]=.35;
Check(SongChordAnalysis.BuildTimeline(Enumerable.Repeat<(double[],double[])?>( (plainA,aBass),12).ToList(),extensions).Single().Name=="A","plain A is not swallowed by Amaj7 or Bm11");
Check(SongChordAnalysis.BuildTimeline(Enumerable.Repeat<(double[],double[])?>( (majorSeven,aBass),12).ToList(),extensions).Single().Name=="Amaj7","supported major seventh remains detectable");
var slashChroma=new double[12];foreach(int pitch in new[]{2,6,9,1,4})slashChroma[pitch]=.2;var slashBass=new double[12];slashBass[6]=1;
Check(SongChordAnalysis.BuildTimeline(Enumerable.Repeat<(double[],double[])?>( (slashChroma,slashBass),12).ToList(),SongChordAnalysis.Candidates(["Dmaj9/F#","Dsus2","A"],0)).Single().Name=="Dmaj9/F#","extended slash chord retains its distinct tones and bass");
var bmChroma=new double[12];foreach(int pitch in new[]{11,2,9,1,4})bmChroma[pitch]=.2;var bmBass=new double[12];bmBass[11]=1;
Check(SongChordAnalysis.BuildTimeline(Enumerable.Repeat<(double[],double[])?>( (bmChroma,bmBass),12).ToList(),extensions).Single().Name=="Bm11","guitar Bm11 with omitted fifth remains detectable");
var susCandidates=SongChordAnalysis.Candidates(["A","Asus4","Bm11"],0);
var susChroma=new double[12];susChroma[9]=.4;susChroma[4]=.4;susChroma[2]=.25;
var susTimeline=SongChordAnalysis.BuildTimeline(Enumerable.Repeat<(double[],double[])?>( (plainA,aBass),6).Concat(Enumerable.Repeat<(double[],double[])?>( (susChroma,aBass),3)).Concat(Enumerable.Repeat<(double[],double[])?>( (plainA,aBass),6)).ToList(),susCandidates);
Check(susTimeline.Select(c=>c.Name).SequenceEqual(new[]{"A","Asus4","A"}),"brief Asus4 retains its fourth between A chords");
var phraseNames=new[]{"A","Asus4","Dmaj9/F#","E6","Dsus2","A","Dsus2","A"};
var phraseCandidates=SongChordAnalysis.Candidates(phraseNames,0);
var phraseFrames=new List<(double[] Chroma,double[] Bass)?>();
foreach(var name in phraseNames){var chord=GuitarChord.Parse(name);var pitches=new double[12];foreach(int pitch in chord.Notes)pitches[pitch]=1.0/chord.Notes.Length;var bass=new double[12];bass[name=="Dsus2"?9:chord.Required[0]]=1;for(int i=0;i<8;i++)phraseFrames.Add((pitches,bass));}
var phraseTimeline=SongChordAnalysis.BuildTimeline(phraseFrames,phraseCandidates,phraseNames);
Check(phraseTimeline.Select(c=>c.Name).SequenceEqual(phraseNames),"PDF phrase distinguishes Asus4 from Dsus2 even with ringing A bass");

var heldSus=new List<(double[] Chroma,double[] Bass)?>();
foreach(var name in new[]{"Dsus2","A","Dsus2"}){var chord=GuitarChord.Parse(name);var tones=new double[12];foreach(int pitch in chord.Notes)tones[pitch]=1.0/chord.Notes.Length;var bass=new double[12];bass[9]=1;for(int i=0;i<(name=="A"?3:8);i++)heldSus.Add((tones,bass));}
var heldResult=SongChordAnalysis.BuildTimeline(heldSus,SongChordAnalysis.Candidates(new[]{"A","Asus4","Dsus2"},0),new[]{"Dsus2","A","Dsus2"});
Check(heldResult.Select(c=>c.Name).SequenceEqual(new[]{"Dsus2","A","Dsus2"}),"brief A resolution is retained between Dsus2 sections");

Check(GuitarChord.Parse("Dadd11").Notes.SequenceEqual(new[]{2,6,7,9}),"Dadd11 includes the added fourth without a seventh");
Check(!GuitarChord.Parse("Dadd11").Required.Contains(9),"Dadd11 allows the guitar voicing's omitted fifth");
var sixthCandidates=SongChordAnalysis.Candidates(new[]{"A","A6","D","Dadd11"},0);
var sixth=new double[12];sixth[9]=.5;sixth[4]=.15;sixth[6]=.25;sixth[1]=.02;sixth[2]=.04;
Check(SongChordAnalysis.BuildTimeline(Enumerable.Repeat<(double[],double[])?>( (sixth,aBass),16).ToList(),sixthCandidates).Single().Name=="A6","strong A bass retains A6 when its third is masked");

PdfChords.Page RulePage(params (string Name,double X,double Y)[] hits)=>new(1,hits.Select(h=>new PdfChords.Hit(h.Name,h.X,h.Y,.04,.01)).ToList());
var regularRulePage=RulePage(("Dadd11",.1,.1),("D",.3,.1),("A6",.1,.2),("A",.3,.2));
var simpleRulePage=RulePage(("D",.2,.1),("D",.1,.1),("A",.2,.2),("A",.1,.2));
var inferred=PdfChordSimplifications.Infer(new[]{regularRulePage},new[]{simpleRulePage});
Check(inferred.Count==2&&inferred["Dadd11"]=="D"&&inferred["A6"]=="A","Simple PDF rules survive reordered text blocks and shorter chord labels");
var inconsistent=PdfChordSimplifications.Infer(new[]{RulePage(("Dadd11",.1,.1),("Dadd11",.1,.2))},new[]{RulePage(("D",.1,.1),("Dadd11",.1,.2))});
Check(inconsistent.Count==0,"inconsistent simplifications do not create a global replacement");
Check(PdfChordSimplifications.Infer(new[]{RulePage(("Dadd11",.1,.1))},new[]{RulePage(("G",.1,.1))}).Count==0,"different-root PDF positions are not guessed as simplification rules");

var emOverB=new double[12];emOverB[4]=.5;emOverB[7]=.15;emOverB[11]=.3;emOverB[0]=.005;var bBass=new double[12];bBass[11]=1;
var minorSlash=SongChordAnalysis.Candidates(new[]{"C","C/B","Am","Em","Fadd9","G","Gsus4"},0);
var minorFrames=new List<(double[] Chroma,double[] Bass)?>();
var amTones=new double[12];amTones[9]=.4;amTones[0]=.3;amTones[4]=.3;
minorFrames.AddRange(Enumerable.Repeat<(double[],double[])?>( (amTones,aBass),12));minorFrames.AddRange(Enumerable.Repeat<(double[],double[])?>( (emOverB,bBass),12));
Check(SongChordAnalysis.BuildTimeline(minorFrames,minorSlash).Select(c=>c.Name).SequenceEqual(new[]{"Am","Em"}),"Am to Em is not replaced by C/B from B bass alone");
var cOverB=new double[12];foreach(int pitch in new[]{0,4,7,11})cOverB[pitch]=.25;
Check(SongChordAnalysis.BuildTimeline(Enumerable.Repeat<(double[],double[])?>( (cOverB,bBass),12).ToList(),minorSlash).Single().Name=="C/B","real C/B remains detectable when C is present");

var pdfHintNames=new[]{"C","Gsus4","C","C/B","Am","G"};
var hintedFrames=new List<(double[] Chroma,double[] Bass)?>();
var pureC=new double[12];pureC[0]=.4;pureC[4]=.3;pureC[7]=.3;var cBass=new double[12];cBass[0]=1;
var weakSuspension=new double[12];weakSuspension[7]=.45;weakSuspension[2]=.2;weakSuspension[11]=.12;weakSuspension[0]=.10;var gBass=new double[12];gBass[7]=1;
foreach(var(f,n) in new[]{((pureC,cBass),10),((weakSuspension,gBass),6),((pureC,cBass),10),((cOverB,bBass),6),((amTones,aBass),10)})hintedFrames.AddRange(Enumerable.Repeat<(double[],double[])?>(f,n));
var hinted=SongChordAnalysis.BuildTimeline(hintedFrames,SongChordAnalysis.Candidates(pdfHintNames,0),pdfHintNames);
Check(hinted.Select(c=>c.Name).SequenceEqual(new[]{"C","Gsus4","C","C/B","Am"}),"local PDF sequence clarifies a masked suspension and retains the real inversion");
var strongG=new double[12];strongG[7]=.4;strongG[11]=.35;strongG[2]=.25;
var strongFrames=Enumerable.Repeat<(double[],double[])?>( (pureC,cBass),10).Concat(Enumerable.Repeat<(double[],double[])?>( (strongG,gBass),6)).Concat(Enumerable.Repeat<(double[],double[])?>( (pureC,cBass),10)).ToList();
Check(SongChordAnalysis.BuildTimeline(strongFrames,SongChordAnalysis.Candidates(pdfHintNames,0),pdfHintNames).Any(c=>c.Name=="G"),"PDF hint does not override clearly different chord tones");
var susG=new double[12];susG[7]=.4;susG[0]=.35;susG[2]=.25;
var fragmented=Enumerable.Repeat<(double[],double[])?>( (pureC,cBass),10).Concat(Enumerable.Repeat<(double[],double[])?>( (susG,gBass),8)).Concat(Enumerable.Repeat<(double[],double[])?>( (weakSuspension,gBass),3)).Concat(Enumerable.Repeat<(double[],double[])?>( (susG,gBass),8)).Concat(Enumerable.Repeat<(double[],double[])?>( (pureC,cBass),10)).ToList();
Check(SongChordAnalysis.BuildTimeline(fragmented,SongChordAnalysis.Candidates(pdfHintNames,0),pdfHintNames).Select(c=>c.Name).SequenceEqual(new[]{"C","Gsus4","C"}),"PDF context merges a weak false short chord without a blanket duration filter");
var noisyG=new double[12];noisyG[7]=.4;noisyG[2]=.15;noisyG[11]=.15;noisyG[0]=.2;noisyG[4]=.1;
var falseShort=Enumerable.Repeat<(double[],double[])?>( (pureC,cBass),10).Concat(Enumerable.Repeat<(double[],double[])?>( (noisyG,gBass),3)).Concat(Enumerable.Repeat<(double[],double[])?>( (amTones,aBass),10)).ToList();
var shortPdf=new[]{"C","Am","G"};
Check(SongChordAnalysis.BuildTimeline(falseShort,SongChordAnalysis.Candidates(shortPdf,0),shortPdf).Select(c=>c.Name).SequenceEqual(new[]{"C","Am"}),"weak unwritten short fragment merges into its PDF neighbor");
var writtenShort=Enumerable.Repeat(gFrame,10).Concat(Enumerable.Repeat(dFrame,3)).Concat(Enumerable.Repeat(cFrame,10)).ToList();
var shortWrittenPdf=new[]{"G","D","C"};
Check(SongChordAnalysis.BuildTimeline(writtenShort,SongChordAnalysis.Candidates(shortWrittenPdf,0),shortWrittenPdf).Select(c=>c.Name).SequenceEqual(shortWrittenPdf),"a genuine short written chord remains in the timeline");

foreach(double cents in new[]{-31.0,0,12,28})
{
 var pcm=new byte[8192*2*10];
 for(int i=0;i<pcm.Length/2;i++){
  double phase=2*Math.PI*220*Math.Pow(2,cents/1200)*i/ChordDetector.Rate;
  short value=(short)(32767*(.2*Math.Sin(phase)+.1*Math.Sin(2*phase)+.07*Math.Sin(3*phase)));
  System.Buffers.Binary.BinaryPrimitives.WriteInt16LittleEndian(pcm.AsSpan(i*2,2),value);
 }
 double estimated=SongChordAnalysis.EstimateRecordingTuning(pcm);
 Check(Math.Abs(estimated-(Math.Abs(cents)>=20?cents:0))<3,$"recording tuning estimates {cents} cents without correcting small deviations");
}

var openingRiff=new List<(double[] Chroma,double[] Bass)?>();
foreach(var (f,n) in new[]{(SongFrame([40,47,52,55,59,64]),3),(gFrame,6),(cFrame,6),(gFrame,6),(dFrame,6)})openingRiff.AddRange(Enumerable.Repeat(f,n));
var printedIntro=new[]{"G","C","G","D"};
var guidedIntro=SongChordAnalysis.BuildTimeline(openingRiff,SongChordAnalysis.Candidates(printedIntro.Append("Em"),0),printedIntro,true);
Check(guidedIntro[0].Name=="G"&&guidedIntro.Select(c=>c.Name).SequenceEqual(printedIntro),"PDF-guided decoding keeps the opening progression despite a relative-minor riff");
var invalidWords=new[]{new SongChordAnalysis.LyricHint(2,999,2,2,"Em"),new SongChordAnalysis.LyricHint(2,1,1,4,"C")};
Check(guidedIntro.SequenceEqual(SongChordAnalysis.BuildTimeline(openingRiff,SongChordAnalysis.Candidates(printedIntro.Append("Em"),0),printedIntro,true,invalidWords)),"invalid or disagreeing lyric hints cannot change the draft");
Check(SongChordAnalysis.BuildTimeline(Enumerable.Repeat<(double[],double[])?>(null,20).ToList(),SongChordAnalysis.Candidates(printedIntro,0),printedIntro,true).Count==0,"PDF guidance does not invent a progression for silence");
// A sheet that begins at the verse must not be consumed during an omitted
// instrumental introduction after the user has marked its real PDF start.
var omittedIntro=Enumerable.Repeat(gFrame,20).Concat(Enumerable.Repeat(cFrame,20)).Concat(Enumerable.Repeat(gFrame,20)).Concat(Enumerable.Repeat(dFrame,20))
    .Concat(Enumerable.Repeat(gFrame,8)).Concat(Enumerable.Repeat(cFrame,8)).Concat(Enumerable.Repeat(gFrame,8)).Concat(Enumerable.Repeat(dFrame,8)).ToList();
var markedIntro=SongChordAnalysis.BuildTimeline(omittedIntro,SongChordAnalysis.Candidates(printedIntro,0),printedIntro,true,pdfStart:80*.256);
Check(markedIntro.Select(c=>c.Name).SequenceEqual(printedIntro),"marked omitted intro retains the complete printed progression");
Check(markedIntro.Skip(1).All(c=>c.Time>=80*.256),"marked PDF start prevents early verse consumption and restored intro excursions");
Check(Math.Abs(markedIntro[1].Time-88*.256)<.3,"first verse change follows the audio after the marked lead-in");

// A long repeated printed progression must not be consumed by opening noise,
// leaving a single chord held over most of the recording.
var repeatedSheet=Enumerable.Range(0,12).SelectMany(_=>new[]{"G","C","G","D"}).ToArray();
var repeatedAudio=new List<(double[] Chroma,double[] Bass)?>();
foreach(string chord in repeatedSheet)repeatedAudio.AddRange(Enumerable.Repeat(chord=="C"?cFrame:chord=="D"?dFrame:gFrame,8));
var repeatedDraft=SongChordAnalysis.BuildTimeline(repeatedAudio,SongChordAnalysis.Candidates(repeatedSheet,0),repeatedSheet,true);
Check(repeatedDraft.Count==repeatedSheet.Length&&repeatedDraft.Select(c=>c.Name).SequenceEqual(repeatedSheet),"repeated PDF progression remains distributed across the recording");
Check(repeatedDraft.Skip(1).Select((c,i)=>c.Time-repeatedDraft[i].Time).All(d=>d>=1.5),"repeated progression cannot collapse to quarter-second fragments");

var heldSheet=Enumerable.Repeat("C",8).Concat(new[]{"G"}).ToArray();
var heldAudio=Enumerable.Repeat(cFrame,8*9).Concat(Enumerable.Repeat(gFrame,9)).ToList();
var heldDraft=SongChordAnalysis.BuildTimeline(heldAudio,SongChordAnalysis.Candidates(heldSheet,0),heldSheet,true,barTimings:[new(0,9*.256,.03)]);
Check(heldDraft.Count==9&&heldDraft.Select(c=>c.PdfChordIndex).SequenceEqual(Enumerable.Range(0,9).Select(i=>(int?)i)),"identical printed chords keep separate timed PDF occurrences");
Check(heldDraft.Take(8).Select((c,i)=>Math.Abs(c.Time-(i==0?0:.03+i*9*.256))<.05).All(x=>x),"repeated printed chords follow the saved bar grid instead of a long merged event");

var loopSheet=new[]{"C","G","C","F"};
var loopAudio=Enumerable.Repeat(cFrame,8).Concat(Enumerable.Repeat(gFrame,8)).Concat(Enumerable.Repeat(cFrame,8)).Concat(Enumerable.Repeat(gFrame,8)).Concat(Enumerable.Repeat(cFrame,8)).Concat(Enumerable.Repeat(gFrame,8)).Concat(Enumerable.Repeat(cFrame,8)).Concat(Enumerable.Repeat(SongFrame([41,48,53,57,60,65]),8)).ToList();
var sectionWords=new[]{new SongChordAnalysis.LyricHint(48*.256,2,48*.256,48*.256,"C",true)};
var loopDraft=SongChordAnalysis.BuildTimeline(loopAudio,SongChordAnalysis.Candidates(loopSheet,0),loopSheet,true,sectionWords,pdfLoops:[new(0,1,2)]);
Check(loopDraft.Count(c=>c.PdfChordIndex==0)>1&&loopDraft.Count(c=>c.PdfChordIndex==1)>1,"instrumental printed chords may repeat before a sung section");
Check(Math.Abs(loopDraft.Single(c=>c.PdfChordIndex==2).Time-48*.256)<.3,"next lyric section starts on the agreed opening word, not early in the interlude");
var withoutOpening=SongChordAnalysis.BuildTimeline(loopAudio,SongChordAnalysis.Candidates(loopSheet,0),loopSheet,true,sectionWords.Select(h=>h with {SectionStart=false}).ToArray(),pdfLoops:[new(0,1,2)]);
Check(withoutOpening.Count(c=>c.PdfChordIndex==0)>1,"clear audio departures and returns survive even without a word-gated loop");
// An abbreviated sheet must not stretch its first chord over clear repeats.
// Test all keys; a steady hold and a brief ornament must remain intact.
for(int shift=0;shift<12;shift++)
{
 double[] Rotate(double[] values)=>Enumerable.Range(0,12).Select(i=>values[(i-shift+12)%12]).ToArray();
 (double[],double[])? Transpose((double[] Chroma,double[] Bass)? f)=>f is {} v?(Rotate(v.Chroma),Rotate(v.Bass)):null;
 var shortSheet=new[]{"D","C","D","C","G"};
 var omitted=Enumerable.Repeat(dFrame,16).Concat(Enumerable.Repeat(cFrame,8)).Concat(Enumerable.Repeat(dFrame,16))
     .Concat(Enumerable.Repeat(cFrame,8)).Concat(Enumerable.Repeat(dFrame,16)).Concat(Enumerable.Repeat(cFrame,8)).Concat(Enumerable.Repeat(gFrame,8)).Select(Transpose).ToList();
 var repaired=SongChordAnalysis.BuildTimeline(omitted,SongChordAnalysis.Candidates(shortSheet,shift),shortSheet,true,barTimings:[new(0,8*.256,0)]);
 Check(repaired.Any(c=>c.Name=="C"&&c.Time<8)&&repaired.Last(c=>c.Time<10).Name=="D",$"sustained interior change is retained with an abbreviated sheet in key {shift}");
 var held=Enumerable.Repeat(dFrame,56).Concat(Enumerable.Repeat(cFrame,8)).Select(Transpose).ToList();
 var stable=SongChordAnalysis.BuildTimeline(held,SongChordAnalysis.Candidates(new[]{"D","C"},shift),new[]{"D","C"},true,barTimings:[new(0,8*.256,0)]);
 Check(stable.Count==2,$"a genuine long held chord is not split by bar count in key {shift}");
 var ornament=Enumerable.Repeat(dFrame,24).Concat(Enumerable.Repeat(cFrame,1)).Concat(Enumerable.Repeat(dFrame,24)).Concat(Enumerable.Repeat(cFrame,8)).Select(Transpose).ToList();
 var clean=SongChordAnalysis.BuildTimeline(ornament,SongChordAnalysis.Candidates(new[]{"D","C"},shift),new[]{"D","C"},true,barTimings:[new(0,8*.256,0)]);
 Check(clean.Count==2,$"a short ornament is not restored as a bar in key {shift}");
}

var sectionXml="<doc><page width='100' height='100'><line yMin='10'><word xMin='5' yMin='10' xMax='30' yMax='12'>[Interlude]</word></line><line yMin='20'><word xMin='5' yMin='20' xMax='10' yMax='22'>C</word><word xMin='20' yMin='20' xMax='25' yMax='22'>G</word></line><line yMin='40'><word xMin='5' yMin='40' xMax='30' yMax='42'>[Verse 2]</word></line><line yMin='50'><word xMin='5' yMin='50' xMax='10' yMax='52'>C</word></line></page></doc>";
var parsedLoops=PdfChords.InstrumentalLoops(PdfChords.Parse(sectionXml));
Check(parsedLoops.Count==1&&parsedLoops[0]==new PdfChords.Loop(0,1,2),"PDF section geometry identifies the interlude loop and following verse occurrence");
var sungInterlude=sectionXml.Replace("<line yMin='40'>","<line yMin='30'><word xMin='5' yMin='30' xMax='15' yMax='32'>Kiss</word></line><line yMin='40'>");
Check(PdfChords.InstrumentalLoops(PdfChords.Parse(sungInterlude)).Count==0,"a section labelled interlude with printed lyrics is not treated as an instrumental loop");
