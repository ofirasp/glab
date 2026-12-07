using System.Globalization;
using System.Text.RegularExpressions;
using System.Xml.Linq;
// Editable draft only: tab glyphs supply frets; horizontal spacing estimates beats.
public static class TabPdfDraft
{
    public sealed record Note(double Beat,int String,int Fret,double Length,string Technique="",double X=0,double Y=0,double Width=0,double Height=0);
    public static List<Note> Read(string bbox,byte[] pgm,int beatsPerBar,int barOffset=0)
    {
        int cursor=0;
        string Token(){while(cursor<pgm.Length){if(pgm[cursor]=='#'){while(cursor<pgm.Length&&pgm[cursor]!='\n')cursor++;}else if(char.IsWhiteSpace((char)pgm[cursor]))cursor++;else break;}int start=cursor;while(cursor<pgm.Length&&!char.IsWhiteSpace((char)pgm[cursor]))cursor++;return System.Text.Encoding.ASCII.GetString(pgm,start,cursor-start);}
        if(Token()!="P5")return [];
        if(!int.TryParse(Token(),out int width)||!int.TryParse(Token(),out int height)||width<50||height<50||width>4000||height>6000||Token()!="255")return [];
        if(cursor<pgm.Length&&pgm[cursor]=='\r')cursor++;if(cursor<pgm.Length&&pgm[cursor]=='\n')cursor++;else if(cursor<pgm.Length&&char.IsWhiteSpace((char)pgm[cursor]))cursor++;
        int offset=cursor;if(pgm.Length-offset<width*height)return [];
        bool Dark(int x,int y)=>pgm[offset+y*width+x]<110;
        // Staff rules may be light gray even when the printed numbers are dark.
        bool StaffInk(int x,int y)=>pgm[offset+y*width+x]<210;
        var lines=new List<int>();
        for(int y=0;y<height;y++){int dark=0;for(int x=0;x<width;x++)if(StaffInk(x,y))dark++;if(dark>width*.35){if(lines.Count>0&&y-lines[^1]<3)lines[^1]=y;else lines.Add(y);}}
        using var reader=System.Xml.XmlReader.Create(new StringReader(bbox),new System.Xml.XmlReaderSettings{DtdProcessing=System.Xml.DtdProcessing.Ignore,XmlResolver=null,MaxCharactersInDocument=24*1024*1024});
        var page=XDocument.Load(reader).Descendants().FirstOrDefault(e=>e.Name.LocalName=="page");if(page is null)return [];
        double Num(XElement e,string key)=>double.TryParse(e.Attribute(key)?.Value,NumberStyles.Float,CultureInfo.InvariantCulture,out var value)?value:0;
        double pw=Num(page,"width"),ph=Num(page,"height");if(pw<=0||ph<=0)return [];
        var words=page.Descendants().Where(e=>e.Name.LocalName=="word").ToArray();var result=new List<Note>();double beat=barOffset*beatsPerBar;
        for(int i=0;i+5<lines.Count;i++){
            var staff=lines.Skip(i).Take(6).ToArray();double spacing=(staff[5]-staff[0])/5.0;
            // A tightly cropped bar can fill the page; use the six-line geometry, not a pixel-size ceiling.
            if(spacing<4||Enumerable.Range(1,5).Any(k=>Math.Abs(staff[k]-staff[k-1]-spacing)>Math.Max(2,spacing*.18)))continue;
            i+=5;int left=0,right=width-1;
            while(left<width&&!StaffInk(left,staff[2]))left++;while(right>left&&!StaffInk(right,staff[2]))right--;
            // Treat each vertical stroke as one bar, even when an enlarged crop
            // makes it several pixels wide. A crop edge is not an extra measure.
            var strokes=new List<int>();int strokeStart=-1;
            for(int x=left;x<=right;x++){
                int dark=0;for(int y=staff[0];y<=staff[5];y++)if(Dark(x,y))dark++;
                bool vertical=dark>=(staff[5]-staff[0]+1)*.85;
                if(vertical&&strokeStart<0)strokeStart=x;
                if(strokeStart>=0&&(!vertical||x==right)){strokes.Add((strokeStart+(vertical?x:x-1))/2);strokeStart=-1;}
            }
            var bars=new List<int>();
            if(strokes.Count==0||strokes[0]-left>spacing*1.25)bars.Add(left);
            foreach(int stroke in strokes)if(bars.Count==0||stroke-bars[^1]>Math.Max(4,spacing*.1))bars.Add(stroke);
            if(bars.Count==0||right-bars[^1]>Math.Max(12,spacing*.2))bars.Add(right);if(bars.Count<2)continue;
            var staffNotes=new List<(Note Note,double X)>();
            foreach(var word in words){
                double y=(Num(word,"yMin")+Num(word,"yMax"))/2*height/ph;
                if(y<staff[0]-spacing*.55||y>staff[5]+spacing*.55)continue;
                int str=Enumerable.Range(0,6).MinBy(k=>Math.Abs(staff[k]-y))+1;
                if(Math.Abs(staff[str-1]-y)>spacing*.65)continue;
                string text=word.Value;
                foreach(Match m in Regex.Matches(text,@"(?<!\d)(?:[0-9]|1[0-9]|2[0-4]|[xX])(?!\d)")){
                    double x=(Num(word,"xMin")+(Num(word,"xMax")-Num(word,"xMin"))*(m.Index+m.Length/2.0)/Math.Max(1,text.Length))*width/pw;
                    int bar=bars.FindLastIndex(b=>b<=x);if(bar<0||bar>=bars.Count-1)continue;
                    double local=Math.Clamp((x-bars[bar])/(bars[bar+1]-bars[bar])*beatsPerBar,0,beatsPerBar-.25);
                    double at=beat+bar*beatsPerBar+Math.Round(local*4)/4;
                    bool mute=m.Value.Equals("x",StringComparison.OrdinalIgnoreCase);
                    double leftX=(Num(word,"xMin")+(Num(word,"xMax")-Num(word,"xMin"))*m.Index/Math.Max(1,text.Length))/pw;
                    double noteWidth=(Num(word,"xMax")-Num(word,"xMin"))*m.Length/Math.Max(1,text.Length)/pw;
                    staffNotes.Add((new(at,str,mute?0:int.Parse(m.Value),.5,mute?"mute":"",leftX,Num(word,"yMin")/ph,noteWidth,(Num(word,"yMax")-Num(word,"yMin"))/ph),x));
                }
            }
            double previousBeat=double.NegativeInfinity,previousX=double.NegativeInfinity;var placed=new List<Note>();
            foreach(var column in staffNotes.OrderBy(n=>n.X)){
                double at=column.Note.Beat;
                // Printed simultaneous notes share a column. Nearby but distinct
                // columns must not collapse into a false chord after beat rounding.
                if(Math.Abs(column.X-previousX)<=2.5)at=previousBeat;
                else if(at<=previousBeat)at=previousBeat+.125;
                placed.Add(column.Note with {Beat=at});previousBeat=at;previousX=column.X;
            }
            var times=placed.Select(n=>n.Beat).Distinct().Order().ToArray();
            result.AddRange(placed.DistinctBy(n=>(n.Beat,n.String,n.Fret)).Select(n=>n with {Length=times.FirstOrDefault(t=>t>n.Beat,n.Beat+.5)-n.Beat}));beat+=(bars.Count-1)*beatsPerBar;
        }
        return result.OrderBy(n=>n.Beat).ThenBy(n=>n.String).Take(3000).ToList();
    }
}
