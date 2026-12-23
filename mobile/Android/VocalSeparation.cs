using Android.Media;
using Microsoft.ML.OnnxRuntime;
using Path=System.IO.Path;

namespace GuitarLab.Mobile;

// Runs the bundled Spleeter model and writes the same stems as the iPhone app.
static class VocalSeparation
{
    // music and speech receive 16 kHz signed mono audio of the backing and vocals,
    // for chord and lyric analysis.
    public static void Run(string audio,string work,string backing,string vocals,string music,string? speech,Action<int> progress)
    {
        // The runtime reads the model from a file. Assets are not files on Android.
        var model=Path.Combine(work,"spleeter.onnx");
        using(var source=Android.App.Application.Context.Assets!.Open("Spleeter.onnx"))
        using(var copy=File.Create(model))source.CopyTo(copy);
        // Reuse the working buffers across fixed-size blocks instead of allocating per layer.
        int threads=Math.Clamp(System.Environment.ProcessorCount/2,2,4);
        using var options=new SessionOptions{EnableMemoryPattern=true,
            GraphOptimizationLevel=GraphOptimizationLevel.ORT_ENABLE_ALL,
            IntraOpNumThreads=threads};
        options.AddSessionConfigEntry("session.intra_op.allow_spinning","0");
        using var net=new InferenceSession(model,options);
        File.Delete(model);
        using var run=new RunOptions();
        using var input=new StereoReader(audio);
        using var solo=new AacFile(vocals);
        using var mix=new AacFile(backing);
        using var musicMono=new MonoFile(music);
        using var speechMono=speech==null?null:new MonoFile(speech);
        int shown=-1;
        new Separator((magnitude,masks)=>{
            using var x=OrtValue.CreateTensorValueFromMemory(magnitude,[1,2,512,1024]);
            using var y=OrtValue.CreateTensorValueFromMemory(masks,[1,4,512,1024]);
            net.Run(run,["magnitude"],[x],["masks"],[y]);
        },threads).Run(input.Read,(left,right,start,count)=>{
            solo.Write(left,right,start,count);
            speechMono?.Write(left,right,start,count);
        },(left,right,start,count)=>{
            mix.Write(left,right,start,count);
            musicMono.Write(left,right,start,count);
        },done=>{
            int percent=(int)Math.Min(100,100*(done/(double)Separator.Rate)/input.Duration);
            if(percent!=shown)progress(shown=percent);
        });
        musicMono.Finish();
        speechMono?.Finish();
        solo.Finish();
        mix.Finish();
    }

    // 16 kHz signed mono samples without a header.
    sealed class MonoFile(string path):IDisposable
    {
        readonly BinaryWriter output=new(new BufferedStream(File.Create(path)));
        readonly Resampler rate=new(Separator.Rate,16000);
        void Emit(float x)=>output.Write((short)Math.Clamp(x*32767,-32768,32767));
        public void Write(float[] left,float[] right,int start,int count){
            Action<float> emit=Emit;
            for(int i=start;i<start+count;i++)rate.Add((left[i]+right[i])/2,emit);
        }
        public void Finish()=>rate.Finish(Emit);
        public void Dispose()=>output.Dispose();
    }

    // Decodes MP3 audio to 44.1 kHz stereo.
    sealed class StereoReader:IDisposable
    {
        readonly NLayer.MpegFile mp3;
        readonly Resampler[]? rates;
        readonly float[] block=new float[8192];
        readonly List<float> left=[],right=[];
        readonly Action<float> addLeft,addRight;
        int next;
        bool ended;
        public double Duration=>mp3.Duration.TotalSeconds;
        public StereoReader(string file){
            mp3=new(file);
            addLeft=left.Add;addRight=right.Add;
            if(mp3.SampleRate!=Separator.Rate)
                rates=[new(mp3.SampleRate,Separator.Rate),new(mp3.SampleRate,Separator.Rate)];
        }
        public int Read(float[] target,int at,int count){
            while(next==left.Count && !ended){
                left.Clear();right.Clear();next=0;
                int n=mp3.ReadSamples(block,0,block.Length),channels=mp3.Channels;
                for(int i=0;i+channels<=n;i+=channels){
                    float a=block[i],b=block[i+channels-1];
                    if(rates==null){left.Add(a);right.Add(b);}
                    else{rates[0].Add(a,addLeft);rates[1].Add(b,addRight);}
                }
                if(n<=0){
                    ended=true;
                    rates?[0].Finish(left.Add);
                    rates?[1].Finish(right.Add);
                }
            }
            count=Math.Min(count,left.Count-next);
            for(int i=0;i<count;i++,next++){
                target[2*(at+i)]=left[next];
                target[2*(at+i)+1]=right[next];
            }
            return count;
        }
        public void Dispose()=>mp3.Dispose();
    }

