using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;

// ASCII tab columns describe spacing, not exact musical durations.
public static class TextTabDraft
{
    public sealed record Note(double Beat,int String,int Fret,double Length,string Technique,int Page,double X,double Y,double Width,double Height);
    public sealed record Document(List<Note> Notes,byte[] Pdf,int Pages);
    // The structured notes retain exact durations. ASCII spacing is an editable
    // representation; only accepting changed text estimates timing from columns.
    public static string Write(IEnumerable<Note> source,int meter)
    {
        var notes=source.OrderBy(n=>n.Beat).ThenBy(n=>n.String).ToArray();if(notes.Length==0)return "";
        var output=new StringBuilder();var lines=Enumerable.Range(0,6).Select(_=>new StringBuilder()).ToArray();
        void Flush(){if(lines[0].Length==0)return;if(output.Length>0)output.AppendLine();for(int row=0;row<6;row++){output.Append(row==0?'e':"EBGDAE"[row]).Append('|').Append(lines[row]).AppendLine();lines[row].Clear();}}
        int bars=(int)Math.Floor(notes.Max(n=>n.Beat)/meter)+1;
        for(int bar=0;bar<bars;bar++){
            var events=notes.Where(n=>(int)Math.Floor(n.Beat/meter)==bar).ToArray();
            var columns=new Dictionary<double,int>();int last=-4;
            foreach(double beat in events.Select(n=>n.Beat).Distinct()){int col=Math.Max(last+4,(int)Math.Round((beat-bar*meter)*8));columns[beat]=col;last=col;}
            int width=Math.Max(meter*8,last+5);if(width>235)throw new ArgumentException("This riff is too dense for a text tab. Split it into shorter parts.");
            if(lines[0].Length+width+1>240)Flush();
            for(int row=0;row<6;row++){
                var body=Enumerable.Repeat('-',width).ToArray();
                foreach(var note in events.Where(n=>n.String==row+1)){
                    string mark=note.Technique switch {"hammer"=>"h","pull"=>"p","slide"=>"/",_=>""};
                    string token=mark+(note.Technique=="mute"?"x":note.Fret.ToString(CultureInfo.InvariantCulture))+(note.Technique=="bend"?"b":"");
                    for(int i=0;i<token.Length;i++)body[columns[note.Beat]+i]=token[i];
                }
                lines[row].Append(body).Append('|');
            }
        }
        Flush();if(output.Length>50000)throw new ArgumentException("This riff is too long for one text tab. Split it into shorter parts.");return output.ToString().TrimEnd();
    }
    public static Document Read(string text,int meter)
    {
        if(string.IsNullOrWhiteSpace(text)||text.Length>50000)throw new ArgumentException("Paste up to 50,000 characters of six-string guitar tab.");
        var rows=text.Replace("\r","").Split('\n').Select(s=>s.Replace("\t","    ").Trim()).Where(s=>s.Length>0&&!s.StartsWith("```",StringComparison.Ordinal)).ToArray();
        if(rows.Length==0||rows.Length%6!=0||rows.Length>600)throw new ArgumentException("Use six lines per tab: e, B, G, D, A, E, with up to 100 groups.");
        var all=new List<Note>();var streams=new List<string>();double baseBeat=0;
        for(int group=0;group<rows.Length/6;group++){
            var bodies=new string[6];
            for(int row=0;row<6;row++){
                var match=Regex.Match(rows[group*6+row],@"^([eEbBgGdDaA])\s*\|(.*)$");
                if(!match.Success||char.ToUpperInvariant(match.Groups[1].Value[0])!="EBGDAE"[row])throw new ArgumentException("Keep the strings in order: high e, B, G, D, A, low E.");
                string body=match.Groups[2].Value.TrimEnd();if(body.EndsWith("|\\",StringComparison.Ordinal))body=body[..^1];
                if(body.Length>240||Regex.IsMatch(body,@"[^0-9xXhHpPbBrR/\\~\-\s|().^v]"))throw new ArgumentException("Use tab dashes, bar lines, frets 0–24 and h/p/b/slide marks; keep each line within 240 columns.");
                bodies[row]=body;
            }
            int columns=bodies.Max(b=>b.TrimEnd('|').Length);if(columns<1)throw new ArgumentException("This tab has no notes.");
            var bars=new List<int>{0};for(int col=1;col<bodies[0].TrimEnd('|').Length;col++)if(bodies[0][col]=='|')bars.Add(col);
            bars.Add(columns);double cell=880.0/columns,font=Math.Min(22,cell*1.5);
            var draw=new StringBuilder("1 1 1 rg 0 0 1000 300 re f\n0.18 0.20 0.24 RG 0.7 w\n");
            for(int row=0;row<6;row++){
                double y=220-row*28;draw.Append($"70 {F(y)} m {F(70+columns*cell)} {F(y)} l S\n");
                DrawText(draw,row==0?"e":"EBGDAE"[row].ToString(),35,y-5,16);
            }
            foreach(int col in bars){double x=70+col*cell;draw.Append($"{F(x)} 80 m {F(x)} 220 l S\n");}
            for(int row=0;row<6;row++){
                string body=bodies[row];double y=220-row*28;
                foreach(Match token in Regex.Matches(body,@"\d+|[xXhHpPbBrR/\\~]")){
                    string value=token.Value;double x=70+token.Index*cell;
                    draw.Append($"1 1 1 rg {F(x-1)} {F(y-font*.5)} {F(value.Length*font*.6+2)} {F(font)} re f\n");DrawText(draw,value,x,y-font*.3,font);
                    bool muted=value is "x" or "X";if(!muted&&!char.IsDigit(value[0]))continue;
                    if(value.Length>2)throw new ArgumentException("Choose fret numbers from 0 to 24.");
                    int fret=muted?0:int.Parse(value,CultureInfo.InvariantCulture);if(fret>24)throw new ArgumentException("Choose fret numbers from 0 to 24.");
                    char prior=token.Index>0?char.ToLowerInvariant(body[token.Index-1]):' ';
                    if(prior is 'b' or 'r')continue; // Bend targets are pitches, not a second picked note.
                    char next=token.Index+value.Length<body.Length?char.ToLowerInvariant(body[token.Index+value.Length]):' ';
                    string technique=muted?"mute":next=='b'?"bend":prior=='h'?"hammer":prior=='p'?"pull":prior is '/' or '\\'?"slide":"";
                    int bar=Math.Max(0,bars.FindLastIndex(b=>b<=token.Index));bar=Math.Min(bar,bars.Count-2);
                    double beat=baseBeat+bar*meter+(token.Index-bars[bar])*(double)meter/(bars[bar+1]-bars[bar]);
                    all.Add(new(beat,row+1,fret,.25,technique,group+1,(x-2)/1000,(300-y-font*.55)/300,(value.Length*font*.6+4)/1000,(font+4)/300));
                }
            }
            streams.Add(draw.ToString());baseBeat+=(bars.Count-1)*meter;
        }
        if(all.Count==0||all.Count>3000)throw new ArgumentException("Paste a tab with 1–3,000 playable notes.");
        double origin=all.Min(n=>n.Beat);var beats=all.Select(n=>n.Beat).Distinct().Order().Append(baseBeat).ToArray();
        all=all.Select(n=>n with {Beat=n.Beat-origin,Length=Math.Clamp(beats.First(b=>b>n.Beat)-n.Beat,.125,64)}).OrderBy(n=>n.Beat).ThenBy(n=>n.String).ToList();
        return new(all,MakePdf(streams),streams.Count);
    }
    static string F(double n)=>n.ToString("0.####",CultureInfo.InvariantCulture);
    static void DrawText(StringBuilder output,string value,double x,double y,double size)=>output.Append($"0.12 0.14 0.17 rg BT /F1 {F(size)} Tf {F(x)} {F(y)} Td ({value.Replace("\\","\\\\").Replace("(","\\(").Replace(")","\\)")}) Tj ET\n");
    static byte[] MakePdf(List<string> streams)
    {
        var objects=new List<string>{"<< /Type /Catalog /Pages 2 0 R >>","", "<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>"};var kids=new List<string>();
        foreach(string stream in streams){int page=objects.Count+1,content=page+1;kids.Add(page+" 0 R");objects.Add($"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 1000 300] /Resources << /Font << /F1 3 0 R >> >> /Contents {content} 0 R >>");objects.Add($"<< /Length {Encoding.ASCII.GetByteCount(stream)} >>\nstream\n{stream}endstream");}
        objects[1]=$"<< /Type /Pages /Kids [{string.Join(' ',kids)}] /Count {streams.Count} >>";
        var pdf=new StringBuilder("%PDF-1.4\n");var offsets=new List<int>{0};for(int i=0;i<objects.Count;i++){offsets.Add(pdf.Length);pdf.Append($"{i+1} 0 obj\n{objects[i]}\nendobj\n");}
        int xref=pdf.Length;pdf.Append($"xref\n0 {objects.Count+1}\n0000000000 65535 f \n");foreach(int offset in offsets.Skip(1))pdf.Append(offset.ToString("D10",CultureInfo.InvariantCulture)+" 00000 n \n");pdf.Append($"trailer\n<< /Size {objects.Count+1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n");return Encoding.ASCII.GetBytes(pdf.ToString());
    }
}
