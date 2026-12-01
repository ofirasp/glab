using System.Globalization;
using System.Text.Json;

public static partial class SongLibrary
{
    static HashSet<string> SongRecordingNames(Song song)
    {
        var names=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        void Add(string name){if(!string.IsNullOrWhiteSpace(name)&&Path.GetFileName(name)==name)names.Add(name.Normalize());}
        string stem=string.IsNullOrWhiteSpace(song.PdfStem)?song.Title:song.PdfStem;
        foreach(string suffix in new[]{".pdf","-simple.pdf","-original.mp3","-backing.mp3"})Add(stem+suffix);
        Add(song.AudioName);Add(song.BackingName);return names;
    }

    static void MapSongDeletion(RouteGroupBuilder api)
    {
        // Separate from the browser's recoverable deletion route. Older Pi apps
        // return 404 before changing anything when this action is unavailable.
        api.MapDelete("/{id:guid}/all-data",(Guid id,string? expectedUpdated)=>Guard(async()=>
        {
            var song=Read(id);
            if(!DateTimeOffset.TryParse(expectedUpdated,CultureInfo.InvariantCulture,DateTimeStyles.None,out var expected)||expected!=song.Updated)
                return Results.Conflict(new{message="This song changed on the Pi. Refresh before deleting it."});
            if(!ChordAnalysisGate.Wait(0))return Results.Conflict(new{message="Wait for chord analysis to finish before deleting a song."});
            try
            {
                var owned=SongRecordingNames(song);var shared=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                foreach(string metadata in Directory.EnumerateFiles(Root,"song.json",SearchOption.AllDirectories))
                {
                    var other=JsonSerializer.Deserialize<Song>(await File.ReadAllTextAsync(metadata),Json);
                    if(other is not null&&other.Id!=id)shared.UnionWith(SongRecordingNames(other));
                }
                int removed=0,keptShared=0;
                if(Directory.Exists(Recordings))foreach(string path in Directory.EnumerateFiles(Recordings))
                {
                    string name=Path.GetFileName(path).Normalize();
                    if(!owned.Contains(name))continue;
                    if(shared.Contains(name)){keptShared++;continue;}
                    File.Delete(path);removed++;
                }
                // All imported originals, continuous PDFs, analyses, lyric hints,
                // riffs, images, cues and PDF-sync state live in this one folder.
                Directory.Delete(Folder(id),true);
                return Results.Ok(new{deleted=true,allDataDeleted=true,recordingFilesRemoved=removed,sharedFilesKept=keptShared});
            }
            finally{ChordAnalysisGate.Release();}
        }));
    }
}
