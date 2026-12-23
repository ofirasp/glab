using GuitarLab.Mobile;
using System.Text.Json.Nodes;
using System.IO.Compression;

byte[] Scores(bool he,params int[] ids){
    var scores=new float[ids.Length*(he?32:29)];
    for(int i=0;i<ids.Length;i++) scores[i*(he?32:29)+ids[i]]=12;
    var bytes=new byte[scores.Length*4];
    Buffer.BlockCopy(scores,0,bytes,0,bytes.Length);
    return bytes;
}
string[] lyrics=["אָב","ת"];
var data=Scores(true,29,1,2,29,0,29,27,29);
if(!LyricAlignment.IsHebrew(["[Chorus]",..lyrics]) ||
   LyricAlignment.Align(["[פזמון]",..lyrics],data,true).Count!=2 ||
   LyricAlignment.Align(lyrics,data,true,new byte[8*320*2]).Count!=0 ||
   !LyricAlignment.IsHebrew(lyrics) || LyricAlignment.IsHebrew(["English"]) ||
   LyricAlignment.Align(["ET","A"],Scores(false,0,2,3,1,4,0),false).Count!=2 ||
   LyricAlignment.Align(lyrics,new byte[32*4*50],true).Count!=0)
    throw new Exception("Language or confidence regression");
// An Omni alignment must distinguish real word order from random matches.
const string phrase="אבגדה וזחטי כלמנס";
var alpha=LyricAlignment.HebrewLetters;
int width=alpha.Length+1,frames=phrase.Length*5;
var raw=new float[frames*width];
for(int t=0;t<frames;t++){
    int id=t%5==2 ? alpha.IndexOf(phrase[t/5]==' '?'|':phrase[t/5]) : width-1;
    raw[t*width+id]=15;
}
var projected=new byte[raw.Length*4];
Buffer.BlockCopy(raw,0,projected,0,projected.Length);
var audible=Enumerable.Repeat((byte)20,frames*640).ToArray();
var words=new List<double[]>();
if(LyricAlignment.Align([phrase],projected,true,audible,words,alpha).Count!=1 ||
   words.Single().Length!=4 ||
   LyricAlignment.Align(["תתתתת תתתתת תתתתת"],projected,true,audible,null,alpha).Count!=0 ||
   LyricAlignment.Align([phrase],projected,true,new byte[audible.Length],null,alpha).Count!=0)
    throw new Exception("Omnilingual alignment regression");
if(args.Length>=2){
    lyrics=File.ReadAllLines(args[0]).Where(s=>!string.IsNullOrWhiteSpace(s)).ToArray();
    data=File.ReadAllBytes(args[1]);
}
var root=Directory.CreateTempSubdirectory();
try{
    string PathOf(string s)=>Path.Combine(root.FullName,s);
    Directory.CreateDirectory(PathOf("Import/Test"));
    File.WriteAllText(PathOf("library.json"),"""{"version":1,"songs":[]}""");
    File.WriteAllLines(PathOf("Import/Test/lyrics.txt"),lyrics);
    File.WriteAllBytes(PathOf("Import/Test/test.mp3"),[1,2,3]);
    int calls=0;
    void Process(string dir){
        var path=Path.Combine(dir,"song.json");
        var song=SongStore.Read(path);
        if(song["notes"]!=null)throw new Exception("Lyrics unexpectedly populated practice notes");
        var lines=File.ReadAllLines(Path.Combine(dir,"lyrics.txt"));
        var result=LyricAlignment.Align(lines,data,LyricAlignment.IsHebrew(lines),args.Length>2?File.ReadAllBytes(args[2]):null,
            omniAlphabet:args.Length>3 && args[3]=="omni" ? LyricAlignment.HebrewLetters : null);
        if(result.Count!=lyrics.Length)throw new Exception($"Aligned {result.Count}/{lyrics.Length}");
        double last=-1;
        for(int i=0;i<result.Count;i++){
            var time=(double)result[i]!["time"]!;
            if(time<=last || (string?)result[i]!["text"]!=lyrics[i])throw new Exception("Bad timing or text");
            last=time;
        }
        Console.WriteLine($"{result.Count} lines, starts "+string.Join(", ",result.Select(r=>((double)r!["time"]!).ToString("F2"))));
        song["timedLyrics"]=result;
        File.WriteAllText(path,song.ToJsonString());
        calls++;
    }
    void Access(string p,Action<string> f)=>f(p);
    var importedId=FolderImport.Create(root.FullName,"Test",Access,_=>260,_=>1,Access,Process);
    var row=SongStore.Catalog(PathOf("library.json")).Single()!;
    var id=(string)row["id"]!;
    if(id!=importedId)throw new Exception("Imported song ID does not match the catalog");
    FolderImport.Manage(root.FullName,id,(string)row["sha256"]!,false,Access,Access,Process);
    using var zip=ZipFile.OpenRead(PathOf($"Songs/{id}.zip"));
    using var stream=zip.GetEntry("song.json")!.Open();
    if(calls!=2 || SongStore.Catalog(PathOf("library.json")).Count!=1 ||
        JsonNode.Parse(stream)!["timedLyrics"]!.AsArray().Count!=lyrics.Length)throw new Exception("Round trip failed");
}finally{root.Delete(true);}
