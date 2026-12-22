using System.Text.Json.Nodes;

namespace GuitarLab.Mobile;

sealed partial class SongBridge
{
    string imageRevision="",imageDir="";
    void LoadImages(string sid)
    {
        imageRevision=SongFolder(sid);
        imageDir=ImageExchange.DirectoryFor(Cache,store,sid);
        var meta=SongStore.Read(Path.Combine(imageRevision,"song.json"));
        song!["images"]=ImageExchange.List(imageDir,meta);
    }
    void ImageUpdate(JsonObject? edit=null)
    {
        if(song==null)return;
        var sid=Guid.Parse((string)song["id"]!).ToString("N");
        var result=new JsonObject{["id"]=sid,["ticket"]=edit?["ticket"]?.DeepClone()};
        try{
            if(edit!=null){
                if((string?)edit["id"]!=sid||imageDir!=ImageExchange.DirectoryFor(Cache,store,sid))throw new IOException();
                ImageExchange.Edit(imageDir,song["images"]!.AsArray(),edit);
                result["saved"]=true;
                if((bool?)edit["remove"]!=true)result["selected"]=edit["key"]?.DeepClone();
            }
            LoadImages(sid);
            result["images"]=song["images"]!.DeepClone();
        }catch(Exception ex){
            result["error"]=ex is InvalidDataException ? ex.Message : "Image unavailable. Reopen the song and try again.";
        }
        Send("imageList",result);
    }
}
