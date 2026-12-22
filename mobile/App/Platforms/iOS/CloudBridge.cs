using Foundation;
using System.Text.Json.Nodes;

namespace GuitarLab.Mobile;

sealed partial class SongBridge
{
    const string ChildKey="useGuitarLabChild",FolderLabel="cloudFolderLabel";
    static bool UseChild=>NSUserDefaults.StandardUserDefaults.BoolForKey(ChildKey);
    // Show where the library folder is, using the names people see in Files.
    static string FolderName(string root)
    {
        var folder=new DirectoryInfo(root.TrimEnd('/'));
        var parent=folder.Parent?.Name??"";
        // Some cloud apps keep files under an internal identifier.
        if(parent=="" || Guid.TryParse(parent,out _))return folder.Name;
        return FriendlyName(parent+" / "+folder.Name);
    }
    static string FriendlyName(string name)=>name.Replace("com~apple~CloudDocs","iCloud Drive")
        .Replace("File Provider Storage","On My "+UIKit.UIDevice.CurrentDevice.Model);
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
            ["linked"]=defaults.DataForKey(Bookmark)!=null,["library"]=store.Library,["phone"]=PhoneKey,["device"]=UIKit.UIDevice.CurrentDevice.Model,
            ["folder"]=FriendlyName(defaults.StringForKey(FolderLabel)??"Existing song folder")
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
