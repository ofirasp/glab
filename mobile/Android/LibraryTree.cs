using Android.Content;
using Android.Provider;
using System.Security.Cryptography;
using System.Text.Json.Nodes;
using Uri=Android.Net.Uri;
using DC=Android.Provider.DocumentsContract;

namespace GuitarLab.Mobile;

// SAF document IDs are opaque. Only use IDs returned by the selected provider.
sealed class LibraryTree(ContentResolver resolver,Uri tree,DriveStorage? drive=null)
{
    public sealed record Entry(string Name,Uri Url,bool Directory);
    const string Dir="vnd.android.document/directory";
    public Entry Root {get;private set;}=null!;
    public string Label {get;private set;}="";
    public string RootId=>drive!=null?Root.Url.LastPathSegment!:DC.GetDocumentId(Root.Url)!;
    public string Key=>drive!=null?SongStore.LibraryKey("/drive/"+RootId):SongStore.LibraryKey("/android/"+Root.Url.Authority+"/"+Uri.Encode(DC.GetDocumentId(Root.Url)));
    public void Connect(bool first){
        if(drive!=null){
            Root=drive.Connect(first?null:tree.LastPathSegment);
            Label="Google Drive / "+Root.Name;
            Folder(Root,"Import",true);
            return;
        }
        var url=DC.BuildDocumentUriUsingTree(tree,DC.GetTreeDocumentId(tree))!;
        var parent=new Entry(Name(resolver,url),url,true);
        var list=Children(parent);
        bool direct=parent.Name.Equals("GuitarLab",StringComparison.OrdinalIgnoreCase)||list.ContainsKey("library.json");
        Root=direct?parent:Folder(parent,"GuitarLab",first)??throw new IOException("The GuitarLab folder moved. Choose the folder again.");
        Label=direct?parent.Name:parent.Name+" / "+Root.Name;
    }
    public static string Name(ContentResolver resolver,Uri url){
        using var cursor=resolver.Query(url,["_display_name"],null,null,null);
        return cursor?.MoveToFirst()==true?cursor.GetString(0)??"File":"File";
    }
    public Dictionary<string,Entry> Children(Entry parent){
        if(drive!=null)return drive.List(parent);
        var url=DC.BuildChildDocumentsUriUsingTree(tree,DC.GetDocumentId(parent.Url))!;
        using var cursor=resolver.Query(url,["document_id","_display_name","mime_type"],null,null,null)
            ??throw new IOException("Could not read folder.");
        if(cursor.Extras?.GetBoolean("loading")==true || cursor.Extras?.GetString("error")!=null)
            throw new IOException("Folder is still loading. Try again shortly.");
        var entries=new Dictionary<string,Entry>(StringComparer.OrdinalIgnoreCase);
        while(cursor.MoveToNext()){
            string name=cursor.GetString(1)??"";
            if(name is "" or "." or ".." || name.IndexOfAny(['/','\\','\0'])>=0)continue;
            if(!entries.TryAdd(name,new(name,DC.BuildDocumentUriUsingTree(tree,cursor.GetString(0))!,cursor.GetString(2)==Dir)))
                throw new IOException("Duplicate file names in the selected folder.");
        }
        return entries;
    }
    Entry Create(Entry parent,string name,string mime){
        if(drive!=null){
            var created=drive.Create(parent,name,mime==Dir?DriveStorage.DirectoryMime:mime);
            if(created.Directory!=(mime==Dir))throw new IOException("Unexpected Google Drive file type for "+name+".");
            return created;
        }
        var url=DC.CreateDocument(resolver,parent.Url,mime,name)??throw new IOException("Cannot write to this folder.");
        if(Name(resolver,url)!=name)throw new IOException("Provider changed a file name. Check for duplicates.");
        return new(name,url,mime==Dir);
    }
    public Entry? Folder(Entry parent,string name,bool create=false){
        if(Children(parent).TryGetValue(name,out var entry))
            return entry.Directory?entry:throw new IOException(name+" must be a folder.");
        return create?Create(parent,name,Dir):null;
    }
    public static void Copy(ContentResolver resolver,Uri source,string dest,long limit){
        using var input=resolver.OpenInputStream(source)??throw new IOException("File unavailable.");
        CopyStream(input,dest,limit);
    }
    void Download(Entry file,string path,long limit){
        if(drive!=null)drive.Download(file,path,limit);
        else Copy(resolver,file.Url,path,limit);
    }
    public static void CopyStream(Stream input,string dest,long limit){
        using var output=File.Create(dest);
        byte[] buffer=new byte[65536];
        int count;
        while((count=input.Read(buffer,0,buffer.Length))>0){
            if((limit-=count)<0)throw new InvalidDataException("File is too large.");
            output.Write(buffer,0,count);
        }
        if(output.Length==0)throw new InvalidDataException("Empty file. Wait for it to download.");
    }
    public static string Hash(string path){
        using var stream=File.OpenRead(path);
        return Convert.ToHexStringLower(SHA256.HashData(stream));
    }
    string Hash(Entry entry){
        if(drive!=null)return drive.Hash(entry);
        using var stream=resolver.OpenInputStream(entry.Url)??throw new IOException("Cloud file unavailable.");
        return Convert.ToHexStringLower(SHA256.HashData(stream));
    }
    Entry Rename(Entry entry,string name){
        if(drive!=null)return drive.Rename(entry,name);
        var url=DC.RenameDocument(resolver,entry.Url,name)??throw new IOException("This folder does not support renaming files.");
        if(Name(resolver,url)!=name){
            DC.RenameDocument(resolver,url,entry.Name);
            throw new IOException("The provider changed the file name. Check for conflicts.");
        }
        return entry with {Name=name,Url=url};
    }
    void Discard(Entry file){
        if(drive!=null)drive.Trash(file);else DC.DeleteDocument(resolver,file.Url);
    }
    // Stage and verify before replacing. Keep the original until the rename succeeds.
    public void Put(Entry parent,string name,string file,string? expected){
        var hash=Hash(file);
        if(hash==expected)return;
        var token=Guid.NewGuid().ToString("N");
        var temp=Create(parent,"pending-"+token+".tmp","application/octet-stream");
        Entry? old=null;
        bool installed=false;
        try{
            if(drive!=null)drive.Upload(temp,file);
            else using(var input=File.OpenRead(file))
            using(var output=resolver.OpenOutputStream(temp.Url,"wt")??throw new IOException("Folder is read-only."))
                input.CopyTo(output);
            if(Hash(temp)!=hash)throw new IOException("Upload could not be verified.");
            Children(parent).TryGetValue(name,out var previous);
            if((previous==null?null:Hash(previous))!=expected)throw new IOException("Library changed on another device. Sync and try again.");
            if(previous!=null)old=Rename(previous,"previous-"+token+".tmp");
            try{
                Rename(temp,name);
                installed=true;
            }catch{
                if(old!=null)Rename(old,name);
                throw;
            }
        }finally{
            var discard=installed?old:temp;
            if(discard!=null)try{Discard(discard);}catch(System.Exception){/* orphaned staging file */}
        }
    }
    public void Fetch(Entry parent,string file,string dest,long limit=512L*1024*1024){
        if(!Children(parent).TryGetValue(file,out var entry)||entry.Directory)throw new IOException("Wait for "+file+" to download.");
        Download(entry,dest,limit);
    }
    public string? Catalog(string root,bool first){
        var path=Path.Combine(root,"library.json");
        var children=Children(Root);
        if(children.TryGetValue("library.json",out var entry)){
            Download(entry,path,16*1024*1024);
            SongStore.Catalog(path);
            return Hash(path);
        }
        if(!first || children.ContainsKey(".library.json.icloud") || children.Keys.Any(n=>n.StartsWith("previous-")) ||
            Folder(Root,"Songs") is {} songs && Children(songs).Count>0)
            throw new IOException("Shared catalog is unavailable. Wait for the folder to finish syncing.");
        CloudLibrary.Prepare(root,(p,write)=>write(p));
        return null;
    }

