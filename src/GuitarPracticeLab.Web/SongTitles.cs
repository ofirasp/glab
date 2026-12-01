using System.Text.Json;

public static partial class SongLibrary
{
    public sealed record SongTitleEdit(string Title,DateTimeOffset? ExpectedUpdated);
    public static void MapTitleEndpoints(WebApplication app)
    {
        app.MapGet("/api/song-library/{id:guid}/title",(Guid id)=>Guard(()=>{
            var song=Read(id);return Task.FromResult<IResult>(Results.Ok(new{song.Title,song.Updated}));
        }));
        app.MapPut("/api/song-library/{id:guid}/title",(Guid id,SongTitleEdit edit)=>Guard(async()=>{
            var song=Read(id);
            if(edit.ExpectedUpdated is null||edit.ExpectedUpdated!=song.Updated)
                return Results.Conflict(new{message="This song changed on the Pi. Refresh before renaming it."});
            var title=edit.Title?.Trim()??"";
            if(title.Length is < 1 or > 160||title.Any(char.IsControl))throw new ArgumentException("Enter a song title of 1–160 characters.");
            var stem=string.IsNullOrWhiteSpace(song.PdfStem)?song.Title:song.PdfStem;
            var related=new List<Song>{song};
            foreach(var folder in Directory.EnumerateDirectories(Root)){
                var metadata=Path.Combine(folder,"song.json");if(!File.Exists(metadata)||metadata==Metadata(id))continue;
                var item=JsonSerializer.Deserialize<Song>(File.ReadAllText(metadata),Json);
                if(item is not null&&new[]{stem+"-auto",stem+"-auto-pdf",stem+"-simple"}.Any(name=>name.Normalize().Equals(item.PdfStem.Normalize(),StringComparison.OrdinalIgnoreCase)))related.Add(item);
            }
            var changed=related.Where(item=>item.Title!=title||(item.Id==id&&string.IsNullOrWhiteSpace(item.PdfStem))).ToList();
            var originals=changed.ToDictionary(item=>item.Id,item=>File.ReadAllBytes(Metadata(item.Id)));
            try{
                foreach(var item in changed){
                    var backup=Path.Combine(Folder(item.Id),"title-backups",Guid.NewGuid().ToString("N"));Directory.CreateDirectory(backup);
                    File.WriteAllBytes(Path.Combine(backup,"metadata-backup.json"),originals[item.Id]);
                    item.Title=title;if(item.Id==id&&string.IsNullOrWhiteSpace(item.PdfStem))item.PdfStem=stem;
                    await Save(item);
                }
            }catch{foreach(var previous in originals)File.WriteAllBytes(Metadata(previous.Key),previous.Value);throw;}
            return Results.Ok(View(song));
        }));
    }
}
