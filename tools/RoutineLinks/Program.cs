using System.Net;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.RateLimiting;

const string Base="https://bna.co.il/r/";
const int Limit=524288;
var builder=WebApplication.CreateBuilder(args);
builder.WebHost.ConfigureKestrel(o=>o.Limits.MaxRequestBodySize=Limit);
builder.Logging.AddFilter("Microsoft.AspNetCore",LogLevel.Warning);
builder.Services.AddRateLimiter(options=>{
    options.RejectionStatusCode=429;
    options.AddPolicy("create",ctx=>RateLimitPartition.GetFixedWindowLimiter(
        ctx.Connection.RemoteIpAddress?.ToString()??"unknown",
        _=>new FixedWindowRateLimiterOptions {PermitLimit=15,Window=TimeSpan.FromMinutes(1)}));
});
var app=builder.Build();
var root=app.Environment.ContentRootPath;
var store=Directory.CreateDirectory(Path.Combine(root,"App_Data","routines")).FullName;
var gate=new SemaphoreSlim(1);
var cleanup=DateTime.MinValue;
long used=0;
app.UsePathBase("/r");
app.UseRouting();
app.UseRateLimiter();
app.Use(async (ctx,next)=>{
    ctx.Response.Headers["X-Robots-Tag"]="noindex, nofollow, noarchive";
    ctx.Response.Headers["Referrer-Policy"]="no-referrer";
    ctx.Response.Headers["X-Content-Type-Options"]="nosniff";
    ctx.Response.Headers["Content-Security-Policy"]="default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; frame-ancestors 'none'";
    ctx.Response.Headers.CacheControl="no-store";
    if(!ctx.Request.IsHttps && !app.Environment.IsDevelopment()){ctx.Response.StatusCode=400;return;}
    await next();
});
app.MapPost("/api/routines",async Task<IResult>(HttpRequest request)=>{
    if(!request.HasJsonContentType())return Results.StatusCode(415);
    if(request.ContentLength>Limit)return Results.StatusCode(413);
    using var buffer=new MemoryStream();
    await request.Body.CopyToAsync(buffer);
    if(buffer.Length>Limit)return Results.StatusCode(413);
    var bytes=buffer.ToArray();
    if(!Routine.Valid(bytes))return Results.BadRequest();
    await gate.WaitAsync();
    try{
        if(DateTime.UtcNow>=cleanup){
            used=0;
            foreach(var file in new DirectoryInfo(store).EnumerateFiles("*.glroutine")){
                if(file.LastWriteTimeUtc<DateTime.UtcNow.AddDays(-90))file.Delete();
                else used+=file.Length;
            }
            cleanup=DateTime.UtcNow.AddHours(1);
        }
        if(used+bytes.Length>512L*1024*1024)return Results.StatusCode(507);
        var id=RandomNumberGenerator.GetString("abcdefghijklmnopqrstuvwxyz0123456789",20);
        var path=Path.Combine(store,id+".glroutine");
        await using(var file=new FileStream(path,FileMode.CreateNew,FileAccess.Write,FileShare.None))
            await file.WriteAsync(bytes);
        used+=bytes.Length;
        return Results.Json(new {url=Base+id},statusCode:201);
    }
    finally{gate.Release();}
}).RequireRateLimiting("create");
app.MapMethods("/brand.png",["GET","HEAD"],()=>Results.File(Path.Combine(root,"brand.png"),"image/png"));
app.MapMethods("/{id}/{action?}",["GET","HEAD"],async Task<IResult>(string id,string? action,HttpContext ctx)=>{
    if(action is not (null or "data" or "download"))return Results.NotFound();
    if(id!="demo"&&!Regex.IsMatch(id,@"\A[a-z0-9]{20}\z"))return Results.NotFound();
    var path=Path.Combine(id=="demo"?root:store,id+".glroutine");
    if(!File.Exists(path)||id!="demo"&&File.GetLastWriteTimeUtc(path)<DateTime.UtcNow.AddDays(-90))
        return Results.Text("This routine link is missing or expired. Ask the sender to share it again.",statusCode:404);
    var bytes=await File.ReadAllBytesAsync(path);
    if(action=="download")return Results.File(bytes,"application/octet-stream","GuitarLab.glroutine");
    if(action=="data")return Results.Bytes(bytes,"application/json");
    using var doc=JsonDocument.Parse(bytes);
    var steps=doc.RootElement.GetProperty("steps");
    var count=steps.GetArrayLength();
    int sec=steps.EnumerateArray().Sum(x=>x.GetProperty("seconds").GetInt32());
    var name=WebUtility.HtmlEncode(doc.RootElement.GetProperty("name").GetString());
    var summary=$"{count} {(count==1?"exercise":"exercises")} · {sec/60}:{sec%60:00} · Guitar Lab by Bina";
    var url=Base+id;
    return Results.Content($$"""
<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{{name}} · Guitar Lab by Bina</title>
<meta name="apple-itunes-app" content="app-id=6847599849, app-argument={{url}}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Guitar Lab by Bina">
<meta property="og:title" content="{{name}} · Guitar Lab">
<meta property="og:description" content="{{summary}}">
<meta property="og:url" content="{{url}}">
<meta property="og:image" content="{{Base}}brand.png">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Guitar Lab by Bina practice routine">
<meta name="twitter:card" content="summary_large_image">
<style>
*{box-sizing:border-box}body{margin:0;background:#0d1725;color:#f5f8ff;font:17px/1.45 system-ui;display:grid;place-items:center;min-height:100svh;padding:18px}
main{max-width:460px;background:#13243a;border:1px solid #304660;border-radius:22px;overflow:hidden;text-align:center}
img{width:100%}section{padding:0 24px 24px}h1{font-size:28px;line-height:1.2;overflow-wrap:anywhere;margin:16px 0 6px}
p{color:#b8cbe1;margin:6px 0 22px}a{color:#ffe19a}a:first-of-type{display:block;color:#13243a;background:#ffe19a;border-radius:12px;padding:14px;font-weight:700;text-decoration:none}
small{display:block;color:#b8cbe1;margin:14px 0}
</style></head><body><main><img src="/r/brand.png" alt="Guitar Lab by Bina"><section>
<h1 dir="auto">{{name}}</h1><p>{{summary}}</p>
<a href="{{url}}/download">Download routine</a>
<small>Open the downloaded file in Guitar Lab or choose Import in My Routines. Song files are not included.</small>
<a href="https://apps.apple.com/app/id6847599849">View on the App Store</a>
</section></main></body></html>
""","text/html; charset=utf-8");
});
app.Run();
