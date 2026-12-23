using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text.Json.Nodes;

namespace GuitarLab.Mobile;

static partial class AutoSheet
{
#if !ANDROID
    [DllImport("__Internal")] static extern double GLTextWidth(string text,double size,int bold);
    [DllImport("__Internal")] static extern int GLWriteSheet(string plan,string path);

#endif
    public static bool NeedsSheet(JsonObject song) =>
        string.IsNullOrWhiteSpace((string?)song["pdfFile"]) ||
        ((string?)song["pdfKind"]=="auto" && (string?)song["mobileSheet"]=="v1");

    record Chord(double Time,string Name);
    record Cell(string Word,double Time,List<Chord> Chords);
    const double Left=36,Right=559,Width=Right-Left;

    public static void Create(JsonObject song,string folder,string work,List<double[]> wordTimes)
    {
        if(!NeedsSheet(song))return;
        var changes=song["chordAnalysis"]?["changes"] as JsonArray ?? [];
        var chords=changes.Where(c=>!string.IsNullOrWhiteSpace((string?)c?["name"]))
            .Select(c=>new Chord((double)c!["time"]!,(string)c["name"]!)).OrderBy(c=>c.Time).ToArray();
        var lyrics=song["timedLyrics"] as JsonArray ?? [];
        var title=(string?)song["title"]??"Song";
        var raw=new[]{"lyrics.txt","supplied-lyrics.txt"}.Select(n=>Path.Combine(folder,n)).FirstOrDefault(File.Exists);
        var lines=lyrics.Count>0 ? lyrics.Select(l=>(string)l!["text"]!).ToArray() :
            raw==null ? [] : File.ReadAllLines(raw).Where(l=>!string.IsNullOrWhiteSpace(l)).ToArray();
        bool rtl=title.Any(c=>c is >= 'א' and <= 'ת') || LyricAlignment.IsHebrew(lines);
        var plan=new JsonArray();
        var positions=new JsonArray();
        var cues=new JsonArray();
        JsonArray page=null!,hits=null!;
        double y=0;

        void Draw(string text,double x,double baseline,double size,bool bold,double width,bool chord=false) =>
            page.Add(new JsonObject{["text"]=text,["x"]=x,["baseline"]=baseline,
                ["size"]=size,["chord"]=chord,["bold"]=bold,["width"]=width});
        void NewPage(){
            if(plan.Count>=100)throw new InvalidDataException("Chord sheet exceeds 100 pages.");
            page=[];hits=[];plan.Add(page);
            positions.Add(new JsonObject{["number"]=plan.Count,["rightToLeft"]=rtl,["chords"]=hits});
            var w=Math.Min(Width,GLTextWidth(title,22,1));
            Draw(title,(595-w)/2,49,22,true,Width);
            Draw($"Auto PDF  ·  {plan.Count}",Left,819,11,false,Width);
            y=85;
        }
        NewPage();
        void Row(IEnumerable<Cell> cells,bool passage){
            double used=0;
            var height=passage?36:58;
            foreach(var cell in cells){
                double label=Math.Min(Width,GLTextWidth(cell.Word,18,0));
                for(int j=0;j<Math.Max(1,cell.Chords.Count);j++){
                    var chord=j<cell.Chords.Count?cell.Chords[j]:null;
                    var cw=chord==null?0:Math.Min(Width,GLTextWidth(chord.Name,17,1));
                    double w=Math.Max(j==0?label:0,cw);
                    if(passage)w=Math.Max(65,w);
                    if(used+w>Width){y+=height;used=0;}
                    if(y+height>810){NewPage();used=0;}
                    double x=rtl?Right-used:Left+used;
                    if(j==0 && label>0)Draw(cell.Word,rtl?x-label:x,y+23,18,false,label);
                    if(chord!=null){
                        var xx=rtl?x-cw:x;
                        Draw(chord.Name,xx,y,17,true,cw,true);
                        hits.Add(new JsonObject{["name"]=chord.Name,["x"]=xx/595,["y"]=(y-16)/842,
                            ["width"]=cw/595,["height"]=21.0/842});
                    }
                    if(chord!=null || j==0 && lyrics.Count>0)
                        cues.Add(new JsonObject{["time"]=chord?.Time??cell.Time,["page"]=plan.Count,["position"]=(y-16)/842});
                    used+=w+10;
                }
            }
            if(used>0)y+=height;
        }
        int cursor=0;
        void Passage(double before){
            int first=cursor;
            while(cursor<chords.Length && chords[cursor].Time<before)cursor++;
            if(cursor>first)Row(chords[first..cursor].Select(c=>new Cell("",c.Time,[c])),true);
        }
        if(lyrics.Count==0)Passage(double.PositiveInfinity);
        for(int i=0;i<lines.Length;i++){
            var words=lines[i].Split((char[]?)null,StringSplitOptions.RemoveEmptyEntries);
            if(words.Length==0)continue;
            double start=lyrics.Count==0?0:(double)lyrics[i]!["time"]!;
            var timing=i<wordTimes.Count?wordTimes[i]:null;
            double next=i+1<lyrics.Count?(double)lyrics[i+1]!["time"]!:double.PositiveInfinity;
            double end=Math.Min(next,timing?[^1]??(start+Math.Clamp(words.Length*.55,1,6)));
            Passage(start-1);
            var cells=words.Select((w,k)=>new Cell(w,timing?.Length==words.Length+1?
                timing[k]:start+(end-start)*k/words.Length,[])).ToArray();
            int index=0;
            while(cursor<chords.Length && chords[cursor].Time<Math.Min(next-.5,end+.35)){
                var chord=chords[cursor++];
                while(index+1<cells.Length && chord.Time>(cells[index].Time+cells[index+1].Time)/2)index++;
                cells[index].Chords.Add(chord);
            }
            Row(cells,false);
        }
        Passage(double.PositiveInfinity);
        foreach(var p in positions)
            foreach(var hit in p!["chords"]!.AsArray()){
                hit!["y"]=((int)p["number"]!-1+(double)hit["y"]!)/plan.Count;
                hit["height"]=(double)hit["height"]!/plan.Count;
            }
        var layout=Path.Combine(work,"sheet.json");
        var draft=Path.Combine(work,"draft.pdf");
        File.WriteAllText(layout,plan.ToJsonString());
        if(GLWriteSheet(layout,draft)!=0)throw new IOException("Could not create the chord sheet.");
        string name=(string?)song["mobileSheet"]=="v1" && (string?)song["pdfFile"]=="auto.pdf"?"auto.pdf":"chords.pdf";
        if(song["pdfFile"]==null && File.Exists(Path.Combine(folder,name)))name="auto.pdf";
        var target=Path.Combine(folder,name);
        File.Copy(draft,target,(string?)song["mobileSheet"]=="v1");
        song["pdfFile"]=name;
        song["pdfKind"]="auto";
        song["mobileSheet"]="v1";
        song["blueChords"]=true;
        song["pages"]=plan.Count;
        song["pdfHash"]=Convert.ToHexStringLower(SHA256.HashData(File.ReadAllBytes(target)));
        song["sheetPositions"]=positions;
        song["cues"]=cues;
    }
}
