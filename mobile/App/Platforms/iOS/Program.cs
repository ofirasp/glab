using AVFoundation;
using WebKit;
using Foundation;
using UIKit;

namespace GuitarLab.Mobile;

public static class Program
{
    static void Main(string[] args) => UIApplication.Main(args, null, typeof(AppDelegate));
}

[Register("AppDelegate")]
public class AppDelegate : MauiUIApplicationDelegate
{
    public override bool ContinueUserActivity(UIApplication app, NSUserActivity activity, UIApplicationRestorationHandler restorationHandler)
    {
        if (activity.ActivityType=="NSUserActivityTypeBrowsingWeb" &&
            Uri.TryCreate(activity.WebPageUrl?.AbsoluteString,UriKind.Absolute,out var uri) && RoutineLinks.Accepts(uri)){
            _=RoutineFiles.ReceiveLink(uri);
            return true;
        }
        return base.ContinueUserActivity(app,activity,restorationHandler);
    }

    public override bool OpenUrl(UIApplication app, NSUrl url, NSDictionary options)
    {
        if (!url.IsFileUrl || !string.Equals(Path.GetExtension(url.Path), ".glroutine", StringComparison.OrdinalIgnoreCase)) return false;
        RoutineFiles.Receive(url);
        return true;
    }
    protected override MauiApp CreateMauiApp() =>
        MauiApp.CreateBuilder().UseMauiApp<App>().Build();
}

public class App : Microsoft.Maui.Controls.Application
{
    protected override Window CreateWindow(IActivationState? activationState)
    {
        GuitarInput.Playback();
        var songs = new SongBridge();
        var mic = new GuitarInput { OtherCaptureActive = () => songs.Capturing };
        var view = new HybridWebView { HybridRoot = "wwwroot", DefaultFile = "index.html" };
        view.HandlerChanged += (_, _) =>
        {
            if (view.Handler?.PlatformView is WKWebView web)
            {
                var scripts = web.Configuration.UserContentController;
                scripts.AddScriptMessageHandler(mic, "guitarMic");
                scripts.AddScriptMessageHandler(mic, "scalePlayback");
                scripts.AddScriptMessageHandler(songs, "songs");
            }
        };
        var window = new Window(new ContentPage
        {
            BackgroundColor = Color.FromArgb("#101827"),
            Content = view
        });
        int recovery = 0;
        bool destroyed = false;
        void Invalidate(bool pause = false)
        {
            if (!destroyed && view.Handler?.PlatformView is WKWebView web)
                web.EvaluateJavaScript(pause
                    ? "window.invalidateToneAudio?.();window.pauseScalePlayback?.()"
                    : "window.invalidateToneAudio?.()", (_, _) => { });
        }
        async void Restore()
        {
            if (destroyed || UIApplication.SharedApplication.ApplicationState != UIApplicationState.Active) return;
            RoutineFiles.Poll();
            int ticket = ++recovery;
            Invalidate();
            // Other apps may still own the output during the first activation callback.
            foreach (int delay in new[] { 0, 200, 500, 1000 })
            {
                if (delay > 0) await Task.Delay(delay);
                if (ticket != recovery || UIApplication.SharedApplication.ApplicationState != UIApplicationState.Active
                    || mic.Capturing || songs.Capturing) return;
                if (GuitarInput.ActivatePlayback()) return;
            }
        }
        void PauseAudio()
        {
            if (destroyed) return;
            recovery++;
            mic.Stop();
            songs.Pause();
            Invalidate(pause: true);
        }
        var interruption = AVAudioSession.Notifications.ObserveInterruption((_, args) =>
        {
            bool began = args.InterruptionType == AVAudioSessionInterruptionType.Began;
            MainThread.BeginInvokeOnMainThread(() => { if (began) PauseAudio(); else Restore(); });
        });
        var reset = AVAudioSession.Notifications.ObserveMediaServicesWereReset((_, _) =>
            MainThread.BeginInvokeOnMainThread(() => { PauseAudio(); Restore(); }));
        window.Stopped += (_, _) => PauseAudio();
        window.Activated += (_, _) => { songs.RefreshPlan(); Restore(); };
        window.Destroying += (_, _) =>
        {
            destroyed = true;
            recovery++;
            interruption.Dispose();
            reset.Dispose();
            mic.Stop();
            songs.StopPlans();
            songs.CloseSong();
        };
        return window;
    }
}
