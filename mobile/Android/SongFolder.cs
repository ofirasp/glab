namespace GuitarLab.Mobile;

// Match names without reading the contents of any files. Keep the provider's
// original object for each file so a duplicate name cannot select a different ID.
internal sealed record SongFolder<T>(T Audio,T? Sheet,T? Lyrics,T? Backing,T? Simple) where T:class
{
    internal static SongFolder<T> FromSelection(IEnumerable<T> input,Func<T,string> name){
        var files=input.ToArray();
        var tracks=Match(files,name);
        if(tracks.Length==0)throw new IOException("Include the original MP3 recording.");
        if(tracks.Length!=1)throw new IOException("Choose one song at a time. For Song.mp3, name the backing track Song-backing.mp3 or backing.mp3.");
        var track=tracks[0];
        var matched=new[]{track.Audio,track.Sheet,track.Lyrics,track.Backing,track.Simple};
        if(matched.Count(item=>item!=null)!=files.Length)
            throw new IOException("Some files could not be matched. Select one MP3, one PDF, one TXT and an optional matching -backing.mp3.");
        return track;
    }
    internal static SongFolder<T>[] Match(IEnumerable<T> input,Func<T,string> name){
        var items=input.Where(i=>!name(i).StartsWith('.')).ToArray();
        string Stem(T file)=>Path.GetFileNameWithoutExtension(name(file)).Trim().Normalize();
        bool Eq(string a,string b)=>string.Equals(a,b,StringComparison.OrdinalIgnoreCase);
        bool Ext(T file,string ext)=>Eq(Path.GetExtension(name(file)),ext);
        bool BackingTrack(T file)=>Eq(Stem(file),"backing")||Stem(file).EndsWith("-backing",StringComparison.OrdinalIgnoreCase);
        var songs=items.Where(f=>Ext(f,".mp3")&&!BackingTrack(f)).OrderBy(name,StringComparer.CurrentCultureIgnoreCase).ToArray();
        return songs.Select(audio=>{
            var stem=Stem(audio);
            if(stem.EndsWith("-original",StringComparison.OrdinalIgnoreCase))stem=stem[..^9];
            T? Find(string ext,string key,Func<T,bool> eligible,bool allowSingle){
                var candidates=items.Where(f=>Ext(f,ext)&&eligible(f)).ToArray();
                var exact=candidates.Where(f=>Eq(Stem(f),key)).ToArray();
                if(exact.Length==1)return exact[0];
                return allowSingle&&songs.Length==1&&candidates.Length==1?candidates[0]:null;
            }
            var pdf=Find(".pdf",stem,f=>!Eq(Stem(f),"simple"),true);
            return new SongFolder<T>(audio,pdf,Find(".txt",stem,_=>true,true),
                Find(".mp3",stem+"-backing",f=>BackingTrack(f)&&(Eq(Stem(f),"backing")||Eq(Stem(f),stem+"-backing")),true),
                pdf!=null&&songs.Length==1?Find(".pdf","simple",_=>true,false):null);
        }).ToArray();
    }
}
