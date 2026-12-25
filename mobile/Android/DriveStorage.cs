using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json.Nodes;
using Entry=GuitarLab.Mobile.LibraryTree.Entry;
using Uri=Android.Net.Uri;

namespace GuitarLab.Mobile;

// Drive ids are opaque. Never use names from Drive as local paths without validation.
sealed class DriveStorage(Func<string> token)
{
    public const string DirectoryMime="application/vnd.google-apps.folder";
    const string Fields="id,name,mimeType,trashed,size,sha256Checksum";
    static readonly HttpClient Client=new(new SocketsHttpHandler{AllowAutoRedirect=false}){
        Timeout=TimeSpan.FromMinutes(4)
    };
    static string Esc(string s)=>System.Uri.EscapeDataString(s);
    static string Id(Entry entry)=>entry.Url.LastPathSegment!;
    static Entry Parse(JsonNode node){
        string name=(string)node["name"]!;
        string id=(string)node["id"]!;
        if(string.IsNullOrEmpty(id)||id.Any(c=>!char.IsAsciiLetterOrDigit(c)&&c!='-'&&c!='_'))
            throw new IOException("Invalid Google Drive file ID.");
        return new(name,Uri.Parse("drive://files/"+id)!,(string?)node["mimeType"]==DirectoryMime);
    }
    HttpResponseMessage Request(HttpMethod method,string suffix,HttpContent? body=null,bool upload=false){
        using var request=new HttpRequestMessage(method,"https://www.googleapis.com/"+(upload?"upload/":"")+"drive/v3/files"+suffix);
        request.Headers.Authorization=new AuthenticationHeaderValue("Bearer",token());
        request.Content=body;
        HttpResponseMessage response;
        try{response=Client.SendAsync(request,HttpCompletionOption.ResponseHeadersRead).GetAwaiter().GetResult();}
        catch(Exception e) when(e is HttpRequestException or OperationCanceledException){
            throw new IOException("Cannot reach Google Drive. Check your connection and try again.",e);
        }
        if(response.IsSuccessStatusCode)return response;
        var code=response.StatusCode;
        response.Dispose();
        throw new IOException(code switch{
            HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden=>"Google Drive needs access. Reconnect in Settings and check your storage.",
            HttpStatusCode.NotFound=>"Google Drive folder or file unavailable. Check your account and reconnect in Settings.",
            _=>"Google Drive is unavailable ("+(int)code+"). Try again."
        });
    }
    JsonNode Json(HttpMethod method,string suffix,JsonObject? data=null){
        using var response=Request(method,suffix,data==null?null:new StringContent(data.ToJsonString(),Encoding.UTF8,"application/json"));
        return JsonNode.Parse(response.Content.ReadAsStringAsync().GetAwaiter().GetResult())!;
    }
    public Entry Connect(string? saved){
        if(saved!=null){
            var node=Json(HttpMethod.Get,"/"+Esc(saved)+"?fields="+Fields);
            var entry=Parse(node);
            if(!entry.Directory||(bool?)node["trashed"]==true)throw new IOException("Restore your GuitarLab folder in Google Drive.");
            return entry;
        }
        var parent=new Entry("My Drive",Uri.Parse("drive://files/root")!,true);
        var roots=List(parent,true);
        if(roots.TryGetValue("GuitarLab",out var found))
            return found.Directory?found:throw new IOException("GuitarLab must be a folder.");
        return Create(parent,"GuitarLab",DirectoryMime);
    }
    public Dictionary<string,Entry> List(Entry parent,bool roots=false){
        var entries=new Dictionary<string,Entry>(StringComparer.OrdinalIgnoreCase);
        foreach(var e in ReadChildren(parent,roots))
            if(!entries.TryAdd(e.Name,e))throw new IOException("Duplicate names in Google Drive. Rename one copy and retry.");
        return entries;
    }
    // Browsing allows duplicate file and folder names. Keep Drive IDs as identity.
    public IEnumerable<Entry> ReadChildren(Entry parent,bool roots=false){
        string q="'"+Id(parent)+"' in parents and trashed=false"+(roots?" and name='GuitarLab'":"");
        string? page=null;
        do{
            var data=Json(HttpMethod.Get,"?spaces=drive&pageSize=1000&fields=nextPageToken,incompleteSearch,files("+Fields+")&q="+Esc(q)+(page==null?"":"&pageToken="+Esc(page)));
            if((bool?)data["incompleteSearch"]==true)throw new IOException("Google Drive is still loading. Try again.");
            foreach(var item in data["files"]!.AsArray()){
                // Build 6 sent the Android document-provider type to Drive.
                // Leave its empty placeholders untouched and allow real folders
                // to be created alongside them. Never hide ordinary files.
                if ((string?)item!["mimeType"]=="vnd.android.document/directory" &&
                    (string?)item["size"]=="0" &&
                    (string?)item["name"] is "Import" or "Songs" or "Edits" or "Practice" or "Recovery" or "ImageEdits" or "RiffEdits")continue;
                var e=Parse(item!);
                if(e.Name is "" or "." or ".." || e.Name.IndexOfAny(['/','\\','\0'])>=0)continue;
                yield return e;
            }
            page=(string?)data["nextPageToken"];
        }while(!string.IsNullOrEmpty(page));
    }
    public Entry Create(Entry parent,string name,string mime)=>Parse(Json(HttpMethod.Post,"?fields="+Fields,
        new JsonObject{["name"]=name,["mimeType"]=mime,["parents"]=new JsonArray(Id(parent))}));
    public Entry Rename(Entry file,string name)=>Parse(Json(HttpMethod.Patch,"/"+Id(file)+"?fields="+Fields,new JsonObject{["name"]=name}));
    public void Trash(Entry file)=>Json(HttpMethod.Patch,"/"+Id(file)+"?fields=id",new JsonObject{["trashed"]=true});
    public void Upload(Entry entry,string path){
        using var content=new StreamContent(File.OpenRead(path));
        content.Headers.ContentType=new MediaTypeHeaderValue("application/octet-stream");
        using var response=Request(HttpMethod.Patch,"/"+Id(entry)+"?uploadType=media",content,true);
    }
    public string Hash(Entry file){
        var data=Json(HttpMethod.Get,"/"+Id(file)+"?fields=sha256Checksum,trashed");
        if((bool?)data["trashed"]==true)throw new IOException("Google Drive file moved to trash.");
        return (string?)data["sha256Checksum"]??throw new IOException("Wait for Google Drive to finish processing the file.");
    }
    public void Download(Entry file,string path,long limit){
        using var response=Request(HttpMethod.Get,"/"+Id(file)+"?alt=media");
        using var stream=response.Content.ReadAsStreamAsync().GetAwaiter().GetResult();
        LibraryTree.CopyStream(stream,path,limit);
    }
}
