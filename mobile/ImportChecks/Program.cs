using System.Runtime.InteropServices;
using GuitarLab.Mobile;
var root=args[0];
var store=new SongStore(Path.Combine(root,"cache"));
var path=Path.Combine(root,"library.json");
NativeLibrary.SetDllImportResolver(typeof(Program).Assembly,(name,asm,path)=>name=="processor" ? NativeLibrary.Load(Path.Combine(root,"processor.dylib")) : IntPtr.Zero);
[DllImport("processor")]
static extern int GLAnalyze(string path);
void Load(int count) {
    var items=SongStore.Catalog(path);
    if(items.Count!=count) throw new Exception("Catalog lost rows");
    foreach(var row in items) {
        var id=(string)row!["id"]!;
        store.Import(Path.Combine(root,"Songs",id+".zip"),id,(string)row["sha256"]!);
        var folder=store.Folder(id);
        var song=SongStore.Read(Path.Combine(folder,"song.json"));
        var changes=song["chordAnalysis"]!["changes"]!.AsArray();
        if(song["cues"]!.AsArray().Count==0 || song["simpleCues"]!.AsArray().Count==0)throw new Exception("Missing sheet cues");
        if((string?)song["title"]=="Test"){
            Console.WriteLine(changes.ToJsonString());
            if((string?)song["sheetPositions"]![1]!["chords"]![0]!["name"]!="Am" ||
                (int)song["cues"]![1]!["page"]! != 2 ||
                (double)song["cues"]![1]!["time"]! != (double)song["timedLyrics"]![1]!["time"]! ||
                (string?)changes[0]!["name"]!="C" || (string?)changes.Last()!["name"]!="Am" ||
                (double)changes.Last()!["time"]! is <2.5 or >3.6 ||
                song["timedLyrics"]!.AsArray().Count!=2 || (double)song["timedLyrics"]![1]!["time"]!<=0 ||
                (string?)song["backingFile"]!="backing.m4a")throw new Exception("Generated song incorrect");
            continue;
        }
        if((string?)song["timedLyrics"]![0]!["text"]!="שלום" || (string?)song["notes"]!="שלום" || !File.Exists(Path.Combine(folder,"simple.pdf")) ||
            (int?)song["pages"]!=1 || (string?)song["backingFile"]!="backing.mp3")
            throw new Exception("Metadata or attachments missing");
    }
}
void Create(string name)=>FolderImport.Create(root,name,(p,f)=>f(p),p=>6,p=>1,(p,f)=>f(p),dir=>{if(GLAnalyze(dir)!=0)throw new Exception("Processing failed");});
Load(1);
Create("Test");
Load(2);
foreach(var name in new[]{"Test","../","Bad","גיטרה"}) {
    var snapshot=File.ReadAllText(path);
    try {Create(name);throw new Exception("Accepted "+name);}
    catch(IOException) {}
    if(File.ReadAllText(path)!=snapshot)throw new Exception("Unexpected write");
}
Console.WriteLine("Both publishers verified in mobile cache");
var row=SongStore.Catalog(path).Single(x=>(string?)x!["title"]=="Test")!;
var sid=(string)row["id"]!;
var hash=(string)row["sha256"]!;
void Manage(string revision,bool remove)=>FolderImport.Manage(root,sid,revision,remove,(p,f)=>f(p),(p,f)=>f(p),
    dir=>{if(GLAnalyze(dir)!=0)throw new Exception("Reprocessing failed");});
Manage(hash,false);
Load(2);
var current=(string)SongStore.Catalog(path).Single(x=>(string?)x!["id"]==sid)!["sha256"]!;
if(current==hash)throw new Exception("No revision published");
try {Manage(hash,true);throw new Exception("Stale removal accepted");} catch(IOException){}
Manage(current,true);
store.Forget(sid);
if(store.List().Count!=1 || SongStore.Read(path)["pendingPiRemoval"]![sid]==null || SongStore.Read(path)["removed"]![sid]==null)throw new Exception("Removal did not propagate");
Load(1);
Create("Test");
Load(2);
if(SongStore.Read(path)["pendingPiRemoval"]![sid]!=null || SongStore.Read(path)["removed"]![sid]!=null)throw new Exception("Tombstone survived");
Console.WriteLine("Mobile reprocess, stale removal, removal and reimport passed");
