using System.Globalization;
using System.Text.RegularExpressions;
using System.Xml.Linq;

// Poppler positions use the same PDF page geometry as the existing page renderer.
public static class PdfChords
{
    public sealed record Hit(string Name, double X, double Y, double Width, double Height);
    public sealed record Section(string Name,double Y,bool HasLyrics=false);
    public sealed record Page(int Number, List<Hit> Chords, bool RightToLeft = false, List<Section>? Sections = null);
    public static string[] Sequence(IEnumerable<Page> pages, bool rightToLeft = false)
    {
        var result = new List<string>();
        foreach (var page in pages.OrderBy(p=>p.Number))
        {
            var rows = new List<List<Hit>>();
            foreach (var hit in page.Chords.OrderBy(h=>h.Y+h.Height/2))
            {
                if (rows.Count==0 || Math.Abs(hit.Y+hit.Height/2-rows[^1][0].Y-rows[^1][0].Height/2)
                    > .5*Math.Min(hit.Height,rows[^1][0].Height)) rows.Add(new());
                rows[^1].Add(hit);
            }
            foreach (var row in rows)
                result.AddRange((rightToLeft || page.RightToLeft ? row.OrderByDescending(h=>h.X) : row.OrderBy(h=>h.X)).Select(h=>h.Name));
        }
        return result.ToArray();
    }
    public sealed record Loop(int Start,int End,int Next);
    public static List<Loop> InstrumentalLoops(IEnumerable<Page> pages,bool rightToLeft=false)
    {
        var positions=new List<(string Name,double Y)>();var sections=new List<(string Name,double Y,bool HasLyrics)>();
        foreach(var page in pages.OrderBy(p=>p.Number))
        {
            foreach(var section in page.Sections??[])sections.Add((section.Name,page.Number+section.Y,section.HasLyrics));
            var ordered=page.Chords.OrderBy(h=>h.Y+h.Height/2).ToList();var rows=new List<List<Hit>>();
            foreach(var h in ordered){if(rows.Count==0||Math.Abs(h.Y+h.Height/2-rows[^1][0].Y-rows[^1][0].Height/2)>.5*Math.Min(h.Height,rows[^1][0].Height))rows.Add([]);rows[^1].Add(h);}
            foreach(var row in rows)foreach(var h in rightToLeft||page.RightToLeft?row.OrderByDescending(h=>h.X):row.OrderBy(h=>h.X))
                positions.Add((h.Name,page.Number+h.Y));
        }
        var result=new List<Loop>();sections=sections.OrderBy(s=>s.Y).ToList();
        for(int i=0;i+1<sections.Count;i++)
        {
            if(sections[i].HasLyrics||!Regex.IsMatch(sections[i].Name,@"^(intro|interlude|instrumental|solo|outro)(?:\s|$)",RegexOptions.IgnoreCase|RegexOptions.CultureInvariant))continue;
            int start=positions.FindIndex(h=>h.Y>=sections[i].Y),next=positions.FindIndex(h=>h.Y>=sections[i+1].Y);
            if(start>=0&&next>start)result.Add(new(start,next-1,next));
        }
        return result;
    }
    static readonly Regex Chord = new(@"^[A-G](?:#|b)?(?:(?:maj|min|m|M|dim|aug|sus|add)?(?:2|4|5|6|7|9|11|13)?(?:maj7|add9|sus2|sus4|b5|#5|b9|#9)?|ø7|°7?)(?:/[A-G](?:#|b)?)?$", RegexOptions.CultureInvariant);
    public static List<Page> Parse(string xml)
    {
        // Reject DTDs and external entities; PDFs are user-supplied files.
        using var text = new StringReader(xml);
        using var reader = System.Xml.XmlReader.Create(text, new System.Xml.XmlReaderSettings {
            DtdProcessing = System.Xml.DtdProcessing.Ignore, XmlResolver = null,
            MaxCharactersInDocument = 24 * 1024 * 1024
        });
        var document = XDocument.Load(reader);
        var pages = new List<Page>();
        foreach (var page in document.Descendants().Where(e => e.Name.LocalName == "page"))
        {
            double width = Number(page, "width"), height = Number(page, "height");
            var hits = new List<Hit>();
            var words = page.Descendants().Where(e => e.Name.LocalName == "word").ToArray();
            var letters = string.Concat(words.Select(word => word.Value));
            var hebrew = letters.Count(c => c >= '\u0590' && c <= '\u05ff' && char.IsLetter(c));
            var latin = letters.Count(c => c is >= 'A' and <= 'Z' or >= 'a' and <= 'z');
            if (width > 0 && height > 0)
            foreach (var word in words)
            {
                string name = word.Value.Trim().Trim('[', ']', '(', ')', ',', '|', ':').Replace('♯', '#').Replace('♭', 'b');
                if (!Chord.IsMatch(name)) continue;
                double x = Number(word, "xMin"), y = Number(word, "yMin"), right = Number(word, "xMax"), bottom = Number(word, "yMax");
                if (x < 0 || y < 0 || right > width + 1 || bottom > height + 1 || right <= x || bottom <= y) continue;
                hits.Add(new(name, x / width, y / height, Math.Min(right / width, 1) - x / width, Math.Min(bottom / height, 1) - y / height));
            }
            var sections=page.Descendants().Where(e=>e.Name.LocalName=="line").Select(line=>new {
                Text=string.Join(" ",line.Descendants().Where(e=>e.Name.LocalName=="word").Select(e=>e.Value)).Trim(),
                Y=Number(line,"yMin")/height
            }).Where(line=>line.Text.StartsWith('[')&&line.Text.EndsWith(']')).Select(line=>new Section(line.Text.Trim('[',']'),line.Y)).ToList();
            for(int i=0;i<sections.Count;i++)
            {
                double after=i+1<sections.Count?sections[i+1].Y:1;
                bool lyrics=words.Any(w=>Number(w,"yMin")/height>sections[i].Y+.002&&Number(w,"yMin")/height<after-.002
                    &&!Chord.IsMatch(w.Value.Trim().Trim('[',']','(',')',',','|',':').Replace('♯','#').Replace('♭','b')));
                sections[i]=sections[i] with {HasLyrics=lyrics};
            }
            pages.Add(new(pages.Count + 1, hits, hebrew >= 8 && hebrew > latin,sections));
        }
        return pages;
    }
    static double Number(XElement element, string attribute) =>
        double.TryParse(element.Attribute(attribute)?.Value, NumberStyles.Float, CultureInfo.InvariantCulture, out var n) && double.IsFinite(n) ? n : 0;
}
