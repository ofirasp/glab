using GuitarLab.Mobile;
using System.Text.Json.Nodes;

var source = args[0];
var store = new SongStore(args[1]);
var songs = SongStore.Catalog(Path.Combine(source,"library.json"));
foreach (var item in songs)
{
    var id = (string)item!["id"]!;
    var hash = (string)item["sha256"]!;
    var file = Path.Combine(source,"Songs",id+".zip");
    store.Import(file,id,hash);
    if (!store.Current(id,hash)) throw new Exception("Missing revision");
    var folder = store.Folder(id);
    var data = SongStore.Read(Path.Combine(folder,"song.json"));
    if (data["chordAnalysis"]?["changes"] is not JsonArray) throw new Exception("Missing timeline");
    using var pdf = File.OpenRead(SongStore.Media(folder,(string)data["pdfFile"]!));
    if (pdf.ReadByte() != '%') throw new Exception("Invalid PDF");
}
if (store.List().Count != songs.Count) throw new Exception("Missing songs");
var first = (string)songs[0]!["id"]!;
var prior = store.Folder(first);
try { store.Import(Path.Combine(source,"Songs",first+".zip"),first,new string('0',64)); throw new Exception("Bad checksum accepted"); }
catch (InvalidDataException) { }
if (store.Folder(first)!=prior) throw new Exception("Lost offline copy");
Console.WriteLine($"Verified {songs.Count} offline songs, timelines, PDFs and failed-update recovery");
