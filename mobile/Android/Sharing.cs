using Android.Content;
using System.Text.Json.Nodes;
using Path=System.IO.Path;

namespace GuitarLab.Mobile;

public sealed partial class MainActivity
{
    async void ShareAction(string action,JsonNode? value)
    {
        void Notify(string script){if(!IsDestroyed)web.EvaluateJavascript(script,null);}
        bool score=action=="scoreShare";
        try{
            if(!HasPro&&!score)throw new InvalidOperationException();
            if(action=="routinePaste"){
                var json=await RoutineLinks.ReadAsync(new Uri((string)value!));
                if(HasPro)Notify("window.receiveRoutine("+System.Text.Json.JsonSerializer.Serialize(json)+")");
                return;
            }
            var intent=new Intent(Intent.ActionSend);
            string? link=null;
            if(action=="routineLink"){
                link=await RoutineLinks.CreateAsync((string)value!);
                intent.SetType("text/plain");
            }else{
                var dir=Directory.CreateDirectory(Path.Combine(CacheDir!.AbsolutePath,"exports"));
                foreach(var old in dir.GetFiles())
                    if(old.LastWriteTimeUtc<DateTime.UtcNow.AddDays(-1))old.Delete();
                var path=Path.Combine(dir.FullName,Guid.NewGuid().ToString("N")+(score?".png":".pdf"));
                if(score){
                    var image=Convert.FromBase64String((string)value!["png"]!);
                    await File.WriteAllBytesAsync(path,image);
                    intent.SetType("image/png");
                    if((bool?)value["progress"]==true)link="https://guitar-lab-by-bina.ofiras411975.chatgpt.site/";
                    else if(HasPro&&(string?)value["routine"] is string routine){
                        try{link=await RoutineLinks.CreateAsync(routine);}catch(System.Exception){ /* Share just the score. */ }
                    }
                }else{
                    if(song==null||(string?)value!["id"]!=(string?)song["id"]||(string?)value["key"]!=sheetKey)
                        throw new InvalidOperationException();
                    var source=sheetPath??MediaFile("chords.pdf");
                    await Task.Run(()=>File.Copy(source,path));
                    intent.SetType("application/pdf");
                }
                var uri=AndroidX.Core.Content.FileProvider.GetUriForFile(this,PackageName+".sharing",new Java.IO.File(path));
                intent.PutExtra(Intent.ExtraStream,uri);
                intent.AddFlags(ActivityFlags.GrantReadUriPermission);
            }
            if(IsDestroyed)return;
            if(link!=null)intent.PutExtra(Intent.ExtraText,link);
            StartActivity(Intent.CreateChooser(intent,"Share"));
            if(score)Notify(link==null?"window.scoreShareDone(true,false)":"window.scoreShareDone(true,true)");
        }catch(System.Exception){
            if(score)Notify("window.scoreShareDone(false)");
            else if(action=="routinePaste")Notify("window.receiveRoutine('')");
            else if(action=="routineLink")Notify("window.routineShareError()");
            else if(!IsDestroyed)Emit("error","Unable to share the current PDF.");
        }finally{
            if(action=="routineLink")Notify("window.routineShareDone()");
        }
    }
}
