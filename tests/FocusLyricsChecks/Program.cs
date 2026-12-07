string xml="""
<doc><page width="500" height="1000">
<line xMin="10" yMin="10"><word xMin="10" yMin="10" xMax="60" yMax="25">[Intro]</word></line>
<line xMin="10" yMin="30"><word xMin="10" yMin="30" xMax="20" yMax="40">G</word></line>
<line xMin="10" yMin="60"><word xMin="10" yMin="60" xMax="60" yMax="75">[Verse]</word></line>
<line xMin="10" yMin="100"><word xMin="10" yMin="100" xMax="20" yMax="110">G</word></line>
<line xMin="10" yMin="120"><word xMin="10" yMin="120" xMax="70" yMax="135">First</word><word xMin="80" yMin="120" xMax="140" yMax="135">line</word></line>
<line xMin="10" yMin="180"><word xMin="10" yMin="180" xMax="20" yMax="190">C</word></line>
<line xMin="10" yMin="200"><word xMin="10" yMin="200" xMax="90" yMax="215">Second</word><word xMin="100" yMin="200" xMax="140" yMax="215">line</word></line>
</page></doc>
""";
var hints=new[]{new SongChordAnalysis.LyricHint(.1,0,.1,.1,"G"),new SongChordAnalysis.LyricHint(1,1,1,1,"G"),new SongChordAnalysis.LyricHint(2,1,2,2,"G"),new SongChordAnalysis.LyricHint(5,2,5,5,"C")};
var result=FocusLyrics.Build(xml,hints,new HashSet<string>{"G","C"},20);
if(result.Count!=2||result[0].Text!="First line"||result[0].Start!=1||result[0].End!=3.5||result[1].Text!="Second line"||result[1].Start!=5)throw new Exception("Timed PDF lyric mapping failed.");
if(FocusLyrics.Build(xml,[],new HashSet<string>{"G","C"},20).Count!=0)throw new Exception("Untimed lyrics must not be invented.");
Console.WriteLine("PASS timed PDF lyric lines, instrumental/header exclusion, silent-gap expiry and no fabricated timings");

var timeline=new[]{new SongChordAnalysis.SongChordChange(0,"G",0),new SongChordAnalysis.SongChordChange(1,"G",1),new SongChordAnalysis.SongChordChange(4,"C",2),new SongChordAnalysis.SongChordChange(7,"G",0)};
var covered=FocusLyrics.Build(xml,hints,new HashSet<string>{"G","C"},20,timeline);
if(!covered.Any(c=>c.Start<=3.8&&c.End>3.8&&c.Text=="First line")||covered.Any(c=>c.Start<=8&&c.End>8))throw new Exception("Timeline gap filling or instrumental exclusion failed.");
Console.WriteLine("PASS lyric coverage between word anchors without extending into instrumentals");
if(args.Length==4&&!args[0].StartsWith("--")){
 var options=new System.Text.Json.JsonSerializerOptions(System.Text.Json.JsonSerializerDefaults.Web);using var song=System.Text.Json.JsonDocument.Parse(File.ReadAllText(args[1]));using var context=System.Text.Json.JsonDocument.Parse(File.ReadAllText(args[2]));var data=song.RootElement;
 var h=System.Text.Json.JsonSerializer.Deserialize<List<SongChordAnalysis.LyricHint>>(data.GetProperty("lyricHints").GetProperty("hints"),options)!;var c=System.Text.Json.JsonSerializer.Deserialize<List<SongChordAnalysis.SongChordChange>>(data.GetProperty("chordAnalysis").GetProperty("changes"),options)!;
 var names=context.RootElement.GetProperty("sequence").EnumerateArray().Select(e=>e.GetString()!).ToHashSet();var cues=FocusLyrics.Build(File.ReadAllText(args[0]),h,names,data.GetProperty("duration").GetDouble(),c);
 string At(double time)=>(cues.FirstOrDefault(l=>l.WordAligned&&time>=l.Start&&time<l.End)??cues.FirstOrDefault(l=>time>=l.Start&&time<l.End))?.Text??"";
 if(At(20.8)!="You got a fast car"||At(24.2)!="I want a ticket to anywhere"||At(28.9)!="Maybe together we can get somewhere")throw new Exception("Actual Tracy lyric mapping failed: "+At(20.8)+" / "+At(24.2)+" / "+At(28.9));
 File.WriteAllText(args[3],System.Text.Json.JsonSerializer.Serialize(cues,options));Console.WriteLine("PASS actual Tracy first verse, joined lyric fragments and saved-timeline display coverage");
}

