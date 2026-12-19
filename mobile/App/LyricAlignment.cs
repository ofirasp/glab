using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace GuitarLab.Mobile;

static class LyricAlignment
{
    internal static bool IsHebrew(IEnumerable<string> lines)
    {
        int balance=0;
        foreach(var line in lines){
            if(IsHeading(line))continue;
            foreach(char c in line.Normalize(NormalizationForm.FormKD))
                if(c is >= 'א' and <= 'ת')balance++;
                else if(char.IsAsciiLetter(c))balance--;
        }
        return balance>0;
    }

    static bool IsHeading(string line)=>line.Trim() is ['[', .., ']'];

    // Window normalization can amplify tiny separation artifacts during instrumental
    // passages. Measure the original 16 kHz vocal stem before trusting those logits.
    static bool[] VoiceActivity(byte[] pcm,int frames)
    {
        var samples=MemoryMarshal.Cast<byte,short>(pcm);
        if((samples.Length+319)/320!=frames)throw new InvalidDataException("Vocal frame count mismatch.");
        var energy=new double[frames];
        for(int t=0;t<frames;t++){
            foreach(double sample in samples.Slice(t*320,Math.Min(320,samples.Length-t*320)))
                energy[t]+=sample*sample;
        }
        var sorted=energy.Order().ToArray();
        double threshold=Math.Max(320*16*16,sorted[frames*95/100]*0.0025);
        var active=new bool[frames];
        for(int t=1;t<frames;t++)
            if(energy[t]>=threshold && energy[t-1]>=threshold)
                Array.Fill(active,true,Math.Max(0,t-4),Math.Min(frames,t+4)-Math.Max(0,t-4));
        return active;
    }

    internal static JsonArray Align(string[] lines,byte[] data,bool hebrew,byte[]? vocals=null,List<double[]>? wordTimes=null)
    {
        // Hebrew XLS-R: delimiter 0, letters 1–27, unknown 28, blank 29, BOS/EOS 30–31.
        int width=hebrew?32:29, blank=hebrew?29:0, delimiter=hebrew?0:1;
        if(data.Length%(width*sizeof(float))!=0)return [];
        string alphabet=hebrew?"|אבגדהוזחטיךכלםמןנסעףפץצקרשת":"-|ETAONIHSRDLUMWCFGYPBVK'XJQZ";
        var tokens=new List<int>{blank};
        var starts=new List<(int state,string text)>();
        foreach(var line in lines){
            if(hebrew && IsHeading(line))continue;
            var normalized=hebrew ? Regex.Replace(line.Normalize(NormalizationForm.FormKD),@"[\p{Mn}׳״'’]","") : line.ToUpperInvariant();
            var words=Regex.Matches(normalized,hebrew?"[א-ת]+":"[A-Z']+").Select(m=>m.Value);
            var clean=string.Join("|",words);
            if(clean.Length==0)continue;
            if(starts.Count>0)tokens.AddRange([delimiter,blank]);
            starts.Add((tokens.Count,line));
            foreach(char c in clean)tokens.AddRange([alphabet.IndexOf(c),blank]);
        }
        var scores=MemoryMarshal.Cast<byte,float>(data.AsSpan());
        int frames=scores.Length/width,n=tokens.Count;
        if(n<3||frames<n/2||(long)n*frames>160_000_000)return [];
        var active=hebrew && vocals!=null ? VoiceActivity(vocals,frames) : null;
        if(active!=null && !active.Contains(true))return [];
        var path=new byte[(frames*n+3)/4];
        var prev=Enumerable.Repeat(float.NegativeInfinity,n).ToArray();
        var next=new float[n];
        prev[0]=0;
        for(int t=0;t<frames;t++){
            var row=scores.Slice(t*width,width);
            bool quiet=active!=null && !active[t];
            for(int i=0;i<n;i++){
                int j=i;
                if(i>0&&prev[i-1]>prev[j])j=i-1;
                if(i>1&&tokens[i]!=blank&&tokens[i]!=tokens[i-2]&&prev[i-2]>prev[j])j=i-2;
                float score=row[tokens[i]];
                if(quiet && tokens[i]!=blank && tokens[i]!=delimiter)
                    score=Math.Min(score,row[blank]-25);
                next[i]=prev[j]+score;
                int k=t*n+i;
                path[k/4]|=(byte)((i-j)<<(2*(k%4)));
            }
            (prev,next)=(next,prev);
        }
        int state=prev[n-1]>prev[n-2]?n-1:n-2;
        if(!float.IsFinite(prev[state]))return [];
        var times=new double[n];
        var ends=new double[n];
        var matched=new HashSet<int>();
        for(int t=frames-1;t>=0;t--){
            if(ends[state]==0)ends[state]=(t+1)*.02;
            times[state]=t*.02+(hebrew?199.5/16000:0);
            var row=scores.Slice(t*width,width);
            int best=blank;
            for(int i=0;i<width;i++)if(row[i]>row[best])best=i;
            if(tokens[state]!=blank && best==tokens[state] && (active==null || active[t]))matched.Add(state);
            int k=t*n+state;
            state-=(path[k/4]>>(2*(k%4)))&3;
        }
        if(matched.Count*4<n/2)return [];
        var result=new JsonArray();
        for(int i=0;i<starts.Count;i++){
            var start=starts[i];
            result.Add(new JsonObject{["time"]=times[start.state],["text"]=start.text});
            if(wordTimes==null)continue;
            int last=i+1<starts.Count ? starts[i+1].state-4 : n-2;
            var points=new List<double>{times[start.state]};
            for(int j=start.state;j<last;j+=2)
                if(tokens[j]==delimiter)points.Add(times[j+2]);
            points.Add(ends[last]);
            wordTimes.Add(points.ToArray());
        }
        return result;
    }
}
