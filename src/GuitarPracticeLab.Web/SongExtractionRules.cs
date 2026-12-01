public static partial class SongLibrary
{
    public sealed record ExtractionRuleEdit(DateTimeOffset ExpectedUpdated, Dictionary<string,string> Rules);
    static string ExtractionName(string name, IReadOnlyDictionary<string,string> rules)
    {
        var seen = new HashSet<string>();
        while (rules.TryGetValue(name,out var next))
        {
            if (!seen.Add(name)) throw new ArgumentException("Extraction rules cannot form a loop.");
            name=next;
        }
        return name;
    }
    static Dictionary<string,string> EffectiveExtractionRules(Song song,bool simple)
    {
        var rules=simple?new Dictionary<string,string>(song.SimpleExtractionRules):new();
        foreach(var (from,to) in song.ExtractionRules)rules[from]=to;
        foreach(var name in rules.Keys)ExtractionName(name,rules);
        return rules;
    }
    static SongChordAnalysis ApplyExtractionRules(SongChordAnalysis source, IReadOnlyDictionary<string,string> rules)
        => source with { Changes=source.Changes.Select(c=>c.Name is null?c:c with {Name=ExtractionName(c.Name,rules)}).ToList() };

    static SongChordAnalysis KeepRawEdits(SongChordAnalysis current, SongChordAnalysis? raw, SongChordAnalysis edit)
    {
        if(raw is null)return edit;
        var displayed=current.Changes.ToDictionary(c=>c.Time);
        var original=raw.Changes.ToDictionary(c=>c.Time);
        return edit with {Changes=edit.Changes.Select(c=>displayed.TryGetValue(c.Time,out var before)
            && before.Name==c.Name && original.TryGetValue(c.Time,out var old)?c with {Name=old.Name}:c).ToList()};
    }
    static void MapExtractionRules(RouteGroupBuilder api)
    {
        api.MapPut("/{id:guid}/extraction-rules", (Guid id, ExtractionRuleEdit edit)=>Guard(async()=>
        {
            var song=Read(id);
            if(song.Updated!=edit.ExpectedUpdated)return Results.Conflict(new {message="This song changed. Reopen Extraction rules before saving."});
            if(edit.Rules is null || edit.Rules.Count>32)throw new ArgumentException("Use up to 32 extraction rules.");
            var rules=new Dictionary<string,string>();
            foreach(var (from,to) in edit.Rules)
            {
                if(from.Length>30||to is null||to.Length>30)throw new ArgumentException("Choose supported chord names.");
                GuitarChord.Parse(from);GuitarChord.Parse(to);
                if(from!=to)rules[from]=to;
            }
            foreach(var name in rules.Keys)ExtractionName(name,rules);
            if(song.ChordAnalysis is { } regular)
            {
                song.SourceChordAnalysis??=regular;
                song.ChordAnalysis=ApplyExtractionRules(song.SourceChordAnalysis,rules);
            }
            if(CurrentSimpleAnalysis(song) is { } simple)
            {
                song.SourceSimpleChordAnalysis??=simple;
                song.SimpleChordAnalysis=ApplyExtractionRules(song.SourceSimpleChordAnalysis,
                    song.SimpleExtractionRules.Where(pair=>!rules.ContainsKey(pair.Key)).Concat(rules).ToDictionary(pair=>pair.Key,pair=>pair.Value));
            }
            song.ExtractionRules=rules;
            await Save(song);
            return Results.Ok(View(song));
        }));
    }
}
