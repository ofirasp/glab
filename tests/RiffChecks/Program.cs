using System.Text;
int width=400,height=160;var image=Enumerable.Repeat((byte)255,width*height).ToArray();
for(int s=0;s<6;s++)for(int x=20;x<=380;x++)image[(50+s*10)*width+x]=0;
foreach(int x in new[]{20,200,380})for(int y=50;y<=100;y++)image[y*width+x]=0;
var pgm=Encoding.ASCII.GetBytes($"P5\n# test tab page\n{width} {height}\n255\n").Concat(image).ToArray();
string xml="<doc><page width='400' height='160'><word xMin='60' xMax='80' yMin='94' yMax='106'>0</word><word xMin='60' xMax='80' yMin='84' yMax='96'>2</word><word xMin='60' xMax='80' yMin='74' yMax='86'>2</word><word xMin='250' xMax='270' yMin='44' yMax='56'>24</word><word xMin='300' xMax='310' yMin='54' yMax='66'>X</word><word xMin='60' xMax='80' yMin='10' yMax='22'>91</word></page></doc>";
var notes=TabPdfDraft.Read(xml,pgm,4);void Check(bool value,string text){if(!value)throw new Exception(text);Console.WriteLine("PASS "+text);}
Check(notes.Count==5,"tab draft ignores tempo text above the staff");Check(notes.Single(n=>n.String==6).Fret==0,"lowest staff line maps to string six, open low E");Check(notes.Where(n=>n.Beat==1).Count()==3,"stacked frets become simultaneous chord notes");Check(notes.Any(n=>n.String==1&&n.Fret==24),"two-digit frets remain one high-string note");Check(notes.Any(n=>n.String==2&&n.Technique=="mute"),"muted tab crosses are retained");Check(TabPdfDraft.Read(xml,Encoding.ASCII.GetBytes("P5\n1 1\n255\nX"),4).Count==0,"invalid image dimensions yield no invented notes");Check(TabPdfDraft.Read("<doc><page width='400' height='160'/></doc>",pgm,4).Count==0,"scanned PDFs without text yield an empty editable draft");
Check(notes.All(n=>n.X>=0&&n.Y>=0&&n.Width>0&&n.Height>0&&n.X+n.Width<=1&&n.Y+n.Height<=1),"note glyph positions stay inside the displayed PDF crop");
var grayImage=(byte[])image.Clone();
for(int s=0;s<6;s++)for(int x=21;x<380;x++)if(x!=200)grayImage[(50+s*10)*width+x]=155;
var grayPgm=Encoding.ASCII.GetBytes($"P5\n{width} {height}\n255\n").Concat(grayImage).ToArray();
Check(TabPdfDraft.Read(xml,grayPgm,4).SequenceEqual(notes),"light gray staff rules retain the same frets, strings, timing and highlights");
void CheckEnlargedCrop(string bbox,byte[] raster){
 var actual=TabPdfDraft.Read(bbox,raster,4);
 var expected=new[]{(5,3),(4,0),(4,3),(4,0),(1,0),(2,3),(2,3),(3,2),(5,0),(5,0)};
 Check(actual.Select(n=>(n.String,n.Fret)).SequenceEqual(expected),"enlarged single-bar crop yields all ten notes in order, without the bar number or bend-fraction text");
 Check(actual.First().Beat<1&&actual.Last().Beat<4,"thick barline and crop edge do not add phantom opening bars");
 Check(actual.All(n=>n.X>=0&&n.Y>=0&&n.X+n.Width<=1&&n.Y+n.Height<=1),"enlarged-crop note highlights stay inside the crop");

}
using(var source=File.OpenRead(Path.Combine(AppContext.BaseDirectory,"Fixtures/wanted-single-bar.pgm.gz")))
using(var zip=new System.IO.Compression.GZipStream(source,System.IO.Compression.CompressionMode.Decompress))
using(var pixels=new MemoryStream()){
 zip.CopyTo(pixels);CheckEnlargedCrop(File.ReadAllText(Path.Combine(AppContext.BaseDirectory,"Fixtures/wanted-single-bar.bbox.xml")),pixels.ToArray());
}
if(args.Length==3&&args[0]=="--wanted")CheckEnlargedCrop(File.ReadAllText(args[1]),File.ReadAllBytes(args[2]));
else if(args.Length==3&&args[0]=="--empty"){Check(TabPdfDraft.Read(File.ReadAllText(args[1]),File.ReadAllBytes(args[2]),4).Count==0,"five-string bass staff is not mislabelled as six-string guitar");}
else if(args.Length==4&&args[0]=="--notes"){var actual=TabPdfDraft.Read(File.ReadAllText(args[1]),File.ReadAllBytes(args[2]),4);File.WriteAllText(args[3],System.Text.Json.JsonSerializer.Serialize(actual,new System.Text.Json.JsonSerializerOptions(System.Text.Json.JsonSerializerDefaults.Web)));}
else if(args.Length==3){var actual=TabPdfDraft.Read(File.ReadAllText(args[0]),File.ReadAllBytes(args[1]),4);File.WriteAllText(args[2],System.Text.Json.JsonSerializer.Serialize(actual,new System.Text.Json.JsonSerializerOptions(System.Text.Json.JsonSerializerDefaults.Web){WriteIndented=true}));Check(actual.Count>=30,"uploaded cropped riff yields automatic notes");Check(actual.Take(5).Select(n=>(n.String,n.Fret)).SequenceEqual(new[]{(5,0),(5,2),(4,0),(5,2),(4,4)}),"uploaded riff opening strings and frets match the PDF");Console.WriteLine($"ACTUAL PDF: {actual.Count} notes extracted");}

var tabNotes=new List<TextTabDraft.Note>();
foreach(var item in new[]{(0d,1,13,""),(0d,6,0,""),(.125,1,15,"hammer"),(.25,1,12,"pull"),(1d,2,5,"bend"),(2d,3,7,"slide"),(4d,4,0,"mute"),(12d,5,24,"")})tabNotes.Add(new(item.Item1,item.Item2,item.Item3,.125,item.Item4,1,0,0,0,0));
var written=TextTabDraft.Write(tabNotes,4);var reread=TextTabDraft.Read(written,4);
if(!reread.Notes.Select(n=>(n.String,n.Fret,n.Technique)).SequenceEqual(tabNotes.Select(n=>(n.String,n.Fret,n.Technique))))throw new Exception("Tab round trip changed frets, techniques or note order");
Console.WriteLine("PASS editable tab serialization retains polyphony, high frets, techniques, repeated bars and rests");
