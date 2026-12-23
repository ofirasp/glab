using System.Text.Json.Nodes;
using Android.Content;

using Android.Provider;
using Android.App;
using Uri=Android.Net.Uri;

namespace GuitarLab.Mobile;

public sealed partial class MainActivity
{
    string editKey="",imageRevision="";
    string SongId=>Guid.Parse((string)song!["id"]!).ToString("N");
    string RiffRoot=>Path.Combine(LibraryCache,"RiffEdits",editKey,SongId);
    string ImageDir=>ImageExchange.DirectoryFor(LibraryCache,new SongStore(LibraryCache,editKey),SongId);
    string RiffWriter(){
        var id=Prefs.GetString("riffWriter",null);
        if(Guid.TryParseExact(id,"N",out _))return id!;
        id=Guid.NewGuid().ToString("N");
        Prefs.Edit()!.PutString("riffWriter",id)!.Apply();
        return id;
    }
    void Send(string type,JsonObject result)=>UI(()=>Emit(type,result));
    JsonObject Metadata(out string revision){
        revision="";
        if(demos.TryGetValue(SongId,out var demo))return demo;
        revision=new SongStore(LibraryCache,editKey).Folder(SongId);
        return SongStore.Read(Path.Combine(revision,"song.json"));
    }
    void RefreshRiffs(){
        if(song==null)return;
        var latest=Metadata(out var path);
        if(RiffExchange.Audio(latest)!=RiffExchange.Audio(song))return;
        riffRevision=path;
        song["riffs"]=latest["riffs"]?.DeepClone()??new JsonArray();
        LoadLocalRiffs();
        Emit("riffList",new JsonObject{["id"]=SongId,["riffs"]=song["riffs"]!.DeepClone()});
    }
    void LoadImages(){
        var meta=Metadata(out imageRevision);
        song!["images"]=ImageExchange.List(ImageDir,meta);
    }
    void ImageUpdate(JsonObject? edit=null){
        if(song==null)return;
        var result=new JsonObject{["id"]=SongId,["ticket"]=edit?["ticket"]?.DeepClone()};
        try{
            if(edit!=null){
                if((string?)edit["id"]!=SongId||ActiveKey!=editKey)throw new IOException();
                ImageExchange.Edit(ImageDir,song["images"]!.AsArray(),edit);
                result["saved"]=true;
                if((bool?)edit["remove"]!=true)result["selected"]=edit["key"]?.DeepClone();
            }
            LoadImages();
            result["images"]=song["images"]!.DeepClone();
        }catch(Exception e){result["error"]=e is InvalidDataException?e.Message:"Could not update the image. Reopen the song and try again.";}
        Emit("imageList",result);
    }
    void Attachment(JsonObject request){
        var result=new JsonObject{["ticket"]=request["ticket"]?.DeepClone()};
        try{
            var kind=(string)request["kind"]!;
            if(kind is not ("images" or "riffs"))throw new InvalidDataException();
            var item=kind=="images"&&request["imageKey"]!=null
                ?song![kind]!.AsArray().First(i=>(string?)i?["imageKey"]==(string?)request["imageKey"])!
                :song![kind]![(int)request["index"]!]!;
            if(kind=="images"){
                var dir=(bool?)item["pending"]==true?ImageDir:imageRevision;
                var path=SongStore.Media(dir,(string)item["file"]!);
                if(dir==""||new FileInfo(path).Length>18000000)throw new InvalidDataException();
                result["image"]=Convert.ToBase64String(File.ReadAllBytes(path));
            }else{
                var path=item["devicePdf"] is JsonValue local?SongStore.Media(RiffRoot,(string)local!):
                    SongStore.Media(riffRevision,(string)item["file"]!);
                if(Path.GetExtension(path).Equals(".txt",StringComparison.OrdinalIgnoreCase))result["tab"]=File.ReadAllText(path);
                else{
                    result["image"]=RenderPdf(path,(int)request["page"]!,out var total);
                    result["pages"]=total;
                }
            }
        }catch(Exception e){Android.Util.Log.Warn("GuitarLab",e.Message);result["error"]="Attachment unavailable. Try syncing the library.";}
        Emit("attachment",result);
    }

