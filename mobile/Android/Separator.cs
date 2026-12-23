namespace GuitarLab.Mobile;

// Spleeter two-stem separation. Port of GLSeparate in App/OnDeviceAudio.m, so
// both phones produce the same vocal and backing tracks from the same model.
sealed class Separator(Action<float[],float[]> masks,int threads)
{
    public const int Rate=44100;
    const int F=4096,Bands=1024,T=512,Hop=1024,L=T*Hop,Post=2048;
    public const int MagnitudeSize=2*T*Bands,MaskSize=4*T*Bands;

    readonly Fft wide=new(F),narrow=new(Post);
    readonly float[] win=Hann(F,F),post=Hann(Post,Post-1);
    readonly float[] spectrumRe=new float[T*F],spectrumIm=new float[T*F];
    readonly ParallelOptions lanes=new(){MaxDegreeOfParallelism=threads};
    sealed class Lane {public readonly float[] Re=new float[F],Im=new float[F],Energy=new float[Bands],Gains=new float[Bands];}
    // Vocals left and right, then accompaniment left and right.
    readonly float[][] stems=[..Enumerable.Range(0,4).Select(_=>new float[L+F+Post])];
    readonly float[][] output=[new float[L+2*Post],new float[L+2*Post]];

    static float[] Hann(int size,int period)=>
        [..Enumerable.Range(0,size).Select(i=>(float)(.5-.5*Math.Cos(2*Math.PI*i/period)))];

    // read fills interleaved stereo and returns the number of frames, 0 at the end.
    public void Run(Func<float[],int,int,int> read,Action<float[],float[],int,int> vocals,
        Action<float[],float[],int,int> backing,Action<int>? progress=null)
    {
        var input=new float[2*(L+F)];
        var magnitude=new float[MagnitudeSize];
        var mask=new float[MaskSize];
        int have=0,done=0;
        bool ended=false,first=true;
        while(true){
            while(!ended && have<L+F){
                int n=read(input,have,L+F-have);
                if(n<=0)ended=true;else have+=n;
            }
            if(have==0)break;
            int len=Math.Min(L,have);
            bool last=ended && have<=L;
            Array.Clear(input,2*have,input.Length-2*have);
            Parallel.For(0,T,lanes,t=>{
                var re=spectrumRe.AsSpan(t*F,F);
                var im=spectrumIm.AsSpan(t*F,F);
                for(int i=0;i<F;i++){
                    re[i]=input[2*(t*Hop+i)]*win[i];
                    im[i]=input[2*(t*Hop+i)+1]*win[i];
                }
                wide.Run(re,im);
                for(int k=0;k<Bands;k++){
                    int j=(F-k)&(F-1);
                    float a=re[k],b=im[k],c=re[j],d=im[j];
                    magnitude[t*Bands+k]=.5f*MathF.Sqrt((a+c)*(a+c)+(b-d)*(b-d));
                    magnitude[(T+t)*Bands+k]=.5f*MathF.Sqrt((b+d)*(b+d)+(c-a)*(c-a));
                }
            });
            masks(magnitude,mask);
            Overlapped((len+Hop-1)/Hop,(t,lane)=>{
                var re=lane.Re;
                var im=lane.Im;
                for(int stem=0;stem<2;stem++){
                    for(int k=0;k<Bands;k++){
                        int j=(F-k)&(F-1);
                        float a=spectrumRe[t*F+k],b=spectrumIm[t*F+k],c=spectrumRe[t*F+j],d=spectrumIm[t*F+j];
                        float left=Ratio(mask,magnitude,0,t,k),right=Ratio(mask,magnitude,1,t,k);
                        if(stem==1){left=1-left;right=1-right;}
                        // Two real channels share one transform. Split, scale and rejoin them.
                        float lr=.5f*(a+c)*left,li=.5f*(b-d)*left,rr=.5f*(b+d)*right,ri=.5f*(c-a)*right;
                        re[k]=lr-ri;im[k]=li+rr;
                        re[j]=lr+ri;im[j]=rr-li;
                    }
                    Array.Clear(re,Bands,F-2*Bands+1);
                    Array.Clear(im,Bands,F-2*Bands+1);
                    Add(lane,wide,win,stems[2*stem],stems[2*stem+1],Post+t*Hop);
                }
            });
            vocals(stems[0],stems[1],Post,len);
            if(last)foreach(var s in stems)Array.Clear(s,Post+len,F);
            int skip=first?Post:0,count=len+(last?Post:0);
            Moderate(count);
            backing(output[0],output[1],skip,count-skip);
            done+=len;
            progress?.Invoke(done);
            if(last)break;
            foreach(var o in output){
                Array.Copy(o,L,o,0,Post);
                Array.Clear(o,Post,L+Post);
            }
            foreach(var s in stems){
                Array.Copy(s,L,s,0,F+Post);
                Array.Clear(s,F+Post,L);
            }
            Array.Copy(input,2*L,input,0,2*(have-L));
            have-=L;
            first=false;
        }
    }

