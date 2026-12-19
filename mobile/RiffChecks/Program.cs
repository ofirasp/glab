using GuitarLab.Mobile;
using System.Text.Json.Nodes;

var tmp=Directory.CreateTempSubdirectory();
try{
    var root=tmp.FullName;
    var sid=Guid.NewGuid().ToString("N");
    var rid=Guid.NewGuid().ToString("N");
    var writer=Guid.NewGuid().ToString("N");
    var other=Guid.NewGuid().ToString("N");
    var hash=new string('a',64);
    var store=new SongStore(root);
    Directory.CreateDirectory(Path.Combine(root,sid,hash));
    File.WriteAllText(Path.Combine(root,sid,"current"),hash);
    var meta=Path.Combine(store.Folder(sid),"song.json");
    File.WriteAllText(meta,"{\"audioHash\":\"hash\"}");
    string Local(string device)=>Path.Combine(root,device,sid);
    string Edit(string device)=>Path.Combine(Local(device),rid+".json");
    void Io(string path,Action<string> run)=>run(path);
    void Sync(string device)=>RiffExchange.Sync(root,Path.Combine(root,device),store,[sid],device,Io,Io);
    Directory.CreateDirectory(Local(writer));
    File.WriteAllText(Path.Combine(Local(writer),"ref.pdf"),"%PDF-test");
    var part=new JsonObject{["id"]=Guid.Parse(rid).ToString(),["devicePdf"]="ref.pdf",["notes"]=new JsonArray(),["name"]="A"};
    RiffExchange.Stamp(part,writer,100);
    RiffExchange.Atomic(Edit(writer),part.ToJsonString());
    Sync(writer);Sync(other);Sync(writer);
    var copy=SongStore.Read(Edit(other));
    if(RiffExchange.Clock(copy)!=(100,writer)||File.ReadAllText(Path.Combine(Local(other),(string)copy["devicePdf"]!))!="%PDF-test")throw new Exception("Reference transfer");
    copy["name"]="B";RiffExchange.Stamp(copy,other,200);RiffExchange.Atomic(Edit(other),copy.ToJsonString());
    Sync(other);Sync(writer);
    if((string?)SongStore.Read(Edit(writer))["name"]!="B")throw new Exception("Newer phone edit lost");
    var pi=copy.DeepClone().AsObject();
    RiffExchange.Stamp(pi,"pi",300);
    if(RiffExchange.Applies(copy,pi,"hash")||RiffExchange.Applies(copy,null,"other"))throw new Exception("Wrong revision");
    File.WriteAllText(meta,new JsonObject{["audioHash"]="hash",["riffs"]=new JsonArray(pi)}.ToJsonString());
    Sync(writer);Sync(other);
    if(Directory.GetFiles(Path.Combine(root,"RiffEdits")).Length!=2)throw new Exception("Echoed edits");
    Console.WriteLine("PASS phone to tablet, PDF, stale edit, different recording, Pi precedence and retry");
}finally{tmp.Delete(true);}