    const int PhotoRequest=74;
    string? photoTarget;
    Uri? cameraOutput;
    void ChoosePhoto(string target){
        if(target is not ("rFile" or "songPhotoFile")||photoTarget!=null||song==null)return;
        photoTarget=target;
        var pick=new Intent(Intent.ActionGetContent);
        pick.SetType("image/*");
        pick.AddCategory(Intent.CategoryOpenable);
        var chooser=Intent.CreateChooser(pick,"Choose image");
        try{
            var capture=new Intent(MediaStore.ActionImageCapture);
            if(capture.ResolveActivity(PackageManager!)!=null){
                var output=Uri.Parse("content://"+PackageName+".capture/"+Guid.NewGuid().ToString("N")+".jpg")!;
                cameraOutput=output;
                capture.PutExtra(MediaStore.ExtraOutput,output);
                capture.ClipData=ClipData.NewRawUri("Photo",output);
                capture.AddFlags(Grants);
                chooser!.PutExtra(Intent.ExtraInitialIntents,new Android.OS.IParcelable[]{capture});
            }
            StartActivityForResult(chooser!,PhotoRequest);
        }catch(Exception){FinishPhoto(Result.Canceled,null);}
    }
    void FinishPhoto(Result code,Intent? intent){
        var camera=cameraOutput;
        var uri=intent?.Data??camera;
        if(camera!=null)RevokeUriPermission(camera,Grants);
        cameraOutput=null;
        var target=photoTarget;
        photoTarget=null;
        var owner=song;
        var photo=camera==null?null:Path.Combine(CacheDir!.AbsolutePath,"Camera",camera.LastPathSegment!);
        if(code!=Result.Ok||target==null||uri?.Scheme!="content"){
            if(File.Exists(photo))File.Delete(photo);
            return;
        }
        Queue(()=>{
            var path=Path.Combine(CacheDir!.AbsolutePath,Guid.NewGuid().ToString("N"));
            try{
                if(uri.Authority==PackageName+".capture"&&uri.ToString()!=camera?.ToString())throw new InvalidDataException();
                LibraryTree.Copy(ContentResolver!,uri,path,16000000);
                using var options=new Android.Graphics.BitmapFactory.Options{InJustDecodeBounds=true};
                Android.Graphics.BitmapFactory.DecodeFile(path,options);
                if(options.OutWidth<=0||options.OutHeight<=0||(long)options.OutWidth*options.OutHeight>60000000)
                    throw new InvalidDataException("Choose an image up to 60 megapixels.");
                var bytes=Convert.ToBase64String(File.ReadAllBytes(path));
                UI(()=>{
                    if(owner==song)web.EvaluateJavascript($"window.androidImage('{target}','{bytes}')",null);
                });
            }finally{File.Delete(path);if(File.Exists(photo))File.Delete(photo);}
        },_=>web.EvaluateJavascript($"window.androidImage('{target}',null)",null));
    }
}

// The camera receives a temporary grant for only one random JPEG in private cache.
[ContentProvider(new[]{"${applicationId}.capture"},Exported=false,GrantUriPermissions=true)]
public sealed class CaptureProvider:ContentProvider
{
    public override bool OnCreate()=>true;
    public override string GetType(Uri uri)=>"image/jpeg";
    public override Android.OS.ParcelFileDescriptor? OpenFile(Uri uri,string mode){
        var name=uri.LastPathSegment;
        if(name==null||!name.EndsWith(".jpg")||!Guid.TryParseExact(name[..^4],"N",out _))return null;
        var dir=Directory.CreateDirectory(Path.Combine(Context!.CacheDir!.AbsolutePath,"Camera"));
        var file=new Java.IO.File(Path.Combine(dir.FullName,name));
        return Android.OS.ParcelFileDescriptor.Open(file,Android.OS.ParcelFileDescriptor.ParseMode(mode));
    }
    public override Android.Database.ICursor? Query(Uri uri,string[]? projection,string? selection,string[]? args,string? order){
        var columns=projection??new[]{"_display_name","_size"};
        var cursor=new Android.Database.MatrixCursor(columns);
        var row=cursor.NewRow();
        foreach(var key in columns)row!.Add(key=="_display_name"?new Java.Lang.String(uri.LastPathSegment??"Photo.jpg"):null);
        return cursor;
    }
    public override int Delete(Uri uri,string? selection,string[]? args)=>0;
    public override Uri? Insert(Uri uri,ContentValues? values)=>null;
    public override int Update(Uri uri,ContentValues? values,string? selection,string[]? args)=>0;
}