string hebrew="""
<doc><page width="500" height="1000">
<word xMin="400" yMin="100" xMax="415" yMax="115">C</word>
<word xMin="250" yMin="100" xMax="265" yMax="115">G</word>
<word xMin="380" yMin="125" xMax="420" yMax="140">םולש</word>
<word xMin="280" yMin="125" xMax="320" yMax="140">םלוע</word>
</page></doc>
""";
var hebrewCues=FocusLyrics.Build(hebrew,[new(1,0,1,1,"C"),new(2,1,2,2,"G")],new HashSet<string>{"C","G"},20);
if(hebrewCues.Count!=1||hebrewCues[0].Text!="שלום עולם"||hebrewCues[0].Start!=1)throw new Exception("Hebrew focus lyric order or chord occurrence failed.");
Console.WriteLine("PASS Hebrew right-to-left PDF lyric display and ordered chord occurrences");

if(args.Length==5&&args[0]=="--hebrew"){
 var options=new System.Text.Json.JsonSerializerOptions(System.Text.Json.JsonSerializerDefaults.Web);
 using var hintsDoc=System.Text.Json.JsonDocument.Parse(File.ReadAllText(args[2]));
 using var contextDoc=System.Text.Json.JsonDocument.Parse(File.ReadAllText(args[3]));
 var actualHints=System.Text.Json.JsonSerializer.Deserialize<List<SongChordAnalysis.LyricHint>>(hintsDoc.RootElement.GetProperty("hints"),options)!;
 var actualNames=contextDoc.RootElement.GetProperty("sequence").EnumerateArray().Select(e=>e.GetString()!).ToHashSet();
 var actual=FocusLyrics.Build(File.ReadAllText(args[1]),actualHints,actualNames,500);
 if(actual.Count==0||actual[0].Text!="שעת לילה מאוחרת כולם מזמן הלכו לישון")throw new Exception("Actual Hebrew PDF glyph order was not restored.");
 File.WriteAllText(args[4],System.Text.Json.JsonSerializer.Serialize(actual,options));
 Console.WriteLine("PASS actual Hebrew PDF playback text against the Mac's independently read logical words");
}

var shortHebrew=FocusLyrics.Build(hebrew.Replace("םולש","בא").Replace("םלוע","דג"),[new(1,0,1,1,"C"),new(2,1,2,2,"G")],new HashSet<string>{"C","G"},20,rightToLeft:true);
if(shortHebrew.Count!=1||shortHebrew[0].Text!="אב גד")throw new Exception("Short/mixed Hebrew pages must keep the song's PDF reading order.");
Console.WriteLine("PASS short/mixed Hebrew pages use the same song-level reading order as chord occurrence extraction");

