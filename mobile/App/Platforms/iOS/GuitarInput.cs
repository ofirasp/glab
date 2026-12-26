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

    // Web microphone operations run in order, including rapid open/close/open.
    // Requests, permission prompts and UI callbacks remain on the main thread.
    Task pending = Task.CompletedTask;
    int epoch;
    static readonly object sessionGate = new();
    static GuitarInput? sessionOwner;

    Task Enqueue(Action action) => pending = pending.ContinueWith(_ =>
    {
        using var pool = new NSAutoreleasePool();
        action();
    }, CancellationToken.None, TaskContinuationOptions.None, TaskScheduler.Default);

    public Func<bool>? OtherCaptureActive { get; init; }
    public bool Capturing => request != 0;

    public static bool ActivatePlayback()
    {
        lock (sessionGate)
        {
            sessionOwner = null;
            return ActivatePlaybackCore();
        }
    }

    static bool ActivatePlaybackCore()
    {
        var session = AVAudioSession.SharedInstance();
        var error = session.SetCategory(AVAudioSessionCategory.Playback, AVAudioSessionCategoryOptions.MixWithOthers);
        if (error == null && session.SetActive(true, out error)) return true;
        Console.Error.WriteLine(error?.LocalizedDescription);
        return false;
    }

    public static void Playback()
    {
        lock (sessionGate)
        {
            sessionOwner = null;
            PlaybackCore();
        }
    }

    static void PlaybackCore()
    {
        var error = AVAudioSession.SharedInstance().SetCategory(
            AVAudioSessionCategory.Playback, AVAudioSessionCategoryOptions.MixWithOthers);
        if (error != null) Console.Error.WriteLine(error.LocalizedDescription);
    }

    public void DidReceiveScriptMessage(WKUserContentController controller, WKScriptMessage message)
    {
        if (!message.FrameInfo.MainFrame || message.WebView is not WKWebView view) return;
        if (message.Name == "scalePlayback")
        {
            // Foreground activation can precede the audio route becoming available.
            if (!Capturing && OtherCaptureActive?.Invoke() != true &&
                UIKit.UIApplication.SharedApplication.ApplicationState == UIKit.UIApplicationState.Active)
                ActivatePlayback();
            return;
        }
        if (!int.TryParse(message.Body.ToString(), out int id)) return;
        Stop();
        if (id <= 0) return;
        web = view;
        request = id;
        _ = Start();
    }

    int generation;
    public bool Matching => listener!=null;
    Action<string>? listener;
    public void Match(LiveChords chords,Action<string> callback)
    {
        Stop();
        listener=callback;
        request=++generation;
        _=Start(chords);
    }

    public static bool RecordingMode()
    {
        lock (sessionGate)
        {
            sessionOwner = null;
            return RecordingModeCore();
        }
    }

    static bool RecordingModeCore()
    {
        var session=AVAudioSession.SharedInstance();
        return session.SetCategory(AVAudioSessionCategory.PlayAndRecord,
            AVAudioSessionCategoryOptions.DefaultToSpeaker |
            AVAudioSessionCategoryOptions.MixWithOthers)==null && session.SetActive(true,out _);
    }

    async Task Start(LiveChords? chords=null)
    {
        int ticket = Interlocked.Increment(ref epoch);
        try
        {
            var permission = await Permissions.RequestAsync<Permissions.Microphone>();
            if (epoch != ticket) return;
            if (permission != PermissionStatus.Granted) { Fail("denied"); return; }

            bool started = false;
            if (chords == null)
                await Enqueue(() => started = StartEngine(ticket, null));
            else
                started = StartEngine(ticket, chords);
            if (epoch != ticket) return;
            if (!started) { Fail("failed"); return; }
            if (chords != null) listener?.Invoke("ready"); else Send(-1);
        }
        catch (Exception error)
        {
            Console.Error.WriteLine(error.Message);
            if (epoch == ticket) Fail("failed");
        }
    }

    bool StartEngine(int ticket, LiveChords? chords)
    {
        lock (sessionGate)
        {
            if (Volatile.Read(ref epoch) != ticket) return false;
            sessionOwner = this;
            if (!RecordingModeCore()) return false;
        }
        if (Volatile.Read(ref epoch) != ticket) return false;
        engine = new AVAudioEngine();
        var node = engine.InputNode;
        var format = node.GetBusOutputFormat(0);
        if (format.ChannelCount == 0 || format.SampleRate < 8000 || format.Interleaved)
        return false;
        var detector = new GuitarPitch(format.SampleRate);
        var samples = new float[4096];
        Action<double> report = hz => MainThread.BeginInvokeOnMainThread(() =>
        {
            if (epoch == ticket) Send((int)Math.Round(hz * 100));
        });
        Action<string> heard=name=>MainThread.BeginInvokeOnMainThread(()=>{
            if(epoch==ticket)listener?.Invoke(name);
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
        if (!engine.StartAndReturnError(out _)) return false;
        return true;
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
        Interlocked.Increment(ref epoch);
        bool background = web != null;
        listener=null;
        request = 0;
        web = null;
        if (background) _ = Enqueue(StopEngine);
        else StopEngine();
    }

    void StopEngine()
    {
        var old = engine;
        engine = null;
        try
        {
            if (tapped) old?.InputNode.RemoveTapOnBus(0);
            old?.Stop();
        }
        catch (Exception error) { Console.Error.WriteLine(error.Message); }
        finally
        {
            tapped = false;
            old?.Dispose();
            lock (sessionGate)
            {
                // A song, calibration or exercise may already own the shared session.
                if (sessionOwner == this)
                {
                    sessionOwner = null;
                    PlaybackCore();
                }
            }
        }
    }
}
