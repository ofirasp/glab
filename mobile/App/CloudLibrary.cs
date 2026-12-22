using System.Text.Json.Nodes;

namespace GuitarLab.Mobile;

internal static class CloudLibrary
{
    public static bool NeedsChild(string parent) =>
        !new DirectoryInfo(parent).Name.Equals("GuitarLab",StringComparison.OrdinalIgnoreCase)
        && !File.Exists(Path.Combine(parent,"library.json"))
        && !File.Exists(Path.Combine(parent,".library.json.icloud"));

    public static string Root(string parent,bool child)
    {
        var root=child?Path.Combine(parent,"GuitarLab"):parent;
        if(new DirectoryInfo(root).LinkTarget!=null || new FileInfo(Path.Combine(root,"library.json")).LinkTarget!=null)
            throw new IOException("Linked folders and catalogs are unsupported.");
        return root;
    }

    public static void Prepare(string root,Action<string,Action<string>> write)
    {
        Directory.CreateDirectory(root);
        var catalog=Path.Combine(root,"library.json");
        if(!FolderImport.NewLibrary(root))return; // Includes cloud placeholders and partially synced libraries.
        write(catalog,path=>{
            if(!FolderImport.NewLibrary(root))return;
            var tmp=Path.Combine(root,".catalog-"+Guid.NewGuid().ToString("N"));
            try {
                File.WriteAllText(tmp,"{\"version\":1,\"songs\":[]}");
                File.Move(tmp,path,false);
            } finally {File.Delete(tmp);}
        });
    }

    // Each installation owns one file. A cloud provider can deliver devices' updates in any order.
    public static JsonArray Exchange(string root,JsonObject packet,Action<string,Action<string>> read,
        Action<string,Action<string>> write)
    {
        if(!Guid.TryParseExact((string?)packet["writer"],"N",out var writer) ||
            packet["rows"] is not JsonObject rows)throw new InvalidDataException();
        const int limit=4*1024*1024;
        var dir=new DirectoryInfo(Path.Combine(root,"Practice"));
        if(dir.LinkTarget!=null || !Directory.Exists(root))throw new IOException();
        dir.Create();
        var mine=Path.Combine(dir.FullName,writer.ToString("N")+".json");
        var result=new JsonArray();
        long total=0;
        var json=rows.ToJsonString();
        if(System.Text.Encoding.UTF8.GetByteCount(json)>limit)throw new InvalidDataException();
        bool changed=true;
        foreach(var item in dir.EnumerateFiles()){
            var name=item.Name;
            if(name.StartsWith('.') && name.EndsWith(".icloud"))name=name[1..^7];
            if(!name.EndsWith(".json") || !Guid.TryParseExact(name[..^5],"N",out _))continue;
            if(item.LinkTarget!=null)throw new IOException();
            var file=Path.Combine(dir.FullName,name);
            read(file,path=>{
                var info=new FileInfo(path);
                if(info.LinkTarget!=null || info.Length>limit || (total+=info.Length)>limit*5)throw new InvalidDataException();
                var text=File.ReadAllText(path);
                if(file==mine)changed=text!=json;
                result.Add(JsonNode.Parse(text)!.AsObject());
            });
        }
        if(changed && rows.Count>0)write(mine,path=>{
            if(new FileInfo(path).LinkTarget!=null)throw new IOException();
            var tmp=Path.Combine(dir.FullName,"."+Guid.NewGuid().ToString("N"));
            try {File.WriteAllText(tmp,json);File.Move(tmp,path,true);}
            finally {File.Delete(tmp);}
        });
        return result;
    }
}
