using Android.Content.PM;
using Android.Media;
using System.Text.Json.Nodes;

namespace GuitarLab.Mobile;

public sealed partial class MainActivity
{
    const string MicPermission=Android.Manifest.Permission.RecordAudio;
    const int RequestMic=7;
    int micSession;
    Action<bool>? pending;
    readonly SemaphoreSlim micLock=new(1);

    void StopRecording(){
        pending=null;Interlocked.Increment(ref micSession);
    }
    public override void OnRequestPermissionsResult(int requestCode,string[] permissions,Permission[] grantResults)
    {
        base.OnRequestPermissionsResult(requestCode,permissions,grantResults);
        if(requestCode!=RequestMic)return;
        var callback=pending;pending=null;
        callback?.Invoke(grantResults.Length>0 && grantResults[0]==Permission.Granted);
    }
    void Capture(string action,JsonNode? request)
    {
        StopRecording();
        if(request==null || (action=="mic" && (int)request==0))return;
        var ticket=micSession;
        bool tuner=action=="mic",practice=action=="practice";
        int id=tuner?(int)request:(int?)request["id"]??0;
        void Report(string sample) => RunOnUiThread(()=>{
            if(ticket!=micSession || IsDestroyed)return;
            if(tuner){
                int value=sample switch {"ready"=>-1,"denied"=>-2,"failed"=>-3,_=>int.Parse(sample)};
                web.EvaluateJavascript($"window.guitarInput?.({id},{value})",null);
            } else if(practice)Emit("practice",new JsonObject{["id"]=id,["sample"]=sample});
            else Emit("heard",sample);
        });
        LiveChords? matcher=null;
        if(!tuner){
            var names=request["names"]!.AsArray().Take(128).Select(n=>(string)n!).ToArray();
            int shift=Math.Clamp((int?)request["shift"]??0,-12,12);
            if(!practice && LiveChords.Candidates(names,shift).Count==0){Report("unsupported");return;}
            matcher=new LiveChords(names,shift,practice,Math.Clamp((double?)request["threshold"]??.004,.001,.02),practice && (bool?)request["clean"]==true);
        }
        void Start(bool granted){
            if(!granted){Report("denied");return;}
            _=Task.Run(async()=>{
                await micLock.WaitAsync();
                try{
                    if(ticket!=Volatile.Read(ref micSession))return;
                    const int rate=44100;
                    int size=AudioRecord.GetMinBufferSize(rate,ChannelIn.Mono,Encoding.Pcm16bit);
                    if(size<1){Report("failed");return;}
                    using var recorder=new AudioRecord(AudioSource.Mic,rate,ChannelIn.Mono,Encoding.Pcm16bit,Math.Max(size,8192));
                    recorder.StartRecording();
                    if(recorder.RecordingState!=RecordState.Recording){Report("failed");return;}
                    Report("ready");
                    var pitch=new GuitarPitch(rate);
                    var pcm=new short[1024];var block=new float[pcm.Length];
                    while(ticket==Volatile.Read(ref micSession)){
                        int count=recorder.Read(pcm,0,pcm.Length);
                        if(count<=0){Report("failed");break;}
                        for(int i=0;i<count;i++)block[i]=pcm[i]/32768f;
                        if(matcher!=null)matcher.Feed(block.AsSpan(0,count),rate,Report);
                        else pitch.Feed(block.AsSpan(0,count),hz=>Report(((int)Math.Round(hz*100)).ToString()));
                    }
                    recorder.Stop();
                }catch(System.Exception e){Android.Util.Log.Warn("GuitarLab",e.Message);Report("failed");}
                finally{micLock.Release();}
            });
        }
        if(CheckSelfPermission(MicPermission)==Permission.Granted)Start(true);
        else {pending=Start;RequestPermissions([MicPermission],RequestMic);}
    }
}
