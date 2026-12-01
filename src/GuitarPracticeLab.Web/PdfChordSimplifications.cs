using System.Text.RegularExpressions;

// Compare chord rows, not raw PDF word order: shortening a chord can reorder
// Poppler text blocks even though the musical positions are unchanged.
public static class PdfChordSimplifications
{
    sealed record Row(double Y,double Height,List<PdfChords.Hit> Hits);
    static List<Row> Rows(PdfChords.Page page)
    {
        var rows=new List<Row>();
        foreach(var hit in page.Chords.OrderBy(h=>h.Y+h.Height/2))
        {
            double center=hit.Y+hit.Height/2;
            if(rows.Count==0||Math.Abs(center-rows[^1].Y)>.5*Math.Min(hit.Height,rows[^1].Height))
                rows.Add(new(center,hit.Height,new()));
            rows[^1].Hits.Add(hit);
        }
        foreach(var row in rows)row.Hits.Sort((a,b)=>page.RightToLeft?b.X.CompareTo(a.X):a.X.CompareTo(b.X));
        return rows;
    }
    static string Root(string name)=>Regex.Match(name,@"^[A-G][#b]?").Value;
    public static Dictionary<string,string> Infer(IReadOnlyList<PdfChords.Page> regular,IReadOnlyList<PdfChords.Page> simple)
    {
        var observations=new Dictionary<string,HashSet<string>>();
        if(regular.Count!=simple.Count)return new();
        for(int page=0;page<regular.Count;page++)
        {
            var left=Rows(regular[page]);var right=Rows(simple[page]);
            foreach(var row in left)
            {
                var matches=right.Where(r=>Math.Abs(r.Y-row.Y)<=.5*Math.Max(r.Height,row.Height)).ToArray();
                if(matches.Length!=1)continue;
                var target=matches[0];
                if(row.Hits.Count!=target.Hits.Count||row.Hits.Where((h,i)=>Root(h.Name)!=Root(target.Hits[i].Name)).Any())continue;
                for(int i=0;i<row.Hits.Count;i++)
                {
                    string from=row.Hits[i].Name,to=target.Hits[i].Name;
                    try{GuitarChord.Parse(to);}catch(ArgumentException){continue;}
                    if(!observations.TryGetValue(from,out var choices))observations[from]=choices=new();
                    choices.Add(to);
                }
            }
        }
        var rules=new Dictionary<string,string>();
        foreach(var (from,choices) in observations)
            if(choices.Count==1&&choices.Single()!=from)rules[from]=choices.Single();
        // Never infer a cyclic replacement, even from inconsistent source sheets.
        foreach(var start in rules.Keys.ToArray())
        {
            var seen=new HashSet<string>();var current=start;
            while(rules.TryGetValue(current,out var next))
            {
                if(!seen.Add(current)){foreach(var name in seen)rules.Remove(name);break;}
                current=next;
            }
        }
        return rules;
    }
}
