using AVFoundation;
using Foundation;
using WebKit;
using System.Runtime.InteropServices;

namespace GuitarLab.Mobile;

sealed class GuitarInput : NSObject, IWKScriptMessageHandler
{
    AVAudioEngine? engine;
    WKWebView? web;
    int request;
    bool tapped;

    public static void Playback()
    {
        var error = AVAudioSession.SharedInstance().SetCategory(
            AVAudioSessionCategory.Playback, AVAudioSessionCategoryOptions.MixWithOthers);
        if (error != null) Console.Error.WriteLine(error.LocalizedDescription);
    }

    public void DidReceiveScriptMessage(WKUserContentController controller, WKScriptMessage message)
    {
        if (!message.FrameInfo.MainFrame || message.WebView is not WKWebView view) return;
        if (!int.TryParse(message.Body.ToString(), out int id)) return;
        Stop();
        if (id <= 0) return;
        web = view;
        request = id;
        _ = Start(id);
    }

    int generation;
    public bool Matching => listener!=null;
    Action<string>? listener;
    public void Match(LiveChords chords,Action<string> callback)
    {
        Stop();
        listener=callback;
        request=++generation;
        _=Start(request,chords);
    }

    public static bool RecordingMode()
    {
        var session=AVAudioSession.SharedInstance();
        return session.SetCategory(AVAudioSessionCategory.PlayAndRecord,
            AVAudioSessionCategoryOptions.DefaultToSpeaker |
            AVAudioSessionCategoryOptions.MixWithOthers)==null && session.SetActive(true,out _);
    }

    async Task Start(int id, LiveChords? chords=null)
    {
        try
        {
            var permission = await Permissions.RequestAsync<Permissions.Microphone>();
            if (request != id) return;
            if (permission != PermissionStatus.Granted) { Fail("denied"); return; }

            if (!RecordingMode()) { Fail("failed"); return; }

            engine = new AVAudioEngine();
            var node = engine.InputNode;
            var format = node.GetBusOutputFormat(0);
            if (format.ChannelCount == 0 || format.SampleRate < 8000 || format.Interleaved)
            { Fail("failed"); return; }
            var detector = new GuitarPitch(format.SampleRate);
            var samples = new float[4096];
            Action<double> report = hz => MainThread.BeginInvokeOnMainThread(() =>
            {
                if (request == id) Send((int)Math.Round(hz * 100));
            });
            Action<string> heard=name=>MainThread.BeginInvokeOnMainThread(()=>{
                if(request==id)listener?.Invoke(name);
            });
            var rate=format.SampleRate;
            node.InstallTapOnBus(0, 1024, format, (buffer, time) =>
            {
                if (buffer.FloatChannelData == IntPtr.Zero) return;
                var ptr = Marshal.ReadIntPtr(buffer.FloatChannelData);
                int remaining = (int)buffer.FrameLength;
                while (remaining > 0)
                {
                    int n = Math.Min(samples.Length, remaining);
                    Marshal.Copy(ptr, samples, 0, n);
                    if(chords!=null) chords.Feed(samples.AsSpan(0,n),rate,heard);
                    else detector.Feed(samples.AsSpan(0,n), report);
                    remaining -= n;
                    ptr += n * sizeof(float);
                }
            });
            tapped = true;
            engine.Prepare();
            if (!engine.StartAndReturnError(out _)) { Fail("failed"); return; }
            if(chords!=null)listener?.Invoke("ready");else Send(-1);
        }
        catch (Exception error)
        {
            Console.Error.WriteLine(error.Message);
            if (request == id) Fail("failed");
        }
    }

    void Send(int value) => web?.EvaluateJavaScript($"window.guitarInput?.({request},{value})", (_, _) => { });
    void Fail(string reason)
    {
        listener?.Invoke(reason);
        Send(reason == "denied" ? -2 : -3);
        Stop();
    }

    public void Stop()
    {
        if (request == 0) return;
        listener=null;
        request = 0;
        web = null;
        if (tapped) engine?.InputNode.RemoveTapOnBus(0);
        tapped = false;
        engine?.Stop();
        engine?.Dispose();
        engine = null;
        Playback();
    }
}
