using GuitarLab.Mobile;
using System.Text.Json.Nodes;
using System.IO.Compression;
using System.Security.Cryptography;

var temp=Directory.CreateTempSubdirectory();
try {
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
} finally {temp.Delete(true);}
