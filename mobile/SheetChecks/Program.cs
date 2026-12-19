using GuitarLab.Mobile;
using System.Runtime.InteropServices;
using System.Text.Json.Nodes;
using System.IO.Compression;
NativeLibrary.SetDllImportResolver(typeof(AutoSheet).Assembly,(n,a,s)=>n=="__Internal"?NativeLibrary.Load(args[0]):IntPtr.Zero);
var root=Directory.CreateTempSubdirectory().FullName;
Console.WriteLine(root);
var work=Directory.CreateDirectory(Path.Combine(root,"scratch")).FullName;
var import=Directory.CreateDirectory(Path.Combine(root,"Import","בדיקה")).FullName;
File.WriteAllText(Path.Combine(root,"library.json"),"""{"version":1,"songs":[]}""");
File.WriteAllBytes(Path.Combine(import,"song.mp3"),[1,2]);
string[] lines=["שלום עולם","שיר חדש"];
List<double[]> times=[[3,4,5],[7,8,9]];
var timed=new JsonArray{new JsonObject{["text"]=lines[0],["time"]=3.0},new JsonObject{["text"]=lines[1],["time"]=7.0}};
if(args.Length>1){
    var dir=args[1];
    lines=File.ReadAllLines(Path.Combine(dir,"lyrics.txt")).Where(x=>x.Trim().Length>0).ToArray();
    times.Clear();
    timed=LyricAlignment.Align(lines,File.ReadAllBytes(Path.Combine(dir,"full.out")),true,File.ReadAllBytes(Path.Combine(dir,"v.raw")),times);
}
File.WriteAllLines(Path.Combine(import,"lyrics.txt"),lines);
void Access(string p,Action<string> f)=>f(p);
var changes=new JsonArray();
for(int i=0;i<115;i++)changes.Add(new JsonObject{["time"]=i*2.2,["name"]=new[]{"Am","C","G/B","F#m7"}[i%4]});
if(args.Length>2)changes=JsonNode.Parse(File.ReadAllText(args[2]))!.AsArray();
void Generate(string dir){
    var path=Path.Combine(dir,"song.json");
    var song=SongStore.Read(path);
    song["chordAnalysis"]=new JsonObject{["changes"]=changes.DeepClone()};
    song["timedLyrics"]=timed.DeepClone();
    AutoSheet.Create(song,dir,work,times);
    var hits=song["sheetPositions"]!.AsArray().SelectMany(p=>p!["chords"]!.AsArray()).ToArray();
    if((bool?)song["blueChords"]!=true)throw new Exception("Missing blue chord metadata");
    var sameRow=hits.Zip(hits.Skip(1)).Where(pair=>
        (double)pair.First!["y"]! == (double)pair.Second!["y"]!).ToArray();
    if(!hits.Select(h=>(string)h!["name"]!).SequenceEqual(changes.Select(c=>(string)c!["name"]!)) ||
        sameRow.Length==0 || sameRow.Any(pair=>(double)pair.First!["x"]! <= (double)pair.Second!["x"]!))throw new Exception("Order");
    File.WriteAllText(path,song.ToJsonString());
}
FolderImport.Create(root,"בדיקה",Access,_=>257,_=>1,Access,Generate);
var row=SongStore.Catalog(Path.Combine(root,"library.json")).Single()!;
var id=(string)row["id"]!;
FolderImport.Manage(root,id,(string)row["sha256"]!,false,Access,Access,Generate);
ZipFile.ExtractToDirectory(Path.Combine(root,"Songs",id+".zip"),root);
var meta=SongStore.Read(Path.Combine(root,"song.json"));
Console.WriteLine($"pages {meta["pages"]}, cues {meta["cues"]!.AsArray().Count}");
if(Directory.GetFiles(root,"*.pdf").Length!=1 || SongStore.Catalog(Path.Combine(root,"library.json")).Count!=1)throw new Exception();
File.WriteAllText(Path.Combine(root,"original.pdf"),"unchanged");
AutoSheet.Create(new JsonObject{["pdfFile"]="original.pdf"},root,work,[]);
if(File.ReadAllText(Path.Combine(root,"original.pdf"))!="unchanged")throw new Exception();
var plain=Directory.CreateDirectory(Path.Combine(root,"instrumental")).FullName;
var audioOnly=new JsonObject{["title"]="Study",["chordAnalysis"]=meta["chordAnalysis"]!.DeepClone()};
AutoSheet.Create(audioOnly,plain,work,[]);
if(!File.Exists(Path.Combine(plain,"chords.pdf")))throw new Exception();
