using Android.Graphics;
using System.Text.Json.Nodes;

namespace GuitarLab.Mobile;

public sealed partial class MainActivity
{
    // Detect groups of six horizontal rules, then match the isolated fret labels
    // against Android typefaces. Keep the photo and coordinates for manual review.
    static int GLScanRiff(string input,string output){
        using var bmp=BitmapFactory.DecodeFile(input);
        if(bmp==null||bmp.Width<50||bmp.Height<50||bmp.Width>2500||bmp.Height>2500)return 1;
        var notes=PrintedTab.Read(bmp);
        if(notes.Count==0)return 1;
        using var doc=new Android.Graphics.Pdf.PdfDocument();
        using var info=new Android.Graphics.Pdf.PdfDocument.PageInfo.Builder(bmp.Width,bmp.Height,1).Create()!;
        using var page=doc.StartPage(info)!;
        page.Canvas!.DrawBitmap(bmp,0,0,null);
        doc.FinishPage(page);
        using(var stream=File.Create(output))doc.WriteTo(stream);
        File.WriteAllText(output+".json",notes.ToJsonString());
        return 0;
    }
}

static class PrintedTab
{
    static int[] Pixels(Bitmap bitmap){
        var data=new int[bitmap.Width*bitmap.Height];
        bitmap.GetPixels(data,0,bitmap.Width,0,0,bitmap.Width,bitmap.Height);
        return data;
    }
    const int Size=18;
    record Glyph(string Text,double Aspect,bool[] Mask);
    static Glyph? Sample(string text,int w,int h,Func<int,int,bool> ink){
        int left=w,right=-1,top=h,bottom=-1;
        for(int y=0;y<h;y++)for(int x=0;x<w;x++)if(ink(x,y)){
            left=Math.Min(left,x);right=Math.Max(right,x);top=Math.Min(top,y);bottom=Math.Max(bottom,y);
        }
        if(right<left||bottom<=top)return null;
        var bits=new bool[Size*Size];
        for(int i=0;i<bits.Length;i++)bits[i]=ink(left+(i%Size*2+1)*(right-left+1)/(Size*2),top+(i/Size*2+1)*(bottom-top+1)/(Size*2));
        return new(text,(right-left+1d)/(bottom-top+1),bits);
    }
    static readonly Lazy<List<Glyph>> Models=new(()=>{
        var models=new List<Glyph>();
        using var bitmap=Bitmap.CreateBitmap(96,64,Bitmap.Config.Argb8888!)!;
        using var canvas=new Canvas(bitmap);
        using var paint=new Paint(PaintFlags.AntiAlias){TextSize=48,Color=Color.Black};
        foreach(var face in new[]{Typeface.Default,Typeface.DefaultBold,Typeface.Monospace,Typeface.Serif}){
            paint.SetTypeface(face);
            foreach(var text in Enumerable.Range(0,25).Select(i=>i.ToString()).Append("x")){
                bitmap.EraseColor(Color.White);
                canvas.DrawText(text,2,50,paint);
                var pixels=Pixels(bitmap);
                if(Sample(text,96,64,(x,y)=>(pixels[y*96+x]&255)<140) is {} glyph)models.Add(glyph);
            }
        }
        return models;
    });
    static string? Identify(Glyph sample){
        double best=.36;string? found=null;
        foreach(var model in Models.Value){
            double error=.20*Math.Abs(Math.Log(model.Aspect/sample.Aspect));
            for(int i=0;i<sample.Mask.Length;i++)if(model.Mask[i]!=sample.Mask[i])error+=1d/sample.Mask.Length;
            if(error<best){best=error;found=model.Text;}
        }
        return found;
    }
    public static JsonArray Read(Bitmap bmp){
        int w=bmp.Width,h=bmp.Height;
        var data=Pixels(bmp);
        var rules=new List<(int first,int last)>();
        for(int y=0;y<h;y++){
            int count=0;
            for(int x=0;x<w;x++)if(((data[y*w+x]>>8)&255)<210)count++;
            if(count<w*.35)continue;
            if(rules.Count>0&&y-rules[^1].last<=2)rules[^1]=(rules[^1].first,y);
            else rules.Add((y,y));
        }
        bool Dark(int x,int y)=>y>=0&&y<h&&((data[y*w+x]>>8)&255)<140;
        double Center(int i)=>(rules[i].first+rules[i].last)*.5;
        var notes=new JsonArray();
        for(int i=0;i+5<rules.Count;i++){
            var gap=(Center(i+5)-Center(i))/5;
            if(gap<5||Enumerable.Range(1,5).Any(j=>Math.Abs(Center(i+j)-Center(i+j-1)-gap)>Math.Max(2,gap*.18)))continue;
            // Ignore tuning labels outside the fret lines.
            int staffLeft=w,staffRight=0,run=0;
            for(int x=0;x<=w;x++){
                if(x<w&&((data[rules[i+2].first*w+x]>>8)&255)<210){run++;continue;}
                if(run>=Math.Max(10,gap*.5)){staffLeft=Math.Min(staffLeft,x-run);staffRight=x-1;}
                run=0;
            }
            for(int row=0;row<6;row++){
                var (first,last)=rules[i+row];
                var cy=Center(i+row);
                int y0=Math.Max(0,(int)(cy-.48*gap)),y1=Math.Min(h,(int)(cy+.48*gap)+1);
                bool Ink(int x,int y)=>Dark(x,y)&&(y<first||y>last||Dark(x,first-1)&&Dark(x,last+1));
                int begin=-1,end=-1;
                for(int x=0;x<=w;x++){
                    int ink=0;
                    if(x<w)for(int y=y0;y<y1;y++)if(Ink(x,y))ink++;
                    if(ink>=2&&ink<(y1-y0)*.94){
                        if(begin<0)begin=x;
                        end=x;continue;
                    }
                    if(begin<0||x<w&&x-end<gap*.20)continue;
                    int left=begin,width=end-begin+1;begin=-1;
                    if(left<staffLeft||end>staffRight||width<3||width>gap*1.6)continue;
                    int top=y1,bottom=y0;
                    for(int a=left;a<=end;a++)for(int b=y0;b<y1;b++)if(Ink(a,b)){top=Math.Min(top,b);bottom=Math.Max(bottom,b);}
                    int height=bottom-top+1;
                    if(height<gap*.33||height>gap*.96||Math.Abs((top+bottom)*.5-cy)>gap*.28)continue;
                    var sample=Sample("",width,height,(a,b)=>Ink(left+a,top+b));
                    if(sample==null||Identify(sample) is not string text)continue;
                    notes.Add(new JsonObject{["system"]=i,["string"]=row+1,["fret"]=text=="x"?0:int.Parse(text),["technique"]=text=="x"?"mute":"",
                        ["spot"]=new JsonObject{["page"]=1,["x"]=(double)left/w,["y"]=(double)top/h,["width"]=(double)width/w,["height"]=(double)height/h}});
                    if(notes.Count>3000)throw new ArgumentException("Choose a shorter tab.");
                }
            }
            i+=5;
        }
        return notes;
    }
}
