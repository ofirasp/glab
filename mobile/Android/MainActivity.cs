using Android.App;
using Android.Content.PM;
using Android.OS;
using Android.Views;
using Android.Webkit;
using System.Text.Json.Nodes;
using WebView = Android.Webkit.WebView;

namespace GuitarLab.Mobile;

[IntentFilter(["android.intent.action.VIEW"],Categories=["android.intent.category.DEFAULT","android.intent.category.BROWSABLE"],
    DataScheme="https",DataHost="bna.co.il",DataPathPattern="/r/....................",AutoVerify=true)]
[IntentFilter(["android.intent.action.VIEW"],Categories=["android.intent.category.DEFAULT","android.intent.category.BROWSABLE"],
    DataScheme="https",DataHost="bna.co.il",DataPath="/r/demo",AutoVerify=true)]
[IntentFilter(["android.intent.action.VIEW","android.intent.action.SEND"],Categories=["android.intent.category.DEFAULT"],
    DataMimeTypes=["application/vnd.guitarlab.routine","application/octet-stream"])]
// Samsung My Files may omit the MIME type for unknown extensions. Its Downloads
// view uses numeric MediaStore IDs, so validate the display name before reading.
[IntentFilter(["android.intent.action.VIEW"],Categories=["android.intent.category.DEFAULT"],
    DataScheme="content",DataHost="media",DataPathPrefix="/external/file/",DataMimeType="*/*")]
[Activity(MainLauncher=true, LaunchMode=LaunchMode.SingleTask, Exported=true, ConfigurationChanges=ConfigChanges.Orientation |
    ConfigChanges.ScreenSize | ConfigChanges.ScreenLayout | ConfigChanges.KeyboardHidden |
    ConfigChanges.SmallestScreenSize)]
public sealed partial class MainActivity : Activity
{
    WebView web = null!;
    const string Origin = "file:///android_asset/wwwroot/";
    bool foreground;

    protected override void OnCreate(Bundle? state)
    {
        base.OnCreate(state);
        // Start the worker pool before billing starts its timeout timer. On Mono, the
        // first Add Song job can otherwise block the UI during thread pool initialization.
        ThreadPool.QueueUserWorkItem(static _ => { });
        web = new WebView(this);
        web.SetBackgroundColor(Android.Graphics.Color.Rgb(16,24,39));
        web.Settings.JavaScriptEnabled = true;
        web.Settings.DomStorageEnabled = true;
        web.Settings.BlockNetworkLoads = true;
        web.Settings.AllowFileAccess = false;
        web.Settings.AllowContentAccess = false;
        web.Settings.MediaPlaybackRequiresUserGesture = false;
        web.SetWebChromeClient(new WebChromeClient());
        web.SetWebViewClient(new LocalContent(this));

#if DEBUG
        WebView.SetWebContentsDebuggingEnabled(true);
#endif
        var root = new Android.Widget.FrameLayout(this);
        root.SetBackgroundColor(Android.Graphics.Color.Rgb(16,24,39));
        root.AddView(web);
        SetContentView(root);
        root.SetOnApplyWindowInsetsListener(new Insets());
        if(state==null)AcceptRoutine(Intent);
        web.Post(()=>web.LoadUrl(Origin+"index.html"));
    }

    sealed class Insets : Java.Lang.Object, View.IOnApplyWindowInsetsListener
    {
        public WindowInsets OnApplyWindowInsets(View? v, WindowInsets? insets)
        {
            if (OperatingSystem.IsAndroidVersionAtLeast(30)) {
                var edges=insets!.GetInsets(WindowInsets.Type.SystemBars() | WindowInsets.Type.DisplayCutout() | WindowInsets.Type.Ime());
                v!.SetPadding(edges.Left,edges.Top,edges.Right,edges.Bottom);
            }
            return insets!;
        }
    }

    // Never expose the native bridge to a remote document, including iframe requests.
    sealed class LocalContent(MainActivity host) : WebViewClient
    {
        // Serve only bundled scale loops on a virtual HTTPS origin. Keep file
        // access disabled and never forward missing tracks to the network.
        public override WebResourceResponse? ShouldInterceptRequest(WebView? view, IWebResourceRequest? request)
        {
            if(request?.Url?.Host!="appassets.androidplatform.net")return base.ShouldInterceptRequest(view,request);
            var path=request.Url.Path??"";
            if(request.Method=="GET" && System.Text.RegularExpressions.Regex.IsMatch(path,
                @"\A/loops/(major|minor)-([0-9]|1[01])\.mp3\z")){
                try{
                    var audio=host.Assets!.Open("wwwroot"+path);
                    return new WebResourceResponse("audio/mpeg",null,200,"OK",
                        new Dictionary<string,string>{{"Access-Control-Allow-Origin","null"}},audio);
                }catch(Java.IO.IOException){ /* Return a local 404 below. */ }
            }
            return new WebResourceResponse("text/plain","utf-8",404,"Not Found",
                new Dictionary<string,string>{{"Access-Control-Allow-Origin","null"}},Stream.Null);
        }
        public override bool ShouldOverrideUrlLoading(WebView? view, IWebResourceRequest? request) =>
            request?.Url?.ToString()!=Origin+"index.html";
        public override void OnPageFinished(WebView? view, string? url)
        {
            base.OnPageFinished(view,url);
            if(url!=Origin+"index.html")return;
            var ports=view!.CreateWebMessageChannel()!;
            host.channel?.Close();
            host.channel=ports[0];
            ports[0].SetWebMessageCallback(new Bridge(host));
            view.PostWebMessage(new WebMessage("ready",new[]{ports[1]}), Android.Net.Uri.Parse("*")!);
            Android.Util.Log.Info("GuitarLab","Loaded "+url);
        }
    }

    WebMessagePort? channel;
    sealed class Bridge(MainActivity host) : WebMessagePort.WebMessageCallback
    {
        public override void OnMessage(WebMessagePort? port, WebMessage? packet) {
            if(packet?.Data is not string message)return;
            if(host.IsDestroyed || host.IsFinishing)return;
            try {
                var cmd=JsonNode.Parse(message)!;
                host.CheckAction((string)cmd["action"]!,cmd["value"]);
            } catch(System.Exception error) {
                Android.Util.Log.Warn("GuitarLab",error.ToString());
                host.Emit("error","Could not complete this action.");
            }
        }
    }

    void Emit(string type, JsonNode? data) {
        var ev=new JsonObject { ["type"]=type, ["data"]=data };
        web.EvaluateJavascript($"window.songEvent?.({ev.ToJsonString()})",null);
    }

    protected override void OnResume(){
        base.OnResume();foreground=true;web.OnResume();OfferRoutine();if(billing!=null)RefreshPlans();
    }
    protected override void OnPause(){
        foreground=false;
        PauseSong(); if(pending==null)StopRecording();
        web.EvaluateJavascript("window.androidPause?.()",null);
        web.OnPause();base.OnPause();
    }
    protected override void OnDestroy(){
        CloseSong();StopRecording();channel?.Close();billing?.EndConnection();web.Destroy();
        base.OnDestroy();
    }
    public override void OnBackPressed() => web.EvaluateJavascript("window.androidBack?.()",null);
}
