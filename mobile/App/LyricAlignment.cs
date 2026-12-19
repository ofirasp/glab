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

    internal const string HebrewLetters="|אבגדהוזחטיךכלםמןנסעףפץצקרשת";

    static string NormalizeLine(string line,bool hebrew) =>
        hebrew ? Regex.Replace(line.Normalize(NormalizationForm.FormKD),@"[\p{Mn}׳״'’]","")
               : line.Normalize().ToLowerInvariant();

    internal static string OmniAlphabet(string[] lines,bool hebrew)
    {
        if(hebrew)return HebrewLetters;
        var letters=lines.Where(l=>!IsHeading(l)).SelectMany(l=>NormalizeLine(l,false))
            .Where(char.IsLetter).Distinct().Order().ToArray();
        return letters.Length is >0 and <=510 ? "|"+new string(letters) : "";
    }

    static double Median(List<double> values){
        if(values.Count==0)return 0;
        values.Sort();
        return (values[values.Count/2]+values[(values.Count-1)/2])/2;
    }

    static bool DenseVocals(byte[] pcm,int frames){
        var samples=MemoryMarshal.Cast<byte,short>(pcm);
        var energy=new double[frames];
        for(int i=0;i<samples.Length;i++)energy[i/320]+=(double)samples[i]*samples[i];
        double threshold=energy.Order().ElementAt(frames*95/100)*.02;
        List<double> spans=[];
        int start=0,last=-61,count=0;
        for(int i=0;i<frames;i++){
            if(energy[i]<=threshold)continue;
            if(i-last>60){
                if(count>8)spans.Add((last-start+1)*.02);
                start=i;count=0;
            }
            count++;last=i;
        }
        if(count>8)spans.Add((last-start+1)*.02);
        return Median(spans)>3.5;
    }

    static void PrepareOmni(Span<float> scores,int width,bool dense){
        int blank=width-1,frames=scores.Length/width;
        var peaks=new float[frames];
        for(int t=0;t<frames;t++){
            var row=scores.Slice(t*width,width);
            for(int k=0;k<width;k++)row[k]-=row[blank];
            row[0]=Math.Min(row[0],1);
            peaks[t]=row[1];
            for(int k=2;k<blank;k++)peaks[t]=Math.Max(peaks[t],row[k]);
        }
        Array.Sort(peaks);
        double pos=.97*(frames-1);
        int lo=(int)pos;
        float boost=(float)Math.Clamp(-1-peaks[lo]-(pos-lo)*(peaks[(int)Math.Ceiling(pos)]-peaks[lo]),0,8);
        for(int t=0;t<frames;t++){
            for(int k=0;k<blank;k++){
                int i=t*width+k;
                if(k!=0)scores[i]+=boost;
                // For continuous singing allow one label per 60 ms, keeping the original clock.
                if(dense && t%3!=0){
                    int first=i-(t%3)*width;
                    scores[first]=Math.Max(scores[first],scores[i]);
                    scores[i]=-35;
                }
            }
        }
    }

    internal static JsonArray Align(string[] lines,byte[] data,bool hebrew,byte[]? vocals=null,List<double[]>? wordTimes=null,string? omniAlphabet=null)
    {
        bool omni=omniAlphabet!=null;
        string alphabet=omniAlphabet??(hebrew?HebrewLetters:"-|ETAONIHSRDLUMWCFGYPBVK'XJQZ");
        int width=omni?alphabet.Length+1:hebrew?32:29;
        int blank=omni?width-1:hebrew?29:0,delimiter=hebrew||omni?0:1;
        if(data.Length==0||data.Length%(width*sizeof(float))!=0||omni&&(width<3||vocals==null))return [];
        var tokens=new List<int>{blank};
        var starts=new List<(int state,string text)>();
        foreach(var line in lines){
            if((hebrew||omni) && IsHeading(line))continue;
            var normalized=omni ? NormalizeLine(line,hebrew) : hebrew ? Regex.Replace(line.Normalize(NormalizationForm.FormKD),@"[\p{Mn}׳״'’]","") : line.ToUpperInvariant();
            var words=Regex.Matches(normalized,hebrew?"[א-ת]+":omni?@"[\p{L}]+":"[A-Z']+").Select(m=>m.Value);
            var clean=string.Join("|",words);
            if(clean.Length==0)continue;
            if(starts.Count>0)tokens.AddRange([delimiter,blank]);
            starts.Add((tokens.Count,line));
            foreach(char c in clean){
                int token=alphabet.IndexOf(c);
                if(token<0)return [];
                tokens.AddRange([token,blank]);
            }
        }
        var scores=MemoryMarshal.Cast<byte,float>(data.AsSpan());
        int frames=scores.Length/width,n=tokens.Count;
        if(n<3||frames<n/2||(long)n*frames>160_000_000)return [];
        var active=(hebrew||omni) && vocals!=null ? VoiceActivity(vocals,frames) : null;
        if(active!=null && !active.Contains(true))return [];
        bool dense=omni && DenseVocals(vocals!,frames);
        if(omni){
            data=(byte[])data.Clone();
            scores=MemoryMarshal.Cast<byte,float>(data.AsSpan());
            PrepareOmni(scores,width,dense);
        }
        var inside=new bool[n];
        for(int l=0;l<starts.Count;l++)
            Array.Fill(inside,true,starts[l].state,(l+1<starts.Count?starts[l+1].state-4:n-2)-starts[l].state);
        var onset=new bool[n];
        foreach(var st in starts)onset[st.state]=true;
        float cost=dense?0:.05f;
        var path=new byte[(frames*n+3)/4];
        float Score(List<int> labels,bool trace,out int state){
            int silence=0,lastSilence=-100;
            var scores=MemoryMarshal.Cast<byte,float>(data.AsSpan());
            var prev=Enumerable.Repeat(float.NegativeInfinity,n).ToArray();
            var next=new float[n];
            prev[0]=0;
            for(int t=0;t<frames;t++){
                var row=scores.Slice(t*width,width);
                bool quiet=active!=null && !active[t];
                if(silence>=15)lastSilence=t;
                silence=quiet?silence+1:0;
                for(int i=0;i<n;i++){
                    int j=i;
                    if(i>0&&prev[i-1]>prev[j])j=i-1;
                    if(i>1&&labels[i]!=blank&&labels[i]!=labels[i-2]&&prev[i-2]>prev[j])j=i-2;
                    float score=row[labels[i]];
                    if(quiet && labels[i]!=blank && labels[i]!=delimiter)
                        score=Math.Min(score,row[blank]-25);
                    if(omni && !quiet && !inside[i] && i>0 && i<n-1)score-=(float)cost;
                    if(omni && onset[i] && i!=j && t-lastSilence<18)score+=5;
                    next[i]=prev[j]+score-(omni && silence>25 && inside[i] ? .42f : 0f);
                    if(!trace)continue;
                    int k=t*n+i;
                    path[k/4]|=(byte)((i-j)<<(2*(k%4)));
                }
                (prev,next)=(next,prev);
            }
            state=prev[n-1]>prev[n-2]?n-1:n-2;
            return prev[state]/(n/2);
        }
        var score=Score(tokens,true,out int state);
        if(!float.IsFinite(score))return [];
        var times=new double[n];
        var ends=new double[n];
        var matched=new HashSet<int>();
        for(int t=frames-1;t>=0;t--){
            if(ends[state]==0)ends[state]=(t+1)*.02;
            times[state]=t*.02+(hebrew||omni?199.5/16000:0);
            var row=scores.Slice(t*width,width);
            int best=blank;
            for(int i=0;i<width;i++)if(row[i]>row[best])best=i;
            if(tokens[state]!=blank && best==tokens[state] && (active==null || active[t]))matched.Add(state);
            int k=t*n+state;
            state-=(path[k/4]>>(2*(k%4)))&3;
        }
        if(omni){
            // Wrong lyrics can also find a path. Compare against three controls
            // with identical word lengths and character frequencies.
            if(matched.Count<.15*(n/2))return [];
            var controls=new List<double>();
            for(int seed=0;seed<3;seed++){
                var random=new Random(seed);
                var shuffled=new List<int>(tokens);
                int first=1;
                for(int i=1;i<=n;i+=2){
                    if(i<n && tokens[i]!=delimiter)continue;
                    for(int j=i-2;j>first;j-=2){
                        int k=first+2*random.Next((j-first)/2+1);
                        (shuffled[j],shuffled[k])=(shuffled[k],shuffled[j]);
                    }
                    first=i+2;
                }
                controls.Add(Score(shuffled,false,out _));
            }
            if(score-Median(controls)<.35)return [];
        }else if(matched.Count*4<n/2)return [];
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
