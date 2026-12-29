using Foundation;
using UIKit;
using WebKit;
using UniformTypeIdentifiers;
using System.Text;
using System.Text.Json.Nodes;

namespace GuitarLab.Mobile;

static class RoutineFiles
{
    const int Limit=524288;
    static WKWebView? web;
    static UIDocumentPickerViewController? picker;
    static readonly Queue<string> pending=new();
    static readonly HashSet<string> delivering=new();
    public static void Ready(WKWebView view) { web=view; Poll(); }
    public static void Poll()
    {
        if(web==null)return;
        while(pending.TryDequeue(out var text)) Deliver(text);
        var group=NSFileManager.DefaultManager.GetContainerUrl("group.com.ofirasp.guitarlab.routines")?.Path;
        if(group==null||!Directory.Exists(group))return;
        foreach(var file in Directory.EnumerateFiles(group,"*.glroutine").OrderBy(File.GetCreationTimeUtc)){
            if(!delivering.Add(file))continue;
            try{Deliver(Read(file),file);}catch{delivering.Remove(file);}
        }
    }
    static string Read(string path){
        using var input=File.OpenRead(path);
        if(input.Length>Limit)throw new InvalidDataException();
        byte[] bytes=new byte[(int)input.Length];input.ReadExactly(bytes);
        return new UTF8Encoding(false,true).GetString(bytes).TrimStart('\uFEFF');
    }
    static void Deliver(string text,string? shared=null){
        if(web==null){pending.Enqueue(text);return;}
        string literal=JsonValue.Create(text)!.ToJsonString();
        web.EvaluateJavaScript("window.receiveRoutine("+literal+")",(_,error)=>{
            if(shared==null)return;
            delivering.Remove(shared);
            if(error==null)try{File.Delete(shared);}catch(IOException){}
        });
    }
    public static void Receive(NSUrl url){
        var access=url.StartAccessingSecurityScopedResource();
        try{
            if(!url.IsFileUrl||url.Path is not string path||!path.EndsWith(".glroutine",StringComparison.OrdinalIgnoreCase))throw new InvalidDataException();
            Deliver(Read(path));
        }catch{Deliver("");}
        finally{if(access)url.StopAccessingSecurityScopedResource();}
    }
    public static async Task ReceiveLink(Uri uri){
        string text;
        try{ text=await RoutineLinks.ReadAsync(uri); }
        catch{ text=""; }
        MainThread.BeginInvokeOnMainThread(()=>Deliver(text));
    }
    public static void Pick(){
        var host=Platform.GetCurrentUIViewController();
        if(host==null||picker!=null)return;
        picker=new UIDocumentPickerViewController([UTType.CreateFromIdentifier("com.ofirasp.guitarlab.routine")??UTTypes.Data],true);
        picker.WasCancelled+=(_,_)=>picker=null;
        picker.DidPickDocumentAtUrls+=(_,args)=>{picker=null;if(args.Urls.FirstOrDefault() is NSUrl url)Receive(url);};
        host.PresentViewController(picker,true,null);
    }
    static bool preparing;
    public static async void ShareScore(JsonObject? request){
        if(preparing||request==null)return;
        preparing=true;
        var ok=false;
        string? url=null;
        try{
            var host=Platform.GetCurrentUIViewController();
            if(host?.View==null)throw new InvalidOperationException();
            var png=(string?)request["png"];
            if(string.IsNullOrEmpty(png)||png.Length>4000000)throw new InvalidDataException();
            using var data=NSData.FromArray(Convert.FromBase64String(png));
            var image=UIImage.LoadFromData(data)??throw new InvalidDataException();
            if((bool?)request["progress"]==true)url="https://guitar-lab-by-bina.ofiras411975.chatgpt.site/";
            else if((string?)request["routine"] is string json){
                try{url=await RoutineLinks.CreateAsync(json);}
                catch(Exception){ /* The image is still shareable offline. */ }
            }
            NSObject[] items=url==null?[image]:[image,new NSUrl(url)];
            Present(host,new UIActivityViewController(items,null));
            ok=true;
        }catch(Exception){ /* Keep the result available for retry. */ }
        finally{
            preparing=false;
            web?.EvaluateJavaScript(ok?(url==null?"window.scoreShareDone?.(true,false)":"window.scoreShareDone?.(true,true)"):"window.scoreShareDone?.(false)",(_,_)=>{});
        }
    }
    public static async void Share(string? text,bool link=false){
        if(preparing)return;
        var host=Platform.GetCurrentUIViewController();
        if(host?.View==null||text==null)return;
        try{
            if(Encoding.UTF8.GetByteCount(text)>Limit)throw new InvalidDataException();
            if(link){
                preparing=true;
                try{
                    var url=await RoutineLinks.CreateAsync(text);
                    Present(host,new UIActivityViewController([new NSUrl(url)],null));
                    return;
                }catch{
                    // Preserve offline sharing without sending the long URL.
                    web?.EvaluateJavaScript("window.routineShareStatus?.('Link unavailable. Sharing a routine file instead.')",(_,_)=>{});
                }finally{
                    preparing=false;
                    web?.EvaluateJavaScript("window.routineShareDone?.()",(_,_)=>{});
                }
            }
            var name=(string?)JsonNode.Parse(text)?["name"]??"Routine";
            var safe=new string(name.Where(c=>char.IsLetterOrDigit(c)||" -_".Contains(c)).Take(64).ToArray()).Trim();
            var dir=Directory.CreateTempSubdirectory("GuitarRoutine-");
            var path=Path.Combine(dir.FullName,(safe.Length==0?"Routine":safe)+".glroutine");
            File.WriteAllText(path,text);
            var sheet=new UIActivityViewController([NSUrl.FromFilename(path)],null);
            sheet.CompletionWithItemsHandler=(_,_,_,_)=>{try{File.Delete(path);dir.Delete();}catch(IOException){}};
            Present(host,sheet);
        }catch{web?.EvaluateJavaScript("window.routineShareError?.()",(_,_)=>{});}
    }
    public static async void SharePdf(string source,string title){
        if(preparing)return;
        preparing=true;
        DirectoryInfo? temp=null;
        void Cleanup(){
            try{temp?.Delete(true);}catch(IOException){}catch(UnauthorizedAccessException){}
        }
        try{
            var name=string.Concat(title.EnumerateRunes().Where(c=>c.Value>=32 && c.Value!='/' && c.Value!=':').Take(55)).Trim(' ','.');
            temp=Directory.CreateTempSubdirectory("GuitarLabPDF-");
            var path=Path.Combine(temp.FullName,(name.Length==0?"Guitar Lab":name)+".pdf");
            await Task.Run(()=>File.Copy(source,path));
            var host=Platform.GetCurrentUIViewController();
            if(host?.View==null)throw new InvalidOperationException();
            var sheet=new UIActivityViewController([NSUrl.FromFilename(path)],null);
            sheet.CompletionWithItemsHandler=(_,_,_,_)=>Cleanup();
            Present(host,sheet);
        }catch{
            Cleanup();
            web?.EvaluateJavaScript("window.songEvent({type:'error',data:'Could not share this PDF. Try again.'})",(_,_)=>{});
        }finally{preparing=false;}
    }
    static void Present(UIViewController host,UIActivityViewController sheet){
            if(sheet.PopoverPresentationController is { } pop){
                if(host.View is not { } view)return;
                pop.SourceView=view;pop.SourceRect=new CoreGraphics.CGRect(view.Bounds.Width/2,view.Bounds.Height/2,1,1);
            }
            host.PresentViewController(sheet,true,null);
    }
}