    // Read only names during browsing. Download media for the chosen song only.
    public void Sources(string root,string? selected){
        var sources=new Dictionary<string,Entry>();
        void Index(Entry item,string folder){
            if(item.Directory||item.Name.StartsWith('.')||Path.GetExtension(item.Name).ToLowerInvariant() is not (".txt" or ".pdf" or ".mp3"))return;
            Directory.CreateDirectory(folder);
            string path=Path.Combine(folder,item.Name);
            File.Create(path).Dispose();
            sources[path]=item;
        }
        foreach(var item in Children(Root).Values){
            if(!item.Directory){Index(item,root);continue;}
            if(item.Name.StartsWith('.') || new[]{"Songs","Edits","Recovery","RiffEdits","ImageEdits","Practice"}.Contains(item.Name,StringComparer.OrdinalIgnoreCase))continue;
            if(item.Name.Equals("Import",StringComparison.OrdinalIgnoreCase)){
                foreach(var sub in Children(item).Values.Where(s=>s.Directory&&!s.Name.StartsWith('.')))
                    foreach(var child in Children(sub).Values)Index(child,Path.Combine(root,"Import",sub.Name));
            }else foreach(var child in Children(item).Values)Index(child,Path.Combine(root,item.Name));
        }
        if(selected==null)return;
        long remaining=500L*1024*1024;
        foreach(var path in FolderImport.SourceFiles(root,selected)){
            Download(sources[path],path,remaining);
            remaining-=new FileInfo(path).Length;
        }
    }
    public JsonArray Records(string root,JsonObject? packet,bool practice,JsonArray? catalog=null){
        var kind=practice?"Practice":"Edits";
        var dir=Directory.CreateDirectory(Path.Combine(root,kind)).FullName;
        var remote=Folder(Root,kind);
        var incoming=new JsonArray();
        long remaining=practice?20*1024*1024:64000000;
        if(remote!=null)foreach(var item in Children(remote).Values){
            if(!item.Name.EndsWith(".json")||item.Directory)continue;
            if(!Guid.TryParseExact(item.Name[..^5],"N",out _)&&(practice||item.Name!="pi.json"))continue;
            string path=Path.Combine(dir,item.Name);
            Download(item,path,Math.Min(remaining,practice?4194304:16000000));
            remaining-=new FileInfo(path).Length;
            if(!practice)incoming.Add(SongStore.Read(path));
        }
        if(packet?["rows"] is not JsonObject rows||!Guid.TryParseExact((string?)packet["writer"],"N",out var writer))return incoming;
        string filename=writer.ToString("N")+".json";
        var mine=Path.Combine(dir,filename);
        var original=File.Exists(mine)?Hash(mine):null;
        if(practice)incoming=CloudLibrary.Exchange(root,packet,(p,f)=>f(p),(p,f)=>f(p));
        else{
            var allowed=catalog!.Select(row=>Guid.Parse((string)row!["id"]!).ToString("N")).ToHashSet();
            var edits=new JsonObject();
            foreach(var row in rows)if(allowed.Contains(row.Key))edits[row.Key]=row.Value?.DeepClone();
            if(edits.Count>0)File.WriteAllText(mine,edits.ToJsonString());
        }
        if(File.Exists(mine)&&Hash(mine)!=original)Put(remote??Folder(Root,kind,true)!,filename,mine,original);
        return incoming;
    }