    // AAC in an M4A file, at the bit rate the iPhone app uses.
    sealed class AacFile:IDisposable
    {
        const string Mime="audio/mp4a-latm";
        readonly MediaCodec codec;
        readonly MediaMuxer muxer;
        readonly MediaCodec.BufferInfo info=new();
        const int Chunk=8192;
        Task pending=Task.CompletedTask;
        int track=-1;
        bool ended;
        long sent;
        // The encoder delays its output by 2048 samples and the file does not record that.
        // Leave out as many at the start so the stems stay in time with the original.
        const int Delay=2048;
        int skip=Delay;
        public AacFile(string path){
            using var format=MediaFormat.CreateAudioFormat(Mime,Separator.Rate,2);
            format.SetInteger(MediaFormat.KeyBitRate,192000);
            format.SetInteger(MediaFormat.KeyAacProfile,(int)MediaCodecProfileType.Aacobjectlc);
            format.SetInteger(MediaFormat.KeyMaxInputSize,Chunk);
            muxer=new(path,MuxerOutputType.Mpeg4);
            codec=MediaCodec.CreateEncoderByType(Mime);
            codec.Configure(format,null,null,MediaCodecConfigFlags.Encode);
            codec.Start();
        }
        public void Write(float[] left,float[] right,int start,int count){
            int drop=Math.Min(skip,count);
            skip-=drop;start+=drop;count-=drop;
            if(count==0)return;
            var pcm=new byte[4*count];
            for(int i=0;i<count;i++){
                BitConverter.TryWriteBytes(pcm.AsSpan(4*i),(short)Math.Clamp(left[start+i]*32767,-32768,32767));
                BitConverter.TryWriteBytes(pcm.AsSpan(4*i+2),(short)Math.Clamp(right[start+i]*32767,-32768,32767));
            }
            // Encode while the next block is separated.
            pending.GetAwaiter().GetResult();
            pending=Task.Run(()=>{
                for(int at=0;at<pcm.Length;at+=Chunk)Send(pcm,at,Math.Min(Chunk,pcm.Length-at),MediaCodecBufferFlags.None);
            });
        }
        void Send(byte[] pcm,int at,int size,MediaCodecBufferFlags flags){
            int slot;
            while((slot=codec.DequeueInputBuffer(10000))<0)Drain(false);
            var buffer=codec.GetInputBuffer(slot)!;
            buffer.Clear();
            buffer.Put(pcm,at,size);
            codec.QueueInputBuffer(slot,0,size,sent*1000000/Separator.Rate,flags);
            sent+=size/4;
            Drain(false);
        }
        void Drain(bool end){
            while(!ended){
                int slot=codec.DequeueOutputBuffer(info,end?10000:0);
                if(slot==(int)MediaCodecInfoState.OutputFormatChanged){
                    track=muxer.AddTrack(codec.OutputFormat);
                    muxer.Start();
                }else if(slot>=0){
                    if(info.Size>0 && (info.Flags&MediaCodecBufferFlags.CodecConfig)==0)
                        muxer.WriteSampleData(track,codec.GetOutputBuffer(slot)!,info);
                    codec.ReleaseOutputBuffer(slot,false);
                    if((info.Flags&MediaCodecBufferFlags.EndOfStream)!=0)ended=true;
                }else if(!end)return;
            }
        }
        public void Finish(){
            Write(new float[Delay],new float[Delay],0,Delay);
            pending.GetAwaiter().GetResult();
            Send([],0,0,MediaCodecBufferFlags.EndOfStream);
            Drain(true);
            muxer.Stop();
        }
        public void Dispose(){
            // The encoder may still be in use if separation stopped early.
            try{pending.Wait();}catch(AggregateException){}
            codec.Release();codec.Dispose();
            muxer.Release();muxer.Dispose();
            info.Dispose();
        }
    }
}
