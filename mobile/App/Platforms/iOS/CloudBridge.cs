using Foundation;
using System.Text.Json.Nodes;

namespace GuitarLab.Mobile;

sealed partial class SongBridge
{
    const string ChildKey="useGuitarLabChild",FolderLabel="cloudFolderLabel";
    static bool UseChild=>NSUserDefaults.StandardUserDefaults.BoolForKey(ChildKey);
    string ConnectedRoot(string parent)
    {
        var root=CloudLibrary.Root(parent,UseChild);
        if(SongStore.LibraryKey(root)!=store.Library)throw new IOException("Select the cloud folder again.");
        return root;
    }
    void CloudState()
    {
        var defaults=NSUserDefaults.StandardUserDefaults;
        Send("cloudState",new JsonObject {
            ["linked"]=defaults.DataForKey(Bookmark)!=null,["library"]=store.Library,
            ["folder"]=defaults.StringForKey(FolderLabel)??"Existing song folder"
        });
    }
    async Task CloudPractice(JsonObject packet)
    {
        var key=(string?)packet["library"];
        var result=new JsonObject {["library"]=key};
        try {
            if(key!=store.Library)throw new IOException();
            var data=NSUserDefaults.StandardUserDefaults.DataForKey(Bookmark);
            using var url=data==null?null:NSUrl.FromBookmarkData(data,0,null,out _,out _);
            if(url?.Path is not string parent || !url.StartAccessingSecurityScopedResource())throw new IOException();
            try {
                var root=ConnectedRoot(parent);
                result["files"]=await Task.Run(()=>CloudLibrary.Exchange(root,packet,ReadFile,WriteCatalog));
            } finally {url.StopAccessingSecurityScopedResource();}
        } catch(Exception ex){Console.WriteLine(ex.Message);}
        Send("cloudPractice",result);
    }
}
