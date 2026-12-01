using System.Security.Cryptography;
using System.Text;

public static partial class SongLibrary
{
    public sealed record LyricHintsDocument(string AudioSha256,string SequenceSha256,List<SongChordAnalysis.LyricHint> Hints);
    public sealed record ChordDraftBackup(SongChordAnalysis Analysis,SongChordAnalysis? Source,
        Dictionary<string,string> SimpleRules,string SimpleRevision,string AudioFile,string PdfRevision);
    sealed record ChordInput(string Revision,string[] Names,Dictionary<string,string> AutomaticRules,List<SongChordAnalysis.PdfLoop> Loops);
    static string SequenceHash(IEnumerable<string> names)=>Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(string.Join("\n",names)))).ToLowerInvariant();
    static string AudioHash(Song song)=>string.IsNullOrEmpty(song.AudioHash)
        ?Convert.ToHexString(SHA256.HashData(File.ReadAllBytes(Path.Combine(Folder(song.Id),song.AudioFile)))).ToLowerInvariant():song.AudioHash.ToLowerInvariant();
    static async Task<ChordInput> ChordInputs(Song song,string variant)
    {
        var(pdf,revision,_)=ResolvePdf(song,variant);
        var pages=PdfChords.Parse(await Run("pdftotext","-bbox-layout",pdf,"-"));
        bool rtl=song.Title.Any(c=>c is >= '\u0590' and <= '\u05ff');
        string[] names=PdfChords.Sequence(pages,rtl);var rules=new Dictionary<string,string>();
        if(variant=="simple")
        {
            var(regular,_,_)=ResolvePdf(song,"");
            var regularPages=PdfChords.Parse(await Run("pdftotext","-bbox-layout",regular,"-"));
            rules=PdfChordSimplifications.Infer(regularPages,pages);
            if(rules.Count>0){var all=PdfChords.Sequence(regularPages,rtl);names=all.Concat(names.Where(n=>!all.Contains(n)).Distinct()).ToArray();}
        }
        var supported=SongChordAnalysis.Candidates(names,0).Select(c=>c.Name).ToHashSet();
        var indices=names.Select((name,index)=>(name,index)).Where(v=>supported.Contains(v.name)).Select((v,index)=>(Old:v.index,New:index)).ToDictionary(v=>v.Old,v=>v.New);
        var loops=variant=="simple"?[]:PdfChords.InstrumentalLoops(pages,rtl).Where(l=>indices.ContainsKey(l.Start)&&indices.ContainsKey(l.End)&&indices.ContainsKey(l.Next)).Select(l=>new SongChordAnalysis.PdfLoop(indices[l.Start],indices[l.End],indices[l.Next])).ToList();
        return new(revision,names.Where(supported.Contains).ToArray(),rules,loops);
    }
    static void BackupChordDraft(Song song,string variant,ChordInput input,bool force=false)
    {
        var current=variant=="simple"?CurrentSimpleAnalysis(song):song.ChordAnalysis;
        if(current is null)return;
        var existing=variant=="simple"?song.PreviousSimpleChordDraft:song.PreviousChordDraft;
        if(!force&&existing?.Analysis.Corrected==true&&!current.Corrected)return;
        var saved=new ChordDraftBackup(current,variant=="simple"?song.SourceSimpleChordAnalysis:song.SourceChordAnalysis,
            new(song.SimpleExtractionRules),song.SimpleAnalysisRevision,song.AudioFile,input.Revision);
        if(variant=="simple")song.PreviousSimpleChordDraft=saved;else song.PreviousChordDraft=saved;
    }
    static void MapAnalysisDrafts(RouteGroupBuilder api)
    {
        MapFocusLyrics(api);
        api.MapGet("/{id:guid}/analysis-context",(Guid id,string? variant)=>Guard(async()=>
        {
            var song=Read(id);string v=variant??"";var input=await ChordInputs(song,v);
            var hints=song.LyricHints;
            bool valid=hints is not null&&hints.AudioSha256.Equals(AudioHash(song),StringComparison.OrdinalIgnoreCase)&&hints.SequenceSha256==SequenceHash(input.Names);
            var previous=v=="simple"?song.PreviousSimpleChordDraft:song.PreviousChordDraft;
            return Results.Ok(new{audioSha256=AudioHash(song),sequenceSha256=SequenceHash(input.Names),sequence=input.Names,
                variant=v,pdfRevision=input.Revision,lyricHintStatus=hints is null||hints.Hints.Count<3?"not-prepared":valid?"ready":"outdated",storedLyricHintCount=hints?.Hints.Count??0,lyricHintCount=valid?hints!.Hints.Count:0,lyricSectionStarts=valid?hints!.Hints.Count(h=>h.SectionStart):0,
                canRestore=previous is not null&&previous.AudioFile==song.AudioFile&&previous.PdfRevision==input.Revision});
        }));
        api.MapPut("/{id:guid}/lyric-hints",(Guid id,LyricHintsDocument data)=>Guard(async()=>
        {
            var song=Read(id);var input=await ChordInputs(song,"");
            if(!string.Equals(data.AudioSha256,AudioHash(song),StringComparison.OrdinalIgnoreCase)||data.SequenceSha256!=SequenceHash(input.Names))
                return Results.Conflict(new{message="These lyric hints belong to a different recording or PDF. Prepare them again for this song."});
            if(data.Hints is null||data.Hints.Count is < 3 or > 4000)throw new ArgumentException("Use 3–4000 matched word hints.");
            foreach(var h in data.Hints)
                if(h is null||!double.IsFinite(h.Time)||!double.IsFinite(h.CtcTime)||!double.IsFinite(h.AsrTime)
                    ||h.Time<0||h.Time>=song.Duration||h.CtcTime<0||h.AsrTime<0||h.CtcTime>=song.Duration||h.AsrTime>=song.Duration
                    ||Math.Abs(h.CtcTime-h.AsrTime)>.5||Math.Abs(h.Time-(h.CtcTime+h.AsrTime)/2)>.02
                    ||h.PdfChordIndex<0||h.PdfChordIndex>=input.Names.Length||h.Chord!=input.Names[h.PdfChordIndex])
                    throw new ArgumentException("Some word timings or printed chord positions are invalid.");
            if(data.Hints.Zip(data.Hints.Skip(1)).Any(p=>p.First.Time>p.Second.Time||p.First.PdfChordIndex>p.Second.PdfChordIndex))
                throw new ArgumentException("Word hints must follow the recording and PDF order.");
            song.LyricHints=data;await Save(song);
            return Results.Ok(new{count=data.Hints.Count,message="Lyric hints saved. Analyze chords to use them; the current timeline is unchanged."});
        }));
        api.MapPost("/{id:guid}/restore-chord-analysis",(Guid id,RestoreChordRequest request)=>Guard(async()=>
        {
            var song=Read(id);string variant=request.Variant??"";var input=await ChordInputs(song,variant);
            var previous=variant=="simple"?song.PreviousSimpleChordDraft:song.PreviousChordDraft;
            if(previous is null||previous.AudioFile!=song.AudioFile||previous.PdfRevision!=input.Revision)
                return Results.Conflict(new{message="No previous analysis is available for this recording and PDF."});
            var current=variant=="simple"?CurrentSimpleAnalysis(song):song.ChordAnalysis;
            if(System.Text.Json.JsonSerializer.Serialize(current,Json)!=System.Text.Json.JsonSerializer.Serialize(request.Previous,Json))
                return Results.Conflict(new{message="The timeline changed. Reopen Analyze before restoring."});
            BackupChordDraft(song,variant,input,true);
            if(variant=="simple")
            {
                song.SourceSimpleChordAnalysis=previous.Source??previous.Analysis;
                song.SimpleExtractionRules=previous.SimpleRules;song.SimpleAnalysisRevision=previous.SimpleRevision;
                song.SimpleChordAnalysis=ApplyExtractionRules(song.SourceSimpleChordAnalysis,EffectiveExtractionRules(song,true));
            }
            else{song.SourceChordAnalysis=previous.Source??previous.Analysis;song.ChordAnalysis=ApplyExtractionRules(song.SourceChordAnalysis,song.ExtractionRules);}
            await Save(song);return Results.Ok(variant=="simple"?song.SimpleChordAnalysis:song.ChordAnalysis);
        }));
    }
    public sealed record RestoreChordRequest(string? Variant,SongChordAnalysis? Previous);
}
