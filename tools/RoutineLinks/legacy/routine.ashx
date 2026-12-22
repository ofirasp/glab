<%@ WebHandler Language="C#" Class="GuitarLabRoutineHandler" %>
<%@ Assembly Name="System.Web.Extensions, Version=3.5.0.0, Culture=neutral, PublicKeyToken=31bf3856ad364e35" %>
using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Web;
using System.Web.Script.Serialization;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using Map=System.Collections.Generic.Dictionary<string,object>;

public class GuitarLabRoutineHandler:IHttpHandler {
 const int Limit=524288;
 const string Root="https://bna.co.il/r/";
 static readonly object Gate=new object();
 static long used;
 static DateTime sweep=DateTime.MinValue;
 public bool IsReusable { get{return false;} }
 static void Need(bool yes){if(!yes)throw new FormatException();}
 static void Only(Map m,string fields){
  foreach(string k in m.Keys)Need(k.Length>0&&k.IndexOf(' ')<0&&(" "+fields+" ").Contains(" "+k+" "));
 }
 static string Text(object value,int max){
  string s=(string)value;
  Need(s!=null&&s.Trim().Length>0&&s.Length<=max&&!Regex.IsMatch(s,@"[\x00-\x1F]"));return s;
 }
 static void Validate(Map doc){
  Only(doc,"format version id name steps");
  Need((string)doc["format"]=="GuitarLabRoutine"&&(int)doc["version"]==1);
  Text(doc["id"],256);Text(doc["name"],70);
  IList steps=(IList)doc["steps"];Need(steps.Count>0&&steps.Count<=200);
  foreach(Map s in steps){
   string k=(string)s["kind"];int sec=(int)s["seconds"];Need(sec>0&&sec<=3659);
   if(k=="match"||k=="song"){
    Only(s,"kind seconds songs songTitles");
    if(!s.ContainsKey("songs")){Need(!s.ContainsKey("songTitles"));continue;}
    IList ids=(IList)s["songs"];Map titles=(Map)s["songTitles"];
    Need(ids.Count<=500&&ids.Count==titles.Count);
    Dictionary<string,bool> seen=new Dictionary<string,bool>();
    foreach(object v in ids){string id=Text(v,256);seen.Add(id,true);Text(titles[id],512);}
   }else if(k=="scales"){
    Only(s,"kind seconds scaleKey scaleType");
    Need(Regex.IsMatch(Text(s["scaleKey"],2),@"^([0-9]|1[01])$"));
    Need((string)s["scaleType"]=="major"||(string)s["scaleType"]=="minorPentatonic");
   }else if(k=="bar"||k=="strum"||k=="changes"){
    Only(s,k=="bar"?"kind seconds pair meter bpm pattern":k=="changes"?"kind seconds pair":"kind seconds meter bpm pattern");
    if(k!="strum"){
     IList pair=(IList)s["pair"];Need(pair.Count==2);
     foreach(object chord in pair)Need(Regex.IsMatch(Text(chord,12),@"^[A-G][#b]?[a-z0-9#]{0,8}$"));
    }
    if(k=="changes")continue;
    string meter=Text(s["meter"],4);int bpm=(int)s["bpm"];
    Need(Regex.IsMatch(meter,@"^([234]/4|(6|9|12)/8)$")&&bpm>=20&&bpm<=180);
    if(k=="strum")Need(meter=="4/4"&&bpm>=40&&bpm<=120);
    IList pattern=(IList)s["pattern"];Need(pattern.Count==int.Parse(meter.Split('/')[0])*(meter.EndsWith("/4")?2:1));
    bool any=false;foreach(string slot in pattern){Need(slot=="D"||slot=="U"||slot=="-");any|=slot!="-";}Need(any);
   }else{
    Only(s,"kind seconds");Need(Regex.IsMatch(Text(k,10),@"^(warmup|find|rest|clean|guess|body|weights)$"));
   }
  }
 }
 static readonly RNGCryptoServiceProvider rng=new RNGCryptoServiceProvider();
 static string Token(){
  byte[] buf=new byte[32];StringBuilder s=new StringBuilder();
  {
   while(s.Length<20){rng.GetBytes(buf);foreach(byte b in buf)if(b<252){s.Append("abcdefghijklmnopqrstuvwxyz0123456789"[b%36]);if(s.Length==20)break;}}
  }return s.ToString();
 }
 static void Fail(HttpResponse r,int code){r.StatusCode=code;r.ContentType="text/plain";r.Write("Routine unavailable.");}
 public void ProcessRequest(HttpContext c){
  HttpRequest q=c.Request;HttpResponse r=c.Response;r.Clear();r.Cache.SetNoStore();
  r.AddHeader("X-Robots-Tag","noindex, nofollow");r.AddHeader("X-Content-Type-Options","nosniff");
  r.AddHeader("Referrer-Policy","no-referrer");r.AddHeader("Content-Security-Policy","default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; frame-ancestors 'none'");
  r.ContentEncoding=Encoding.UTF8;
  if(!q.IsSecureConnection){Fail(r,400);return;}
  string id=q.QueryString["key"]??"",mode=q.QueryString["mode"]??"";
  string dir=c.Server.MapPath("~/App_Data/GuitarLabRoutines");
  JavaScriptSerializer js=new JavaScriptSerializer();js.RecursionLimit=10;js.MaxJsonLength=Limit;
  if(id=="api/routines"){
   if(q.HttpMethod!="POST"||!q.ContentType.StartsWith("application/json",StringComparison.OrdinalIgnoreCase)){Fail(r,405);return;}
   if(q.ContentLength<=0||q.ContentLength>Limit){Fail(r,413);return;}
   lock(Gate){
    string address="glab:"+q.UserHostAddress;
    int n=(int)(c.Cache[address]??0);
    if(n>=15){Fail(r,429);return;}
    c.Cache.Insert(address,n+1,null,DateTime.Now.AddMinutes(1),System.Web.Caching.Cache.NoSlidingExpiration);
   }
   byte[] raw=q.BinaryRead(q.ContentLength);
   try{
    string text=new UTF8Encoding(false,true).GetString(raw);
    Map parsed=(Map)js.DeserializeObject(text);Validate(parsed);
    raw=Encoding.UTF8.GetBytes(js.Serialize(parsed));Need(raw.Length<=Limit);
   }catch(Exception){Fail(r,400);return;}
   lock(Gate){
    Directory.CreateDirectory(dir);
    if(DateTime.UtcNow>=sweep){
     used=0;foreach(FileInfo f in new DirectoryInfo(dir).GetFiles("*.glroutine")){
      if(f.LastWriteTimeUtc<DateTime.UtcNow.AddDays(-90))f.Delete();else used+=f.Length;
     }sweep=DateTime.UtcNow.AddHours(1);
    }
    if(used+raw.Length>268435456){Fail(r,507);return;}
    id=Token();using(FileStream f=File.Open(Path.Combine(dir,id+".glroutine"),FileMode.CreateNew,FileAccess.Write,FileShare.None))f.Write(raw,0,raw.Length);
    used+=raw.Length;
   }
   r.ContentType="application/json";r.StatusCode=201;r.Write("{\"url\":\""+Root+id+"\"}");return;
  }
  if((q.HttpMethod!="GET"&&q.HttpMethod!="HEAD")||(id!="demo"&&!Regex.IsMatch(id,@"\A[a-z0-9]{20}\z"))){Fail(r,404);return;}
  string path=id=="demo"?c.Server.MapPath("demo.glroutine"):Path.Combine(dir,id+".glroutine");
  if(!File.Exists(path)||(id!="demo"&&File.GetLastWriteTimeUtc(path)<DateTime.UtcNow.AddDays(-90))){Fail(r,404);return;}
  byte[] bytes=File.ReadAllBytes(path);
  if(mode=="data"||mode=="download"){
   r.ContentType=mode=="data"?"application/json":"application/octet-stream";
   if(mode=="download")r.AddHeader("Content-Disposition","attachment; filename=GuitarLab.glroutine");
   r.BinaryWrite(bytes);return;
  }
  Map doc=(Map)js.DeserializeObject(Encoding.UTF8.GetString(bytes));IList steps=(IList)doc["steps"];
  int sec=0;foreach(Map step in steps)sec+=(int)step["seconds"];
  string summary=steps.Count+(steps.Count==1?" exercise":" exercises")+" · "+(sec/60)+":"+(sec%60).ToString("00")+" · Guitar Lab by Bina";
  string name=HttpUtility.HtmlEncode((string)doc["name"]),url=Root+id;
  r.ContentType="text/html";
  r.Write("<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">\n<title>"+name+" \u00b7 Guitar Lab by Bina</title>\n<meta name=\"apple-itunes-app\" content=\"app-id=6847599849, app-argument="+url+"\">\n<meta property=\"og:type\" content=\"website\">\n<meta property=\"og:site_name\" content=\"Guitar Lab by Bina\">\n<meta property=\"og:title\" content=\""+name+" \u00b7 Guitar Lab\">\n<meta property=\"og:description\" content=\""+summary+"\">\n<meta property=\"og:url\" content=\""+url+"\">\n<meta property=\"og:image\" content=\""+Root+"brand.png\">\n<meta property=\"og:image:type\" content=\"image/png\">\n<meta property=\"og:image:width\" content=\"1200\"><meta property=\"og:image:height\" content=\"630\">\n<meta property=\"og:image:alt\" content=\"Guitar Lab by Bina practice routine\">\n<meta name=\"twitter:card\" content=\"summary_large_image\">\n<style>\n*{box-sizing:border-box}body{margin:0;background:#0d1725;color:#f5f8ff;font:17px/1.45 system-ui;display:grid;place-items:center;min-height:100svh;padding:18px}\nmain{max-width:460px;background:#13243a;border:1px solid #304660;border-radius:22px;overflow:hidden;text-align:center}\nimg{width:100%}section{padding:0 24px 24px}h1{font-size:28px;line-height:1.2;overflow-wrap:anywhere;margin:16px 0 6px}\np{color:#b8cbe1;margin:6px 0 22px}a{color:#ffe19a}a:first-of-type{display:block;color:#13243a;background:#ffe19a;border-radius:12px;padding:14px;font-weight:700;text-decoration:none}\nsmall{display:block;color:#b8cbe1;margin:14px 0}\n</style></head><body><main><img src=\"/r/brand.png\" alt=\"Guitar Lab by Bina\"><section>\n<h1 dir=\"auto\">"+name+"</h1><p>"+summary+"</p>\n<a href=\""+url+"/download\">Download routine</a>\n<small>Open the downloaded file in Guitar Lab or choose Import in My Routines. Song files are not included.</small>\n<a href=\"https://apps.apple.com/app/id6847599849\">View on the App Store</a>\n</section></main></body></html>");
 }
}
