using System.Globalization;
using System.Text.RegularExpressions;
using System.Xml.Linq;

public static partial class SongLibrary
{
    sealed record SuppliedLyricsEdit(string Text,DateTimeOffset? ExpectedUpdated=null,bool OnlyIfEmpty=false,string? AudioSha256=null);
    static string SuppliedLyricsPath(Guid id)=>Path.Combine(Folder(id),"supplied-lyrics.txt");
    static string ReadSuppliedLyrics(Guid id)=>File.Exists(SuppliedLyricsPath(id))?File.ReadAllText(SuppliedLyricsPath(id)):"";
    static void MapFocusLyrics(RouteGroupBuilder api)
    {
        api.MapGet("/{id:guid}/supplied-lyrics",(Guid id)=>Guard(()=>{Read(id);return Task.FromResult<IResult>(Results.Ok(new{text=ReadSuppliedLyrics(id),supportsGeneratedLyrics=true}));}));
        api.MapPut("/{id:guid}/supplied-lyrics",(Guid id,SuppliedLyricsEdit data)=>Guard(async()=>{
            if(data.Text is null||data.Text.Length>50000)throw new ArgumentException("Lyrics are limited to 50,000 characters.");
            string text=data.Text.Replace("\r\n","\n").Replace('\r','\n').Trim().Normalize(System.Text.NormalizationForm.FormC);
            var song=Read(id);
                if(data.ExpectedUpdated is not null&&data.ExpectedUpdated!=song.Updated)return Results.Conflict(new{message="This song changed on the Pi. Reload it before saving lyrics."});
                string existing=ReadSuppliedLyrics(id);
                if(data.OnlyIfEmpty&&!string.IsNullOrWhiteSpace(existing))return Results.Ok(new{song=View(song),text=existing,kept=true,message="Existing saved lyrics were kept."});
                if(data.AudioSha256 is not null&&(string.IsNullOrEmpty(song.AudioFile)||!data.AudioSha256.Equals(AudioHash(song),StringComparison.OrdinalIgnoreCase)))
                    return Results.Conflict(new{message="The recording changed. Generated lyrics were not saved."});
                if(text!=ReadSuppliedLyrics(id)){
                    string target=SuppliedLyricsPath(id),temporary=target+"."+Guid.NewGuid().ToString("N")+".tmp";
                    try{if(text.Length==0)File.Delete(target);else{await File.WriteAllTextAsync(temporary,text);File.Move(temporary,target,true);}await Save(song);}
                    finally{File.Delete(temporary);}
                }
                return Results.Ok(new{song=View(song),text,kept=false,message="Lyrics saved on the Pi."});
        }));
        api.MapGet("/{id:guid}/focus-lyrics",(Guid id,string? variant)=>Guard(async()=>{
            var song=Read(id);string v=variant??"";
            if(string.IsNullOrEmpty(song.AudioFile))return Results.Ok(Array.Empty<FocusLyrics.Cue>());
            var input=await ChordInputs(song,v);var saved=song.LyricHints;
            var hints=saved is not null&&saved.AudioSha256.Equals(AudioHash(song),StringComparison.OrdinalIgnoreCase)&&saved.SequenceSha256==SequenceHash(input.Names)
                ?saved.Hints:new List<SongChordAnalysis.LyricHint>();
            var(pdf,_,_)=ResolvePdf(song,v);
            string bbox=await Run("pdftotext","-bbox-layout",pdf,"-");
            var changes=v=="simple"?CurrentSimpleAnalysis(song)?.Changes:song.ChordAnalysis?.Changes;
            return Results.Ok(FocusLyrics.Build(bbox,hints,input.Names.ToHashSet(),song.Duration,changes,song.Title.Any(c=>c is >= '\u0590' and <= '\u05ff')));
        }));
        api.MapGet("/{id:guid}/pdf-lyrics",(Guid id,string? variant)=>Guard(async()=>{
            var song=Read(id);var(pdf,_,_)=ResolvePdf(song,variant??"");
            string bbox=await Run("pdftotext","-bbox-layout",pdf,"-");
            return Results.Ok(FocusLyrics.PreferSupplied(FocusLyrics.Positions(bbox,song.Title.Any(c=>c is >= '\u0590' and <= '\u05ff')),ReadSuppliedLyrics(id)));
        }));
    }
}

