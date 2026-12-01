using System.Text.Json;

public static class AppUpdateStatus
{
    public static void MapEndpoints(WebApplication app)
    {
        app.MapGet("/api/app-update",()=>{
            var path=Environment.GetEnvironmentVariable("GUITAR_RELEASE_RECORD")??Path.Combine(AppContext.BaseDirectory,"pi-app-release.json");
            if(!File.Exists(path))return Results.NotFound(new{message="This Pi version has no update record."});
            try{
                using var document=JsonDocument.Parse(File.ReadAllText(path));
                return Results.Json(document.RootElement.Clone());
            }catch(Exception error) when(error is IOException or JsonException){return Results.StatusCode(503);}
        });
    }
}