    static float Ratio(float[] mask,float[] magnitude,int channel,int t,int k){
        int i=(channel*T+t)*Bands+k;
        float a=mask[i]*magnitude[i],b=mask[i+2*T*Bands]*magnitude[i];
        float ratio=(a*a+5e-11f)/(a*a+b*b+1e-10f);
        return float.IsFinite(ratio)?ratio:throw new InvalidDataException("Vocal separation failed. Original kept.");
    }
    // Windows four hops apart do not overlap, so each group can add its output in parallel.
    void Overlapped(int count,Action<int,Lane> work){
        for(int group=0;group<4;group++){
            int first=group;
            Parallel.For(0,(count-first+3)/4,lanes,()=>new Lane(),(i,_,lane)=>{work(first+4*i,lane);return lane;},_=>{});
        }
    }
    // Hann analysis and synthesis at 75% overlap sums to 1.5.
    static void Add(Lane lane,Fft fft,float[] window,float[] left,float[] right,int offset){
        var re=lane.Re;
        var im=lane.Im;
        fft.Run(im,re);
        float scale=1/(1.5f*fft.Size);
        for(int i=0;i<fft.Size;i++){
            left[offset+i]+=re[i]*window[i]*scale;
            right[offset+i]+=im[i]*window[i]*scale;
        }
    }
    // Reduce remaining vocal energy in the backing only. The vocal stem stays unchanged.
    void Moderate(int length){
        Overlapped((length+Post/4-1)/(Post/4),(frame,lane)=>{
            int i=frame*(Post/4);
            var (re,im,energy,gains)=(lane.Re,lane.Im,lane.Energy,lane.Gains);
            for(int stem=0;stem<2;stem++){
                var left=stems[2*stem];
                var right=stems[2*stem+1];
                for(int n=0;n<Post;n++){re[n]=left[i+n]*post[n];im[n]=right[i+n]*post[n];}
                narrow.Run(re,im);
                for(int k=0;k<Bands;k++){
                    int j=(Post-k)&(Post-1);
                    float a=re[k],b=im[k],c=re[j],d=im[j];
                    float e=.5f*(MathF.Sqrt((a+c)*(a+c)+(b-d)*(b-d))+MathF.Sqrt((b+d)*(b+d)+(c-a)*(c-a)));
                    if(stem==0)energy[k]=e;
                    else gains[k]=1-.3f*MathF.Pow(energy[k]/(energy[k]+e+1e-7f),2.5f);
                }
            }
            for(int k=0;k<Bands;k++){
                re[k]*=gains[k];im[k]*=gains[k];
                if(k>0){re[Post-k]*=gains[k];im[Post-k]*=gains[k];}
            }
            Add(lane,narrow,post,output[0],output[1],i);
        });
    }

    // In-place complex transform. Swapping the arguments gives the unscaled inverse.
    sealed class Fft
    {
        public readonly int Size;
        readonly int[] order;
        readonly float[] cos,sin;
        public Fft(int size){
            Size=size;
            order=new int[size];
            for(int i=1;i<size;i++)order[i]=order[i>>1]>>1|((i&1)==1?size>>1:0);
            cos=[..Enumerable.Range(0,size/2).Select(i=>(float)Math.Cos(2*Math.PI*i/size))];
            sin=[..Enumerable.Range(0,size/2).Select(i=>(float)-Math.Sin(2*Math.PI*i/size))];
        }
        public void Run(Span<float> x,Span<float> y){
            x=x[..Size];y=y[..Size];
            for(int i=0;i<Size;i++){
                int j=order[i];
                if(j>i){(x[i],x[j])=(x[j],x[i]);(y[i],y[j])=(y[j],y[i]);}
            }
            for(int half=1;half<Size;half*=2){
                int step=Size/(2*half);
                for(int start=0;start<Size;start+=2*half)
                    for(int k=0;k<half;k++){
                        int a=start+k,b=a+half;
                        float c=cos[k*step],s=sin[k*step];
                        float p=x[b]*c-y[b]*s,q=x[b]*s+y[b]*c;
                        x[b]=x[a]-p;y[b]=y[a]-q;
                        x[a]+=p;y[a]+=q;
                    }
            }
        }
    }
}

// Band-limited conversion between audio sample rates.
sealed class Resampler
{
    readonly int up,down,taps;
    readonly float[] table,history;
    int filled,phase,head;
    public Resampler(int from,int to){
        int a=from,b=to;
        while(b!=0)(a,b)=(b,a%b);
        up=to/a;down=from/a;
        double cut=Math.Min(1,(double)to/from)*.95;
        int half=(int)Math.Ceiling(16/cut);
        taps=2*half;
        table=new float[up*taps];
        history=new float[2*taps];
        for(int p=0;p<up;p++){
            double sum=0;
            for(int i=0;i<taps;i++){
                double x=i-half+1-(double)p/up;
                double w=Math.Abs(x)>=half?0:.5+.5*Math.Cos(Math.PI*x/half);
                double value=(Math.Abs(x)<1e-9?cut:Math.Sin(Math.PI*x*cut)/(Math.PI*x))*w;
                table[p*taps+i]=(float)value;
                sum+=value;
            }
            for(int i=0;i<taps;i++)table[p*taps+i]/=(float)sum;
        }
        filled=half-1;
    }
    public void Add(float sample,Action<float> emit){
        // Mirrored ring keeps each convolution contiguous without shifting the history.
        if(filled==taps){
            if(++head==taps)head=0;
            filled--;
        }
        int slot=head+filled++;
        if(slot>=taps)slot-=taps;
        history[slot]=history[slot+taps]=sample;
        while(filled==taps && phase<up){
            float sum=0;
            int row=phase*taps;
            for(int i=0;i<taps;i++)sum+=history[head+i]*table[row+i];
            emit(sum);
            phase+=down;
        }
        if(filled==taps)phase-=up;
    }
    // Release the samples still waiting for their right-hand context.
    public void Finish(Action<float> emit){
        for(int i=0;i<taps/2;i++)Add(0,emit);
    }
}