var noHints=FocusLyrics.Build(xml,[],new HashSet<string>{"G","C"},20,timeline);
if(noHints.Count!=2||noHints[0].Text!="First line"||noHints[0].Start!=1||noHints[0].End!=4||noHints[1].Text!="Second line"||noHints[1].End!=7||noHints.Any(c=>c.WordAligned))throw new Exception("Display fallback must work when lyric preparation produced no hints.");
var pdfLines=FocusLyrics.Positions(xml);
if(pdfLines.Count!=3||pdfLines[0].Text is not null||pdfLines[0].NextText!="First line"||pdfLines[1].Text!="First line"||pdfLines[1].NextText!="Second line"||pdfLines[2].Text!="Second line"||pdfLines[2].NextText is not null)throw new Exception("PDF position current/next line lookup failed.");
if(pdfLines[0].Key!="1:0"||pdfLines[1].Key!="1:1"||pdfLines[2].Key!="1:2")throw new Exception("PDF lyric keys differ from reader chord keys.");
var hePositions=FocusLyrics.Positions(hebrew,true);
if(hePositions.Any(l=>l.Text!="שלום עולם"||l.NextText is not null)||hePositions[0].X<=hePositions[1].X)throw new Exception("Hebrew PDF lyric positions must retain physical key identity and RTL text.");
string instrumental=xml.Replace("<line xMin=\"10\" yMin=\"60\"><word xMin=\"10\" yMin=\"60\" xMax=\"60\" yMax=\"75\">[Verse]</word></line>","");
if(FocusLyrics.Positions(instrumental)[0].Text is not null)throw new Exception("A lyric below another chord row must not leak into an instrumental row.");
if(FocusLyrics.Positions("<doc><page width=\"500\" height=\"1000\"><word xMin=\"10\" yMin=\"30\" xMax=\"20\" yMax=\"40\">G</word></page></doc>").Any(l=>l.Text is not null||l.NextText is not null))throw new Exception("Chord-only PDF must not produce lyrics.");
Console.WriteLine("PASS missing-hint fallback, exact PDF current/next line keys, Hebrew geometry, instrumental boundaries and no invented lyric timing");

if(args.Length==3&&args[0]=="--pdf-positions"){
 var positions=FocusLyrics.Positions(File.ReadAllText(args[1]),true);
 if(!positions.Any(p=>p.Text is not null&&p.Text.Contains("השביל הזה מתחיל כאן"))||positions.Any(p=>p.Text?.Contains("TIMING DRAFT")==true))throw new Exception("Actual supplied-lyrics PDF did not expose the first verse, or leaked its draft header.");
 var first=positions.First(p=>p.Text is not null&&p.Text.Contains("השביל הזה מתחיל כאן"));
 if(first.NextText is null||!first.NextText.Contains("בין סניף בנק למעין"))throw new Exception("Actual supplied-lyrics PDF next line differs from PDF order.");
 File.WriteAllText(args[2],System.Text.Json.JsonSerializer.Serialize(positions,new System.Text.Json.JsonSerializerOptions(System.Text.Json.JsonSerializerDefaults.Web)));
 Console.WriteLine("PASS actual supplied Hebrew PDF current/next lyrics without speech timing hints");
}

var wrapped=xml.Replace("<line xMin=\"10\" yMin=\"180\">","<line><word xMin=\"10\" yMin=\"145\" xMax=\"150\" yMax=\"160\">Continuing words</word></line><line xMin=\"10\" yMin=\"180\">");
if(FocusLyrics.Positions(wrapped)[1].NextText!="Continuing words")throw new Exception("Next PDF line must include wrapped lyrics with no new chord.");
Console.WriteLine("PASS next printed lyric row includes unchorded line continuations");

string fragmented="<doc><page width=\"595\" height=\"3368\">"+"<word xMin=\"540\" yMin=\"181\" xMax=\"550\" yMax=\"193\">D</word>";
double cursor=548;
foreach(string word in new[]{"מי","הולך","היום","בשוק"}){foreach(char letter in word){fragmented+=$"<word xMin=\"{cursor-5}\" yMin=\"195\" xMax=\"{cursor}\" yMax=\"207\">{letter}</word>";cursor-=5;}cursor-=5;}
fragmented+="</page></doc>";
var fragmentLines=FocusLyrics.Positions(fragmented,true);
if(fragmentLines.Count!=1||fragmentLines[0].Text!="מי הולך היום בשוק")throw new Exception("Character-level Hebrew PDF words must be rebuilt using their glyph spacing.");
Console.WriteLine("PASS character-level Hebrew PDF glyphs join into words while actual word spaces are preserved");
if((args.Length==3||args.Length==5)&&args[0]=="--fragmented-positions"){
 var positions=FocusLyrics.Positions(File.ReadAllText(args[1]),true);
 if(args.Length==5){positions=FocusLyrics.PreferSupplied(positions,File.ReadAllText(args[4]));if(!positions.Any(p=>p.Source=="supplied"&&p.Text=="מי הולך היום בשוק"))throw new Exception("Actual supplied text did not become the preferred display source.");}
 var verse=positions.FirstOrDefault(p=>p.Text=="מי הולך היום בשוק");
 if(verse is null||verse.NextText!="בסמטאות הצוננות")throw new Exception("The affected Pi PDF still has blank or fragmented current/next lyrics.");
 File.WriteAllText(args[2],System.Text.Json.JsonSerializer.Serialize(positions,new System.Text.Json.JsonSerializerOptions(System.Text.Json.JsonSerializerDefaults.Web)));
 Console.WriteLine($"PASS actual affected Pi PDF: {positions.Count(p=>p.Text is not null)} / {positions.Count} chord positions have readable lyrics, with correct first/next Hebrew lines");
}

