using GuitarLab.Mobile;
using System.Text.Json.Nodes;
using System.IO.Compression;
using System.Security.Cryptography;

var temp=Directory.CreateTempSubdirectory();
try {
    void Direct(string path,Action<string> action)=>action(path);
    var parent=Directory.CreateDirectory(Path.Combine(temp.FullName,"Cloud")).FullName;
    var library=CloudLibrary.Root(parent,CloudLibrary.NeedsChild(parent));
    CloudLibrary.Prepare(library,Direct);
    var catalog=Path.Combine(library,"library.json");
    if(!library.EndsWith("/GuitarLab")||SongStore.Catalog(catalog).Count!=0||CloudLibrary.NeedsChild(library))throw new Exception("Setup failed");
    File.WriteAllText(catalog,"{\"version\":1,\"songs\":[{}]}");
    CloudLibrary.Prepare(library,Direct);
    if(SongStore.Catalog(catalog).Count!=1)throw new Exception("Overwrote catalog");
    var source=Directory.CreateDirectory(Path.Combine(library,"New song"));
    File.WriteAllText(Path.Combine(source.FullName,"track.mp3"),"");
    for(int index=0;index<2;index++){
        var packet=new JsonObject {["writer"]=Guid.NewGuid().ToString("N"),["rows"]=new JsonObject {["score"]=index}};
        if(CloudLibrary.Exchange(library,packet,Direct,Direct).Count!=index)throw new Exception("Missing device");
        if(CloudLibrary.Exchange(library,packet,Direct,Direct).Count!=index+1)throw new Exception("Lost device");
    }
    if(!FolderImport.Folders(library).SequenceEqual(new[]{"./New song"}))throw new Exception("Wrong import folder");
    var other=Directory.CreateDirectory(Path.Combine(parent,"Other")).FullName;
    File.WriteAllText(Path.Combine(other,".library.json.icloud"),"");
    CloudLibrary.Prepare(other,Direct);
    if(File.Exists(Path.Combine(other,"library.json")))throw new Exception("Overwrote cloud placeholder");
    Console.WriteLine("Passed setup, reuse, imports, cloud placeholder and two device snapshots.");
    var root=Path.Combine(temp.FullName,"cache");
    string Add(SongStore store,string id,string title){
        var file=Path.Combine(temp.FullName,Guid.NewGuid()+".zip");
        using(var archive=ZipFile.Open(file,ZipArchiveMode.Create)){
            using var writer=new StreamWriter(archive.CreateEntry("song.json").Open());
            writer.Write(new JsonObject{["id"]=id,["title"]=title}.ToJsonString());
        }
        var hash=Convert.ToHexStringLower(SHA256.HashData(File.ReadAllBytes(file)));
        store.Import(file,id,hash);
        return hash;
    }
    var legacy=new SongStore(root);
    var ids=Enumerable.Range(0,50).Select(i=>Guid.NewGuid().ToString("N")).ToArray();
    var hashes=ids.Select((id,i)=>Add(legacy,id,"Song "+i)).ToArray();
    var personal=new SongStore(root,SongStore.LibraryKey("/Personal"));
    for(int i=0;i<ids.Length;i++)if(!personal.Reuse(ids[i],hashes[i]))throw new Exception("Missed cache");
    personal.SetVisible(ids);
    var sample=new SongStore(root,SongStore.LibraryKey("/Review"));
    if(sample.List().Count!=0)throw new Exception("Unlinked songs leaked");
    Add(sample,ids[0],"Four Chord Study");
    sample.SetVisible([ids[0]]);
    if((string?)sample.List().Single()!["title"]!="Four Chord Study")throw new Exception("Wrong revision");
    var reopened=new SongStore(root,SongStore.LibraryKey("/Personal/"));
    if(reopened.List().Count!=50||!reopened.Current(ids[0],hashes[0]))throw new Exception("Personal library changed");
    sample.SetVisible([]);
    if(sample.List().Count!=0||legacy.List().Count!=50||!Directory.Exists(sample.Folder(ids[0])))throw new Exception("Data loss");
    Console.WriteLine("Passed legacy reuse, 50 to 1, same ID with different content, offline reopen, empty catalog and retention.");

    // Loose files, private songs and connecting a folder later.
    void Fail(bool bad,string text){if(bad)throw new Exception(text);}
    string Bytes(string path)=>Convert.ToHexStringLower(SHA256.HashData(File.ReadAllBytes(path)));
    var pc=Directory.CreateDirectory(Path.Combine(temp.FullName,"PC","GuitarLab")).FullName;
    foreach(var (name,text) in new[]{("My Song.mp3","mp3"),("my song.TXT","from file"),("My Song-backing.mp3","backing"),
        ("שיר.mp3","hebrew"),("שיר.pdf","pdf"),("No Words.mp3","plain"),("Orphan.txt","unused"),("Sheet only.pdf","pdf"),(".hidden.mp3","no")})
        File.WriteAllText(Path.Combine(pc,name),text);
    CloudLibrary.Prepare(pc,Direct);
    Fail(!File.Exists(Path.Combine(pc,"library.json")),"A prepared folder must become a library");
    var found=FolderImport.Folders(pc);
    Fail(!found.ToHashSet().SetEquals(["*/My Song","*/שיר","*/No Words"]),"Wrong loose songs: "+string.Join(",",found));
    var details=FolderImport.Details(pc,found).ToDictionary(x=>(string)x!["name"]!,x=>((bool)x!["lyrics"]!,(bool)x["pdf"]!));
    Fail(details["*/My Song"]!=(true,false)||details["*/שיר"]!=(false,true)||details["*/No Words"]!=(false,false),"Wrong details");
    string Import(string at,string name,string? words=null)=>FolderImport.Create(at,name,Direct,_=>60,_=>1,Direct,null,words);
    JsonObject Song(string at,string id,string expectedLyrics){
        using var zip=ZipFile.OpenRead(Path.Combine(at,"Songs",id+".zip"));
        using var reader=new StreamReader(zip.GetEntry("song.json")!.Open());
        var song=JsonNode.Parse(reader.ReadToEnd())!.AsObject();
        using var lyrics=new StreamReader(zip.GetEntry("lyrics.txt")!.Open());
        Fail(lyrics.ReadToEnd()!=expectedLyrics,"Lyrics missing or changed");
        Fail(!string.IsNullOrEmpty((string?)song["notes"]),"Imported lyrics leaked into practice notes");
        return song;
    }
    var paired=Song(pc,Import(pc,"*/My Song"),"from file");
    Fail((string?)paired["backingFile"]!="backing.mp3"||(string?)paired["title"]!="My Song","Files not paired");
    Song(pc,Import(pc,"*/No Words","typed"),"typed");
    foreach(var bad in new[]{"*/My Song","*/../PC","*/Orphan","../x"}){
        try{Import(pc,bad);}catch(IOException){continue;}
        throw new Exception("Accepted "+bad);
    }
    try {
        FolderImport.Create(pc,"*/My Song",Direct,_=>60,_=>1,Direct,copyTitle:"My Song (2)");
        throw new Exception("Free accepted a third personal song");
    } catch(IOException ex) when(ex.Message.Contains("two personal songs")) {}
    var second=Song(pc,FolderImport.Create(pc,"*/My Song",Direct,_=>60,_=>1,Direct,copyTitle:"My Song (2)",pro:true),"from file");
    Fail((string?)second["title"]!="My Song (2)"||
        (string?)second["id"]==(string?)paired["id"],"Copy must keep its own title and identity");
    Console.WriteLine("Passed loose pairing, Hebrew names, typed lyrics and refused duplicates.");

    var phone=Path.Combine(temp.FullName,"Phone");
    CloudLibrary.Prepare(phone,Direct);
    Fail(CloudLibrary.PhoneSongs(phone).Length!=0||CloudLibrary.PhoneSongs(Path.Combine(temp.FullName,"none")).Length!=0,"Unexpected private songs");
    string Record(string name){var f=Path.Combine(temp.FullName,name+".bin");File.WriteAllText(f,name);return f;}
    string AddTo(string at,string title,string audio,string words,bool pro=true)=>FolderImport.Add(at,title,[("song.mp3",Record(audio))],Direct,_=>60,_=>1,Direct,null,words,pro);
    const string pasted="First line\nשלום עולם";
    var one=AddTo(phone,"One","audio-one",pasted,false);
    Song(phone,one,pasted);
    var two=AddTo(phone,"Two","audio-two","second",false);
    try{
        AddTo(phone,"Both","audio-both","phone words",false);
        throw new Exception("Free accepted a third song on the phone");
    }catch(IOException ex) when(ex.Message.Contains("two personal songs")){}
    Fail(CloudLibrary.PhoneSongs(phone).Length!=2,"Rejected import changed the library");
    var both=AddTo(phone,"Both","audio-both","phone words");
    var same=AddTo(phone,"My Song","another recording","other");
    var cloud=Path.Combine(temp.FullName,"Shared","GuitarLab");
    CloudLibrary.Prepare(cloud,Direct);
    Fail(AddTo(cloud,"Both","audio-both","cloud words")!=both,"IDs must match across devices");
    AddTo(cloud,"My Song","original recording","original");
    var sharedHash=Bytes(Path.Combine(cloud,"Songs",both+".zip"));
    var doc=SongStore.Read(Path.Combine(cloud,"library.json"));
    doc["removed"]=new JsonObject{[one]="2020-01-01T00:00:00Z"};
    File.WriteAllText(Path.Combine(cloud,"library.json"),doc.ToJsonString());
    // A failed catalog write must leave both libraries intact.
    var before=File.ReadAllText(Path.Combine(cloud,"library.json"));
    Fail(CloudLibrary.Adopt(phone,cloud,Direct,(_,_)=>throw new IOException("offline")).Length!=0,"Claimed a failed copy");
    Fail(File.ReadAllText(Path.Combine(cloud,"library.json"))!=before||CloudLibrary.PhoneSongs(phone).Length!=4||
        Directory.GetFiles(Path.Combine(cloud,"Songs")).Length!=2,"Failed copy changed files");
    // One damaged private package must not block or replace the others.
    var broken=Path.Combine(phone,"Songs",two+".zip");
    var good=File.ReadAllBytes(broken);
    File.WriteAllText(broken,"damaged");
    var moved=CloudLibrary.Adopt(phone,cloud,Direct,Direct);
    Fail(!moved.ToHashSet().SetEquals([one,both,same]),"Wrong copied songs");
    File.WriteAllBytes(broken,good);
    moved=CloudLibrary.Adopt(phone,cloud,Direct,Direct); // Retry before release, as after a crash.
    Fail(!moved.ToHashSet().SetEquals([one,two,both,same]),"Retry missed a song");
    var final=SongStore.Catalog(Path.Combine(cloud,"library.json"));
    Fail(final.Count!=5||final.Select(x=>(string)x!["id"]!).Distinct().Count()!=5,"Lost or duplicated songs");
    foreach(var row in final)Fail(Bytes(Path.Combine(cloud,"Songs",(string)row!["id"]!+".zip"))!=(string)row["sha256"]!,"Catalog hash mismatch");
    Fail(Bytes(Path.Combine(cloud,"Songs",both+".zip"))!=sharedHash,"Shared revision replaced");
    Fail(!Directory.GetFiles(Path.Combine(cloud,"Recovery")).Any(f=>Path.GetFileName(f).StartsWith(both)),"Differing version not kept");
    Fail(SongStore.Read(Path.Combine(cloud,"library.json"))["removed"]![one]!=null,"Old removal would delete the song");
    Fail(Directory.GetFiles(Path.Combine(cloud,"Songs"),".import-*").Length!=0,"Leftover copy");
    CloudLibrary.Release(phone,moved);
    Fail(CloudLibrary.PhoneSongs(phone).Length!=0||Directory.GetFiles(Path.Combine(phone,"Songs")).Length!=0||
        CloudLibrary.Adopt(phone,cloud,Direct,Direct).Length!=0,"Private copies not released");
    AddTo(phone,"One","audio-three","again");
    Fail(CloudLibrary.PhoneSongs(phone).Length!=1,"Private library unusable after release");
    var edits=Path.Combine(temp.FullName,"edits");
    var from=Directory.CreateDirectory(Path.Combine(edits,"RiffEdits","a",one)).FullName;
    File.WriteAllText(Path.Combine(from,"riff.json"),"riff");
    CloudLibrary.MoveEdits(edits,"a","b",one);
    Fail(File.ReadAllText(Path.Combine(edits,"RiffEdits","b",one,"riff.json"))!="riff"||Directory.Exists(from),"Riff edit lost");
    Console.WriteLine("Passed private songs, failed and repeated copies, conflicts, removals and unsent edits.");
} finally {temp.Delete(true);}
