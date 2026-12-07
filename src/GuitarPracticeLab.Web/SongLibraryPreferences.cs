using System.Text.Json;

public static partial class SongLibrary
{
    public sealed record LibraryUse(bool Favourite=false,DateTimeOffset? LastPlayed=null);
    public sealed record FavouriteEdit(bool? Favourite);
    public sealed record LibraryOrderEdit(string Order);
    static string LibraryUsePath(Guid id)=>Path.Combine(Folder(id),"library-use.json");
    static string LibraryOrderPath=>Path.Combine(Root,".library-order.json");
    static LibraryUse ReadLibraryUse(Guid id)=>File.Exists(LibraryUsePath(id))
        ? JsonSerializer.Deserialize<LibraryUse>(File.ReadAllText(LibraryUsePath(id)),Json)??new():new();
    static async Task WriteLibraryPreference<T>(string path,T value)
    {
        string temporary=path+".tmp";
        try{await File.WriteAllTextAsync(temporary,JsonSerializer.Serialize(value,Json));File.Move(temporary,path,true);}
        finally{if(File.Exists(temporary))File.Delete(temporary);}
    }
    public static void MapLibraryPreferencesEndpoints(WebApplication app)
    {
        var api=app.MapGroup("/api/song-library");
        api.AddEndpointFilter(async(context,next)=>{
            var request=context.HttpContext.Request;
            if(!HttpMethods.IsGet(request.Method)){
                string origin=request.Headers.Origin.ToString(),own=request.Scheme+"://"+request.Host;
                if(request.Headers["Sec-Fetch-Site"]=="cross-site"||origin.Length>0&&!string.Equals(origin,own,StringComparison.OrdinalIgnoreCase))
                    return Results.Json(new{message="Open the library from this app before changing preferences."},statusCode:403);
            }
            return await next(context);
        });
        api.MapGet("/preferences",()=>Guard(()=>{
            var uses=new Dictionary<Guid,LibraryUse>();
            foreach(string folder in Directory.EnumerateDirectories(Root))
                if(Guid.TryParseExact(Path.GetFileName(folder),"N",out var id)&&File.Exists(Metadata(id)))uses[id]=ReadLibraryUse(id);
            string order=File.Exists(LibraryOrderPath)?JsonSerializer.Deserialize<LibraryOrderEdit>(File.ReadAllText(LibraryOrderPath),Json)?.Order??"az":"az";
            return Task.FromResult<IResult>(Results.Ok(new{order=order=="recent"?"recent":"az",songs=uses}));
        }));
        api.MapPut("/preferences/sort",(LibraryOrderEdit edit)=>Guard(async()=>{
            if(edit.Order is not ("az" or "recent"))throw new ArgumentException("Choose A–Z or Recently played.");
            await WriteLibraryPreference(LibraryOrderPath,edit);return Results.Ok(new{order=edit.Order});
        }));
        api.MapPut("/{id:guid}/favourite",(Guid id,FavouriteEdit edit)=>Guard(async()=>{
            _=Read(id);if(edit.Favourite is null)throw new ArgumentException("Choose whether this song is a favourite.");
            var value=ReadLibraryUse(id) with {Favourite=edit.Favourite.Value};
            await WriteLibraryPreference(LibraryUsePath(id),value);return Results.Ok(value);
        }));
        api.MapPost("/{id:guid}/played",(Guid id)=>Guard(async()=>{
            if(string.IsNullOrEmpty(Read(id).AudioFile))throw new ArgumentException("This song has no recording to play.");
            var value=ReadLibraryUse(id) with {LastPlayed=DateTimeOffset.UtcNow};
            await WriteLibraryPreference(LibraryUsePath(id),value);return Results.Ok(value);
        }));
    }
}
