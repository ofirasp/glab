using System.Text.Json;
using System.Text.RegularExpressions;

static class Routine
{
    static bool Fields(JsonElement x,params string[] allowed){
        var seen=new HashSet<string>();
        return x.EnumerateObject().All(p=>allowed.Contains(p.Name)&&seen.Add(p.Name));
    }
    static bool Text(string? s,int max)=>!string.IsNullOrWhiteSpace(s)&&s.Length<=max&&!s.Any(char.IsControl);
    static bool Id(string? s)=>Text(s,256)&&!s!.Contains('/')&&!s.Contains('\\')&&s is not ("__proto__" or "constructor" or "prototype");
    public static bool Valid(byte[] data){
        try{
            using var doc=JsonDocument.Parse(data,new JsonDocumentOptions{MaxDepth=8});
            var r=doc.RootElement;
            if(!Fields(r,"format","version","name","id","steps")||r.GetProperty("format").GetString()!="GuitarLabRoutine"
               ||r.GetProperty("version").GetInt32()!=1||!Text(r.GetProperty("name").GetString(),70)||!Id(r.GetProperty("id").GetString()))return false;
            var steps=r.GetProperty("steps");
            return steps.GetArrayLength() is >=1 and <=200 && steps.EnumerateArray().All(Step);
        }catch(Exception e) when(e is JsonException or InvalidOperationException or KeyNotFoundException or FormatException or ArgumentException){return false;}
    }
    static bool Step(JsonElement s){
        var kind=s.GetProperty("kind").GetString();
        if(s.GetProperty("seconds").GetInt32() is <1 or >3659)return false;
        if(kind is "song" or "match"){
            if(!Fields(s,"kind","seconds","songs","songTitles"))return false;
            if(!s.TryGetProperty("songs",out var songs))return !s.TryGetProperty("songTitles",out _);
            if(songs.GetArrayLength()>500)return false;
            var ids=new HashSet<string>();
            foreach(var song in songs.EnumerateArray()){
                var id=song.GetString();
                if(!Id(id)||!ids.Add(id!))return false;
            }
            if(!s.TryGetProperty("songTitles",out var titles))return ids.Count==0;
            return titles.EnumerateObject().All(p=>ids.Remove(p.Name)&&Text(p.Value.GetString(),512))&&ids.Count==0;
        }
        if(kind=="scales")return Fields(s,"kind","seconds","scaleKey","scaleType")&&
            int.TryParse(s.GetProperty("scaleKey").GetString(),out int key)&&key is >=0 and <=11&&
            s.GetProperty("scaleType").GetString() is "major" or "minorPentatonic";
        if(kind is "changes" or "bar"){
            var pair=s.GetProperty("pair");
            if(pair.GetArrayLength()!=2||!pair.EnumerateArray().All(x=>x.GetString() is string c&&
               Regex.IsMatch(c,@"\A[A-G][#b]?[a-z0-9#]{0,8}\z")))return false;
            if(kind=="changes")return Fields(s,"kind","seconds","pair");
        }
        if(kind is "bar" or "strum"){
            if(!Fields(s,"kind","seconds","meter","pattern","bpm","pair")||kind=="strum"&&s.TryGetProperty("pair",out _))return false;
            var meter=s.GetProperty("meter").GetString();
            var bpm=s.GetProperty("bpm").GetInt32();
            if(bpm is <20 or >180||kind=="strum"&&(meter!="4/4"||bpm is <40 or >120))return false;
            int n=meter switch{"2/4"=>4,"3/4" or "6/8"=>6,"4/4"=>8,"9/8"=>9,"12/8"=>12,_=>-1};
            var p=s.GetProperty("pattern");
            return p.GetArrayLength()==n&&p.EnumerateArray().All(x=>x.GetString() is "-" or "D" or "U")&&p.EnumerateArray().Any(x=>x.GetString()!="-");
        }
        return Fields(s,"kind","seconds")&&kind is "warmup" or "find" or "rest" or "clean" or "guess" or "body" or "weights";
    }
}
