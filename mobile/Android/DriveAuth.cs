using Android.App;
using Android.Content;
using Android.Gms.Auth.Api.Identity;
using Android.Gms.Common.Apis;
using Android.Gms.Extensions;
using System.Text.Json.Nodes;
using Uri=Android.Net.Uri;

namespace GuitarLab.Mobile;

public sealed partial class MainActivity
{
    const int DriveConsent=72,DrivePick=73;
    void PickDrive(){
        var intent=new Intent(Intent.ActionOpenDocument);
        intent.AddCategory(Intent.CategoryOpenable);
        intent.SetType("*/*");
        intent.PutExtra(Intent.ExtraMimeTypes,new[]{"audio/mpeg","application/pdf","text/plain"});
        intent.PutExtra(Intent.ExtraAllowMultiple,true);
        try{StartActivityForResult(intent,DrivePick);}
        catch(ActivityNotFoundException){Emit("fileFailure","No Android file picker available.");}
    }
    sealed record SelectedFile(string Name,Uri Source);
    void DriveFiles(Result code,Intent? data){
        if(code!=Result.Ok||data==null)return;
        Emit("fileLoading",null);
        Queue(()=>{
            var clips=data.ClipData;
            var files=new List<(string Name,Uri Source)>();
            for(int i=0;i<(clips?.ItemCount??1);i++){
                var uri=clips==null?data.Data:clips.GetItemAt(i)?.Uri;
                if(uri?.Scheme!="content")throw new IOException("Choose a file from Drive or Files.");
                files.Add((LibraryTree.Name(ContentResolver!,uri),uri));
            }
            var track=SongFolder<SelectedFile>.FromSelection(files.Select(f=>new SelectedFile(f.Name,f.Source)),f=>f.Name);
            var results=new JsonArray();
            long left=500L*1024*1024;
            void Copy(SelectedFile file,string path,long limit){
                LibraryTree.Copy(ContentResolver!,file.Source,path,Math.Min(limit,left));
                left-=new FileInfo(path).Length;
            }
            JsonObject StageFile(int kind,SelectedFile file)=>StageRecording(kind,file.Name,(path,limit)=>Copy(file,path,limit));
            var audio=StageFile(PickMp3,track.Audio);
            results.Add(audio);
            if(track.Sheet!=null)results.Add(StageFile(PickPdf,track.Sheet));
            if(track.Lyrics!=null)results.Add(StageFile(PickText,track.Lyrics));
            if(track.Backing!=null){
                var path=Path.Combine(Stage,"backing.mp3");
                Copy(track.Backing,path,left);
                AndroidAnalysis.Duration(path);
                audio["backing"]=track.Backing.Name;
            }
            if(track.Simple!=null){
                var path=Path.Combine(Stage,"simple.pdf");
                Copy(track.Simple,path,left);
                AndroidAnalysis.Pages(path);
            }
            UI(()=>Emit("driveFiles",results));
        },message=>Emit("fileFailure",message));
    }
    const string DriveScope="https://www.googleapis.com/auth/drive.file";
    bool DriveLinked=>Prefs.Contains("driveRoot");
    JsonObject? driveEdits;
    string? driveToken;
    long refreshAt;
    static readonly Uri NewDrive=Uri.Parse("drive://files")!;
    AuthorizationResult RequestDriveAccess(){
        var request=AuthorizationRequest.InvokeBuilder()!.SetRequestedScopes(new List<Scope>{new Scope(DriveScope)})!.Build();
        try{
            return Identity.GetAuthorizationClient(this)!.Authorize(request!)!.AsAsync<AuthorizationResult>()
                .WaitAsync(TimeSpan.FromSeconds(40)).GetAwaiter().GetResult();
        }catch(System.Exception ex){
            Android.Util.Log.Warn("GuitarLab","Drive authorization failed: "+ex.GetType().Name);
            throw new IOException("Google Drive sign-in failed. Check your connection and the app’s Google authorization settings.");
        }
    }
    string AccessToken(){
        if(driveToken!=null && Android.OS.SystemClock.ElapsedRealtime()<refreshAt)return driveToken;
        return Remember(RequestDriveAccess());
    }
    string Remember(AuthorizationResult result){
        if(result.HasResolution||string.IsNullOrEmpty(result.AccessToken))throw new IOException("Reconnect Google Drive in Settings.");
        refreshAt=Android.OS.SystemClock.ElapsedRealtime()+45*60*1000;
        return driveToken=result.AccessToken;
    }
    void ConnectDrive(JsonObject? edits){
        Queue(()=>{
            var result=RequestDriveAccess();
            if(!result.HasResolution){Remember(result);SyncLibrary("choose",edits,NewDrive);return;}
            UI(()=>{
                driveEdits=edits;
                try{StartIntentSenderForResult(result.PendingIntent!.IntentSender,DriveConsent,null,0,0,0);}
                catch(System.Exception){driveEdits=null;Emit("error","Could not open Google sign-in.");}
            });
        });
    }
    void DriveResult(Result code,Intent? data){
        var edits=driveEdits;driveEdits=null;
        if(code!=Result.Ok||data==null){Emit("cancel",null);return;}
        Queue(()=>{
            Remember(Identity.GetAuthorizationClient(this)!.GetAuthorizationResultFromIntent(data)!);
            SyncLibrary("choose",edits,NewDrive);
        });
    }
    void DisconnectDrive(){
        Queue(()=>{
            if(!DriveLinked){UI(()=>Emit("cancel",null));return;}
            if(!Prefs.Edit()!.Remove("driveRoot")!.Remove("key")!.Remove("label")!.Commit())
                throw new IOException("Could not disconnect Drive.");
            driveToken=null;
            UI(()=>{CloudState();Command("list",null);Emit("done",new JsonObject{["imported"]=0,["skipped"]=0});});
        });
    }
}
