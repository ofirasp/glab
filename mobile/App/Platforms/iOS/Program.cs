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
    protected override MauiApp CreateMauiApp() =>
        MauiApp.CreateBuilder().UseMauiApp<App>().Build();
}

public class App : Microsoft.Maui.Controls.Application
{
    protected override Window CreateWindow(IActivationState? activationState)
    {
        GuitarInput.Playback();
        var mic = new GuitarInput();
        var songs = new SongBridge();
        var view = new HybridWebView { HybridRoot = "wwwroot", DefaultFile = "index.html" };
        view.HandlerChanged += (_, _) =>
        {
            if (view.Handler?.PlatformView is WKWebView web)
            {
                var scripts = web.Configuration.UserContentController;
                scripts.AddScriptMessageHandler(mic, "guitarMic");
                scripts.AddScriptMessageHandler(songs, "songs");
            }
        };
        var window = new Window(new ContentPage
        {
            BackgroundColor = Color.FromArgb("#101827"),
            Content = view
        });
        window.Stopped += (_, _) => { mic.Stop(); songs.Pause(); };
        window.Resumed += (_, _) =>
        {
            GuitarInput.Playback();
            if (!AVFoundation.AVAudioSession.SharedInstance().SetActive(true, out var error))
                Console.Error.WriteLine(error?.LocalizedDescription);
            if (view.Handler?.PlatformView is WKWebView web)
                web.EvaluateJavaScript("window.invalidateToneAudio?.()", (_, _) => { });
        };
        window.Destroying += (_, _) => { mic.Stop(); songs.CloseSong(); };
        return window;
    }
}
