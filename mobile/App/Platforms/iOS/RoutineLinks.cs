using System.Text;

namespace GuitarLab.Mobile;

static class RoutineLinks
{
    const string Base="https://bna.co.il/r/";
    const int Limit=524288;
    static readonly UTF8Encoding Utf8=new(false,true);
    static readonly Lazy<HttpClient> Client=new(()=>new HttpClient(new HttpClientHandler { AllowAutoRedirect=false, UseCookies=false })
        { Timeout=TimeSpan.FromSeconds(15), MaxResponseContentBufferSize=Limit });

    public static bool Accepts(Uri uri) =>
        uri.IsAbsoluteUri && uri.Scheme=="https" && uri.IdnHost=="bna.co.il" && uri.IsDefaultPort &&
        uri.UserInfo.Length==0 && uri.AbsolutePath.StartsWith("/r/",StringComparison.Ordinal) &&
        uri.AbsolutePath.Length>3;

    static bool ShortPath(string path) =>
        System.Text.RegularExpressions.Regex.IsMatch(path,@"^/r/[a-z0-9]{20}$");

    public static async Task<string> CreateAsync(string json)
    {
        if(Utf8.GetByteCount(json)>Limit)throw new InvalidDataException();
        using var content=new StringContent(json,Utf8,"application/json");
        using var response=await Client.Value.PostAsync(Base+"api/routines",content);
        response.EnsureSuccessStatusCode();
        using var doc=System.Text.Json.JsonDocument.Parse(await response.Content.ReadAsByteArrayAsync());
        var url=doc.RootElement.GetProperty("url").GetString();
        if(!Uri.TryCreate(url,UriKind.Absolute,out var uri)||!Accepts(uri)||
           !ShortPath(uri.AbsolutePath)||url!=Base+uri.AbsolutePath[3..])throw new InvalidDataException();
        return url;
    }

    public static async Task<string> ReadAsync(Uri uri)
    {
        if(!Accepts(uri))throw new InvalidDataException();
        var path=uri.AbsolutePath.TrimEnd('/');
        if(path is "/r/v1" or "/r/v2"){
            var payload=path=="/r/v1" ? uri.Fragment.TrimStart('#') :
                uri.Query.TrimStart('?').Split('&').SingleOrDefault(q=>q.StartsWith("routine=",StringComparison.Ordinal))?[8..];
            if(string.IsNullOrEmpty(payload)||payload.Length>6100)throw new InvalidDataException();
            var data=Uri.UnescapeDataString(payload).Trim().Replace('-','+').Replace('_','/');
            if(data.Length is <2 or >2000)throw new InvalidDataException();
            return Utf8.GetString(Convert.FromBase64String(data.PadRight((data.Length+3)/4*4,'=')));
        }
        if(ShortPath(path)||path=="/r/demo")uri=new Uri("https://bna.co.il"+path+"/data");
        return Utf8.GetString(await Client.Value.GetByteArrayAsync(uri));
    }
}