var preferred=FocusLyrics.PreferSupplied(FocusLyrics.Positions(xml),"First, line!\nSecond LINE.");
if(preferred[1].Text!="First, line!"||preferred[1].NextText!="Second LINE."||preferred[1].Source!="supplied"||preferred[0].Text is not null||preferred[0].NextText!="First, line!")throw new Exception("Exact supplied wording must be preferred without inventing an instrumental lyric.");
var unrelated=FocusLyrics.PreferSupplied(FocusLyrics.Positions(xml),"Completely unrelated song words");
if(unrelated[1].Text!="First line"||unrelated[1].Source!="pdf")throw new Exception("Unmatched supplied text must not erase usable PDF lyrics.");
Console.WriteLine("PASS supplied lyrics preserve wording, punctuation and next-line order; unmatched source retains the PDF display");

// A partial transcript must not skip the next printed row or insert an extra
// source line into the PDF's current/next pair.
var partial = FocusLyrics.PreferSupplied(FocusLyrics.Positions(xml), "First, line!");
if(partial[1].NextText!="Second line")throw new Exception("Omitted supplied lyrics must not hide the next PDF line.");
var inserted = FocusLyrics.PreferSupplied(FocusLyrics.Positions(xml), "First, line!\nExtra source line\nSecond LINE.");
if(inserted[1].NextText!="Second LINE.")throw new Exception("Extra supplied lines must not replace the next printed row.");
var wrappedPartial = FocusLyrics.PreferSupplied(FocusLyrics.Positions(wrapped), "First, line!\nSecond LINE.");
if(wrappedPartial[1].NextText!="Continuing words")throw new Exception("Unchorded PDF continuation must not be skipped by supplied text.");
var introPartial = FocusLyrics.PreferSupplied(FocusLyrics.Positions(xml), "Second LINE.");
if(introPartial[0].Text is not null||introPartial[0].NextText!="First line")throw new Exception("Instrumental preview must not jump over an unmatched first line.");
Console.WriteLine("PASS partial/extra supplied lines preserve printed current/next order, including unchorded continuations and instrumental previews");

if(args.Length==4&&args[0]=="--sequence-replay"){
 var options=new System.Text.Json.JsonSerializerOptions(System.Text.Json.JsonSerializerDefaults.Web);
 var positions=FocusLyrics.Positions(File.ReadAllText(args[1]));
 var overlaid=FocusLyrics.PreferSupplied(positions,File.ReadAllText(args[2]));
 foreach(var row in overlaid){
  if(row.NextLyricKey is not null){var next=overlaid.FirstOrDefault(p=>p.LyricKey==row.NextLyricKey);
   if(next is not null&&row.NextText!=next.Text)throw new Exception("Preview differs from the row that becomes current: "+row.Key);
  }
 }
 var first=overlaid.Single(p=>p.Key=="1:31");var following=overlaid.Single(p=>p.Key=="1:33");
 if(first.NextText!=following.Text||first.NextText==following.NextText)throw new Exception("The reported frame sequence still skips a line.");
 File.WriteAllText(args[3],System.Text.Json.JsonSerializer.Serialize(overlaid,options));
 Console.WriteLine("PASS actual Pi PDF and saved lyrics: current/next pair at 1:17 advances in order at 1:21; copied data only");
}