public static class FocusLyrics
{
    public sealed record Cue(double Start,double End,string Text,bool WordAligned=false);
    sealed record Line(int Page,double Y,string Text,double Height);
    sealed record Position(string Key,int Page,PdfChords.Hit Hit);
    public sealed record PdfLine(string Key,int Page,double X,double Y,string? Text,string? NextText,string? LyricKey=null,string Source="pdf",string? NextLyricKey=null);
    sealed record Document(List<PdfChords.Page> Pages,List<Position> Chords,List<Line> Lines)
    {
        public Line? LineFor(int index){
            if(index<0||index>=Chords.Count)return null;var hit=Chords[index];
            var line=Lines.Where(l=>l.Page==hit.Page&&l.Y>=hit.Hit.Y+hit.Hit.Height*.5&&l.Y-hit.Hit.Y<=.10).OrderBy(l=>l.Y).FirstOrDefault();
            if(line is null||Pages[hit.Page-1].Sections?.Any(s=>s.Y>hit.Hit.Y&&s.Y<line.Y)==true)return null;
            // A chord-only row is an instrumental position, even when the next
            // verse is close enough to fit inside the normal lyric-row distance.
            return Chords.Any(c=>c.Page==hit.Page&&c.Hit.Y>hit.Hit.Y+hit.Hit.Height*.75&&c.Hit.Y<line.Y)?null:line;
        }
    }
    // Poppler bbox words are in physical glyph order; unlike its plain-text
    // output, getText() does not apply bidi reordering. Restore Hebrew runs
    // within each word, retaining Latin/numbers and combining-mark clusters.
    static string LogicalWord(string value)=>Regex.Replace(value,@"[\u0590-\u05ff\uFB1D-\uFB4F]+",match=>{
        string run=match.Value.Normalize(System.Text.NormalizationForm.FormKC);
        var starts=StringInfo.ParseCombiningCharacters(run);
        return string.Concat(starts.Select((start,i)=>run[start..(i+1<starts.Length?starts[i+1]:run.Length)]).Reverse());
    });
    static string RowText(XElement[] words,bool rtl,Func<XElement,string,double> num)
    {
        var hebrew=words.Where(w=>Regex.IsMatch(w.Value,@"[\u0590-\u05ff\uFB1D-\uFB4F]")).ToArray();
        bool fragments=rtl&&hebrew.Length>=3&&hebrew.Count(w=>StringInfo.ParseCombiningCharacters(w.Value).Length==1)>=hebrew.Length*.6;
        var text=new System.Text.StringBuilder();XElement? previous=null;
        foreach(var word in words){
            double height=Math.Min(num(word,"yMax")-num(word,"yMin"),previous is null?double.MaxValue:num(previous,"yMax")-num(previous,"yMin"));
            double gap=previous is null?double.PositiveInfinity:num(previous,"xMin")-num(word,"xMax");
            bool join=fragments&&previous is not null&&gap<=height*.18&&gap>=-height*.5
                &&Regex.IsMatch(previous.Value+word.Value,@"^[\u0590-\u05ff\uFB1D-\uFB4F\p{P}\p{M}]+$");
            if(text.Length>0&&!join)text.Append(' ');
            text.Append(LogicalWord(word.Value));previous=word;
        }
        return text.ToString().Trim();
    }
    static Document Read(string bbox,IReadOnlySet<string>? supported,bool rightToLeft)
    {
        using var reader=System.Xml.XmlReader.Create(new StringReader(bbox),new System.Xml.XmlReaderSettings{DtdProcessing=System.Xml.DtdProcessing.Ignore,XmlResolver=null,MaxCharactersInDocument=24*1024*1024});
        var doc=XDocument.Load(reader);var parsed=PdfChords.Parse(bbox);var positions=new List<Position>();var lines=new List<Line>();
        static double Num(XElement e,string a)=>double.TryParse(e.Attribute(a)?.Value,NumberStyles.Float,CultureInfo.InvariantCulture,out var n)?n:0;
        var raw=doc.Descendants().Where(e=>e.Name.LocalName=="page").ToArray();
        foreach(var page in parsed){
            bool rtl=rightToLeft||page.RightToLeft;
            var rows=new List<List<PdfChords.Hit>>();
            foreach(var hit in page.Chords.OrderBy(h=>h.Y+h.Height/2)){
                if(rows.Count==0||Math.Abs(hit.Y+hit.Height/2-rows[^1][0].Y-rows[^1][0].Height/2)>.5*Math.Min(hit.Height,rows[^1][0].Height))rows.Add([]);rows[^1].Add(hit);
            }
            foreach(var row in rows)foreach(var hit in rtl?row.OrderByDescending(h=>h.X):row.OrderBy(h=>h.X))if(supported is null||supported.Contains(hit.Name))positions.Add(new(page.Number+":"+page.Chords.IndexOf(hit),page.Number,hit));
            if(page.Number>raw.Length)continue;var p=raw[page.Number-1];double height=Num(p,"height");if(height<=0)continue;
            var wordRows=new List<List<XElement>>();
            foreach(var word in p.Descendants().Where(e=>e.Name.LocalName=="word").OrderBy(e=>(Num(e,"yMin")+Num(e,"yMax"))/2)){
                if(wordRows.Count==0||Math.Abs((Num(word,"yMin")+Num(word,"yMax"))/2-(Num(wordRows[^1][0],"yMin")+Num(wordRows[^1][0],"yMax"))/2)>.5*Math.Min(Num(word,"yMax")-Num(word,"yMin"),Num(wordRows[^1][0],"yMax")-Num(wordRows[^1][0],"yMin")))wordRows.Add([]);
                wordRows[^1].Add(word);
            }
            foreach(var row in wordRows){
                var words=(rtl?row.OrderByDescending(w=>Num(w,"xMin")):row.OrderBy(w=>Num(w,"xMin"))).ToArray();string text=RowText(words,rtl,Num);double y=words.Min(w=>Num(w,"yMin"))/height;
                if(text.StartsWith('[')||text.StartsWith(']')||text.EndsWith('[')||text.EndsWith(']')||!Regex.IsMatch(text,@"\p{L}{2}")||text.Length>500)continue;
                if(words.All(w=>page.Chords.Any(h=>Math.Abs((Num(w,"yMin")+Num(w,"yMax"))/2/height-(h.Y+h.Height/2))<h.Height*.6&&w.Value==h.Name)))continue;
                lines.Add(new(page.Number,y,text,(words.Max(w=>Num(w,"yMax"))-words.Min(w=>Num(w,"yMin")))/height));
            }

        }
        return new(parsed,positions,lines);
    }
    // Geometry only: these lines inherit the PDF's current sync position. They
    // are display text, and never become speech hints or chord-change evidence.
    public static List<PdfLine> Positions(string bbox,bool rightToLeft=false)
    {
        var document=Read(bbox,null,rightToLeft);
        var mapped=document.Chords.Select((_,i)=>document.LineFor(i)).ToArray();
        var lyrics=mapped.Where(line=>line is not null).Distinct().OrderBy(line=>line!.Page).ThenBy(line=>line!.Y).ToArray();
        return document.Chords.Select((position,i)=>{
            var line=mapped[i];
            var next=line is null?lyrics.FirstOrDefault(l=>l!.Page>position.Page||l!.Page==position.Page&&l.Y>position.Hit.Y)
                :lyrics.SkipWhile(l=>l!=line).Skip(1).FirstOrDefault();
            if(line is not null){
                // A wrapped lyric row may have no chord printed above it. Keep
                // it as the next line rather than jumping over it to the next chord.
                var continuation=document.Lines.Where(l=>l.Page==line.Page&&l.Y>line.Y+.001&&l.Y-line.Y<=line.Height*3&&l.Height>=line.Height*.85&&l.Height<=line.Height*1.3)
                    .OrderBy(l=>l.Y).FirstOrDefault();
                if(continuation is not null&&(next is null||next.Page>line.Page||continuation.Y<=next.Y)
                    &&document.Pages[line.Page-1].Sections?.Any(s=>s.Y>line.Y&&s.Y<=continuation.Y)!=true)next=continuation;
            }
            string? Key(Line? row)=>row is null?null:row.Page+":"+row.Y.ToString("R",CultureInfo.InvariantCulture);
            return new PdfLine(position.Key,position.Page,position.Hit.X,position.Hit.Y,line?.Text,next?.Text,Key(line),NextLyricKey:Key(next));
        }).ToList();
    }
    public static List<PdfLine> PreferSupplied(List<PdfLine> positions,string supplied)
    {
        if(string.IsNullOrWhiteSpace(supplied))return positions;
        static string Norm(string text)=>Regex.Replace(string.Concat(text.Normalize(System.Text.NormalizationForm.FormD).Where(c=>CharUnicodeInfo.GetUnicodeCategory(c)!=UnicodeCategory.NonSpacingMark)),@"[^\p{L}\p{Nd}]","").ToUpperInvariant();
        var source=supplied.Replace("\r\n","\n").Replace('\r','\n').Split('\n').Select(s=>s.Trim()).Where(s=>s.Length>0&&!s.StartsWith('[')).ToArray();
        var normalized=source.Select(Norm).ToArray();var mapped=new Dictionary<string,int>();int cursor=-1;string previous="";
        foreach(var row in positions.Where(p=>p.Text is not null&&p.LyricKey is not null).DistinctBy(p=>p.LyricKey)){
            string text=Norm(row.Text!);if(text.Length==0)continue;
            // Keep one supplied line across wrapped PDF fragments. Repeated
            // complete lines advance to the next occurrence in supplied order.
            if(cursor>=0&&previous!=normalized[cursor]&&text!=normalized[cursor]&&normalized[cursor].Contains(text)&&text.Length>=6){mapped[row.LyricKey!]=cursor;previous=text;continue;}
            int found=Array.FindIndex(normalized,cursor+1,s=>s==text||text.Length>=6&&s.Contains(text));
            if(found<0)continue;cursor=found;previous=text;mapped[row.LyricKey!]=found;
        }
        return positions.Select(row=>{
            bool currentMapped=row.LyricKey is not null&&mapped.TryGetValue(row.LyricKey,out _);
            bool nextMapped=row.NextLyricKey is not null&&mapped.TryGetValue(row.NextLyricKey,out _);
            // Supplied wording is an overlay on the printed order. Its next
            // entry may omit a PDF row or contain an extra line of its own.
            return row with{
                Text=currentMapped?source[mapped[row.LyricKey!]]:row.Text,
                NextText=nextMapped?source[mapped[row.NextLyricKey!]]:row.NextText,
                Source=currentMapped||row.Text is null&&nextMapped?"supplied":row.Source
            };
        }).ToList();
    }
    public static List<Cue> Build(string bbox,IReadOnlyList<SongChordAnalysis.LyricHint> hints,IReadOnlySet<string> supported,double duration,IReadOnlyList<SongChordAnalysis.SongChordChange>? changes=null,bool rightToLeft=false)
    {
        var document=Read(bbox,supported,rightToLeft);
        Line? LineFor(int index)=>document.LineFor(index);
        var timed=new List<(double Time,Line Line)>();
        foreach(var hint in hints.Where(h=>h.Time>=0&&h.Time<duration).OrderBy(h=>h.Time)){var line=LineFor(hint.PdfChordIndex);if(line is not null)timed.Add((hint.Time,line));}
        var result=new List<Cue>();
        for(int i=0;i<timed.Count;){int last=i;while(last+1<timed.Count&&timed[last+1].Line==timed[i].Line&&timed[last+1].Time-timed[last].Time<5)last++;
            double end=Math.Min(duration,timed[last].Time+1.5);if(last+1<timed.Count)end=Math.Min(end,timed[last+1].Time);
            if(end>timed[i].Time)result.Add(new(timed[i].Time,end,timed[i].Line.Text,true));i=last+1;
        }
        // Display-only fallback: use the saved PDF/chord timeline between reliable word anchors.
        // It does not modify the analysis, and instrumental PDF positions map to no lyric row.
        if(changes is not null){
            Cue? pending=null;Line? pendingLine=null;
            for(int i=0;i<changes.Count;i++){
                var change=changes[i];double end=i+1<changes.Count?Math.Min(duration,changes[i+1].Time):duration;
                var line=change.Name is not null&&change.PdfChordIndex is int index?LineFor(index):null;
                if(line is null||end<=change.Time){if(pending is not null)result.Add(pending);pending=null;pendingLine=null;continue;}
                if(pending is not null&&line==pendingLine&&Math.Abs(pending.End-change.Time)<.01)pending=pending with {End=end};
                else{if(pending is not null)result.Add(pending);pending=new(Math.Max(0,change.Time),end,line.Text);pendingLine=line;}
            }
            if(pending is not null)result.Add(pending);
        }
        return result.OrderBy(c=>c.Start).ToList();
    }
}
