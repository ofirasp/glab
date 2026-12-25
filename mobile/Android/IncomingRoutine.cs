using Android.Content;
using Android.Widget;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using ContentUri=Android.Net.Uri;

namespace GuitarLab.Mobile;

public sealed partial class MainActivity
{
    bool routineReady, readingRoutine;
    record Incoming(Uri? Link,ContentUri? File);
    Incoming? pendingRoutine;

    protected override void OnNewIntent(Intent? intent)
    {
        base.OnNewIntent(intent);
        AcceptRoutine(intent);
        OfferRoutine();
    }

    void AcceptRoutine(Intent? intent)
    {
        if(intent==null || intent.Flags.HasFlag(ActivityFlags.LaunchedFromHistory))return;
        try {
            var data=intent.Data;
            if(intent.Action==Intent.ActionSend){
                data=intent.GetParcelableExtra(Intent.ExtraStream) as ContentUri;
                if(data==null && intent.ClipData?.ItemCount==1)data=intent.ClipData.GetItemAt(0)?.Uri;
            }else if(intent.Action!=Intent.ActionView)return;
            if(data?.Scheme=="content" && !string.IsNullOrEmpty(data.Authority)
                && intent.Flags.HasFlag(ActivityFlags.GrantReadUriPermission)){
                // Samsung sends an empty MIME type and an opaque MediaStore ID.
                // Check only system metadata here. File contents stay behind approval.
                if(intent.Action==Intent.ActionView && data.Authority=="media" &&
                    data.Path?.StartsWith("/external/file/",StringComparison.Ordinal)==true &&
                    (!Regex.IsMatch(data.Path,@"\A/external/file/[0-9]+\z") ||
                     !IsRoutineFile(ContentResolver!,data)))
                    throw new InvalidDataException();
                pendingRoutine=new(null,data);
            }else if(intent.Action==Intent.ActionView && Uri.TryCreate(data?.ToString(),UriKind.Absolute,out var link)
                && RoutineLinks.Accepts(link) && Regex.IsMatch(link.AbsolutePath,@"\A/r/(demo|[a-z0-9]{20})/?\z")){
                pendingRoutine=new(link,null);
            }else throw new InvalidDataException();
        }catch(System.Exception){RoutineError();}
    }

    void RoutineError()=>Toast.MakeText(this,"Cannot open this routine. Use a valid Guitar Lab link or .glroutine file.",ToastLength.Long)?.Show();

    void OfferRoutine()
    {
        if(!foreground || !routineReady || checkingAdult || readingRoutine || IsDestroyed || IsFinishing || pendingRoutine is not {} item)return;
        pendingRoutine=null;
        CheckAction(item.Link!=null?"routinePaste":"routineFile",null,()=>PreviewRoutine(item));
    }

    async void PreviewRoutine(Incoming item)
    {
        readingRoutine=true;
        try {
            var raw=item.Link!=null ? await RoutineLinks.ReadAsync(item.Link)
                : await Task.Run(()=>ReadRoutineFile(item.File!));
            if(string.IsNullOrWhiteSpace(raw))throw new InvalidDataException();
            // The shared routine dialog validates the schema and checks Pro before saving.
            if(!IsDestroyed && !IsFinishing)
                web.EvaluateJavascript("window.receiveRoutine("+JsonSerializer.Serialize(raw)+")",null);
        }catch(System.Exception){if(!IsDestroyed)RoutineError();}
        finally{readingRoutine=false;OfferRoutine();}
    }

    static bool IsRoutineFile(ContentResolver resolver,ContentUri uri) =>
        LibraryTree.Name(resolver,uri).EndsWith(".glroutine",StringComparison.OrdinalIgnoreCase);

    string ReadRoutineFile(ContentUri uri)
    {
        // File providers often use opaque content IDs. Check the actual display name.
        var resolver=ContentResolver!;
        if(!IsRoutineFile(resolver,uri))
            throw new InvalidDataException();
        using var stream=resolver.OpenInputStream(uri)??throw new InvalidDataException();
        var bytes=new byte[524288+1];
        int count=stream.ReadAtLeast(bytes,bytes.Length,throwOnEndOfStream:false);
        if(count==bytes.Length)throw new InvalidDataException();
        return new UTF8Encoding(false,true).GetString(bytes,0,count).TrimStart('\uFEFF');
    }
}