    public void Publish(string root,string? before,List<(string id,string path)> pending,
        Dictionary<string,string> originals,HashSet<string> visible){
        var catalog=Path.Combine(root,"library.json");
        var recovery=Path.Combine(root,"Recovery");
        if(Directory.Exists(recovery))foreach(var file in Directory.GetFiles(recovery,"*.zip")){
            var dest=Folder(Root,"Recovery",true)!;
            var name=Path.GetFileName(file);
            if(Children(dest).TryGetValue(name,out var backup)&&Hash(backup)==Hash(file))continue;
            Put(dest,name,file,null);
        }
        if(before==Hash(catalog))return;
        var songs=Folder(Root,"Songs",true)!;
        var originalsMoved=new List<(Entry old,string name)>();
        var added=new Dictionary<string,string>();
        bool Unchanged()=> (Children(Root).TryGetValue("library.json",out var current)?Hash(current):null)==before;
        if(!Unchanged())throw new IOException("Library changed. Sync and try again.");
        try{
            foreach(var id in originals.Keys.Except(visible).Concat(pending.Select(x=>x.id).Where(originals.ContainsKey))){
                var name=id+".zip";
                if(!Children(songs).TryGetValue(name,out var item)||Hash(item)!=originals[id])
                    throw new IOException("Song changed. Sync and try again.");
                originalsMoved.Add((Rename(item,"previous-"+Guid.NewGuid().ToString("N")+".tmp"),name));
            }
            foreach(var (id,path) in pending){
                Put(songs,id+".zip",path,null);
                added[id+".zip"]=Hash(path);
            }
            Put(Root,"library.json",catalog,before);
        }catch{
            if(Unchanged()){
                foreach(var (name,hash) in added)
                    if(Children(songs).TryGetValue(name,out var item)&&Hash(item)==hash)Discard(item);
                foreach(var (item,name) in originalsMoved)
                    if(!Children(songs).ContainsKey(name))Rename(item,name);
            }
            throw;
        }
        foreach(var (old,_) in originalsMoved)
            try{Discard(old);}catch(System.Exception){/* Recovery keeps the original */}
    }

