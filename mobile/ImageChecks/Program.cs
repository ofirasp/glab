using GuitarLab.Mobile;
using System.Text.Json.Nodes;
using System.IO.Compression;
using System.Security.Cryptography;

using var temp=new Scratch();
var root=temp.Dir.FullName;
var cache=Path.Combine(root,"cache");
var store=new SongStore(cache,SongStore.LibraryKey(root));
var sid=Guid.NewGuid().ToString("N");
var iid=Guid.NewGuid().ToString("N");
var dir=ImageExchange.DirectoryFor(cache,store,sid);
var cloud=Path.Combine(root,"ImageEdits",sid);
var song=new JsonObject{["id"]=sid,["updated"]="2026-01-01T00:00:00Z"};
void Publish(){
    var zip=Path.Combine(root,Guid.NewGuid()+".zip");
    using(var z=ZipFile.Open(zip,ZipArchiveMode.Create)){
        using var w=new StreamWriter(z.CreateEntry("song.json").Open());w.Write(song.ToJsonString());
    }
    store.Import(zip,sid,Convert.ToHexStringLower(SHA256.HashData(File.ReadAllBytes(zip))));
}
void Sync()=>ImageExchange.Sync(root,cache,store,[sid],(p,a)=>a(p),(p,a)=>a(p));
void Check(bool condition){if(!condition)throw new Exception("Image sync invariant failed");}
JsonArray List()=>ImageExchange.List(dir,song);
Publish();
byte[] jpeg=[255,216,255,0,0,0,0,0,0,0,0,0];
var add=new JsonObject{["key"]=iid,["jpeg"]=Convert.ToBase64String(jpeg)};
ImageExchange.Edit(dir,List(),add);
ImageExchange.Edit(dir,List(),add);
Check(List().Count==1);
Sync();Sync();
Check(File.ReadAllBytes(Path.Combine(cloud,iid+".add")).SequenceEqual(jpeg));
var receipt="{\"updated\":\"2026-01-02T00:00:00Z\"}";
File.WriteAllText(Path.Combine(cloud,iid+".add.done"),receipt);
Sync();Check(List().Count==1);
song["updated"]="2026-01-02T00:00:00Z";
song["images"]=new JsonArray(new JsonObject{["name"]="Mobile-"+iid+".jpg",["id"]=Guid.NewGuid().ToString()});
Publish();Check(List().Count==1);Sync();
Check(!File.Exists(Path.Combine(dir,iid+".add"))&&List().Count==1);
ImageExchange.Edit(dir,List(),new JsonObject{["key"]=iid,["remove"]=true});
Sync();Check(List().Count==0&&File.Exists(Path.Combine(cloud,iid+".remove")));
Console.WriteLine("PASS offline edits, retries, early receipt, package handoff and removal");
sealed class Scratch:IDisposable{
    public DirectoryInfo Dir=Directory.CreateTempSubdirectory();
    public void Dispose()=>Dir.Delete(true);
}
