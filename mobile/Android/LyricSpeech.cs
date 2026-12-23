using Microsoft.ML.OnnxRuntime;
using System.Runtime.InteropServices;
using System.Text.Json.Nodes;
using Path=System.IO.Path;

namespace GuitarLab.Mobile;

// Runs the bundled Omnilingual model on separated vocals. Writes the same letter
// scores as GLSpeech in the iPhone app, for LyricAlignment.
static class LyricSpeech
{
    const int Window=160000,Frames=499,Features=512,Vocabulary=9812;

    static string Asset(string name,string work){
        var path=Path.Combine(work,name);
        using var source=Android.App.Application.Context.Assets!.Open(name);
        using var copy=File.Create(path);
        source.CopyTo(copy);
        return path;
    }

    // Returns null when the model has no token for one of the letters.
    // pcm is 16 kHz signed mono audio.
    public static byte[]? Scores(byte[] pcm,string alphabet,string work,Action<int> progress)
    {
        JsonArray tokens;
        using(var source=Android.App.Application.Context.Assets!.Open("omni-vocabulary.json"))
            tokens=JsonNode.Parse(source)!.AsArray();
        if(tokens.Count!=Vocabulary)throw new InvalidDataException("Unexpected Omnilingual vocabulary.");
        var lookup=new Dictionary<string,int>();
        for(int i=0;i<tokens.Count;i++)lookup.TryAdd((string)tokens[i]!,i);
        // Token zero is the CTC blank and goes last.
        int width=alphabet.Length+1;
        var ids=new int[width];
        for(int k=0;k<width-1;k++)
            if(!lookup.TryGetValue(k==0?" ":alphabet[k].ToString(),out ids[k]))return null;

        // Reuse buffers for repeated windows. Keep weights mapped to limit peak memory.
        using var options=new SessionOptions{EnableMemoryPattern=true,
            IntraOpNumThreads=Math.Clamp(System.Environment.ProcessorCount/2,2,4)};
        options.AddSessionConfigEntry("session.disable_prepacking","1");
        options.AddSessionConfigEntry("session.intra_op.allow_spinning","0");
        Asset("omnilingual.bin",work);
        using var front=new InferenceSession(Asset("omnilingual-front.onnx",work),options);
        using var body=new InferenceSession(Asset("omnilingual.onnx",work),options);
        using var run=new RunOptions();
        var cpu=OrtMemoryInfo.DefaultInstance;
        var x=new float[Window];
        var features=new float[Frames*Features];
        var logits=new float[Frames*Vocabulary];
        int total=pcm.Length/2;
        using var output=new MemoryStream();
        // Keep the central eight seconds of each window to avoid padding at its edges.
        for(int start=0;start<total;start+=128000){
            var samples=MemoryMarshal.Cast<byte,short>(pcm);
            int lo=Math.Max(0,16000-start),hi=Math.Min(Window,total-start+16000);
            Array.Clear(x);
            double sum=0,squares=0;
            for(int i=lo;i<hi;i++){
                x[i]=samples[start+i-16000]/32768f;
                sum+=x[i];squares+=(double)x[i]*x[i];
            }
            double mean=sum/(hi-lo),scale=1/Math.Sqrt(Math.Max(0,squares/(hi-lo)-mean*mean)+1e-7);
            for(int i=lo;i<hi;i++)x[i]=(float)((x[i]-mean)*scale);
            // Each feature frame depends on 400 samples only. Small pieces give the
            // same features with far less memory.
            for(int at=0;at<Frames;at+=250){
                int n=Math.Min(250,Frames-at);
                using var audio=OrtValue.CreateTensorValueFromMemory(cpu,x.AsMemory(at*320,n*320+80),[1,n*320+80]);
                using var part=OrtValue.CreateTensorValueFromMemory(cpu,features.AsMemory(at*Features,n*Features),[1,n,Features]);
                front.Run(run,["x"],[audio],["features"],[part]);
            }
            using(var input=OrtValue.CreateTensorValueFromMemory(features,[1,Frames,Features]))
            using(var scores=OrtValue.CreateTensorValueFromMemory(logits,[1,Frames,Vocabulary]))
                body.Run(run,["features"],[input],["logits"],[scores]);
            var row=new float[width];
            for(int i=0;i<400 && start+i*320<total;i++){
                for(int k=0;k<width;k++){
                    row[k]=logits[(i+50)*Vocabulary+ids[k]];
                    if(!float.IsFinite(row[k]))throw new InvalidDataException("Invalid lyric scores.");
                }
                output.Write(MemoryMarshal.AsBytes<float>(row));
            }
            progress((int)(100L*Math.Min(total,start+128000)/total));
        }
        return output.ToArray();
    }
}