    public void SyncMedia(string root,string cache,SongStore store,IEnumerable<string> songs,string writer){
        var ids=songs.ToHashSet();
        var riffs=Folder(Root,"RiffEdits");
        var staging=Directory.CreateDirectory(Path.Combine(root,"RiffEdits")).FullName;
        if(riffs!=null)foreach(var item in Children(riffs).Values){
            if(!item.Directory&&ids.Contains(item.Name.Split('.')[0])&&Path.GetExtension(item.Name) is ".json" or ".removed")
                File.Create(Path.Combine(staging,item.Name)).Dispose();
        }
        RiffExchange.Sync(root,Path.Combine(cache,"RiffEdits",store.Library!),store,ids,writer,
            (path,read)=>{Fetch(riffs!,Path.GetFileName(path),path,28000000);read(path);},
            (path,write)=>{write(path);Put(riffs??=Folder(Root,"RiffEdits",true)!,Path.GetFileName(path),path,null);});
        var images=Folder(Root,"ImageEdits");
        var folders=images==null?new Dictionary<string,Entry>():Children(images);
        foreach(var sid in ids){
            var local=ImageExchange.DirectoryFor(cache,store,sid);
            if(!folders.TryGetValue(sid,out var folder)&&!Directory.Exists(local))continue;
            folder??=Folder(images??=Folder(Root,"ImageEdits",true)!,sid,true)!;
            var stage=Directory.CreateDirectory(Path.Combine(root,"ImageEdits",sid)).FullName;
            var entries=Children(folder);
            foreach(var item in entries.Values){
                var name=item.Name;
                if(item.Directory||!Guid.TryParseExact(name.Split('.')[0],"N",out _)||
                    name[32..] is not (".add" or ".remove" or ".remove.done" or ".add.done"))continue;
                var path=Path.Combine(stage,name);
                if(name.EndsWith(".done"))Fetch(folder,name,path,65536);
                else File.Create(path).Dispose();
            }
            // Receive phone edits directly while the desktop song package is pending.
            foreach(var item in entries.Values){
                var name=item.Name;
                if(item.Directory||!Guid.TryParseExact(Path.GetFileNameWithoutExtension(name),"N",out var id))continue;
                if(Path.GetExtension(name) is not (".add" or ".remove")||entries.ContainsKey(name+".done"))continue;
                Directory.CreateDirectory(local);
                var stem=Path.Combine(local,id.ToString("N"));
                if(name.EndsWith(".remove")){
                    if(!File.Exists(stem+".remove"))File.WriteAllBytes(stem+".remove",[]);
                    File.Delete(stem+".add");
                }else if(!entries.ContainsKey(id.ToString("N")+".remove")&&!File.Exists(stem+".remove")&&!File.Exists(stem+".add")){
                    var temp=Path.Combine(stage,name);
                    Fetch(folder,name,temp,8388608);
                    using var input=File.OpenRead(temp);
                    if(input.ReadByte()!=255||input.ReadByte()!=216||input.ReadByte()!=255)throw new InvalidDataException("Invalid photo");
                    if(!File.Exists(stem+".remove"))File.Move(temp,stem+".add",false);
                }
            }
            ImageExchange.Sync(root,cache,store,[sid],(p,f)=>f(p),(path,write)=>{
                write(path);Put(folder,Path.GetFileName(path),path,null);
            });
        }
    }
}
