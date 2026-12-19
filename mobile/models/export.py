"""Convert locally installed Song Studio models to fixed-size Core ML programs."""
import os,sys
from pathlib import Path
os.environ['TORCH_HOME']=str(Path.home()/'Documents/Codex/GuitarPracticeLabTools/vocal-models')
import torch, numpy
sys.path.append(os.environ.get("COREMLTOOLS_PATH","/private/tmp/glab-ml33"))
import coremltools as ct
torch.set_num_threads(3)
torch.set_grad_enabled(True)

class Separation(torch.nn.Module):
    def __init__(self):
        super().__init__()
        from demucs.pretrained import get_model
        net=get_model('htdemucs').models[0].eval()
        net.use_train_segment=False
        self.net=net
        self.v=net.sources.index('vocals')
        net._spec=lambda mix:self.spectrum
        net._magnitude=lambda z:z
        net._mask=lambda z,x:x
        def inverse(x,length):
            self.frequency=x[:,self.v]
            return 0.
        net._ispec=inverse
    def forward(self,mix,spectrum):
        self.spectrum=spectrum
        time=self.net(mix)
        return time[:,self.v],self.frequency

class Speech(torch.nn.Module):
    def __init__(self):
        super().__init__()
        import torchaudio
        bundle=torchaudio.pipelines.WAV2VEC2_ASR_BASE_960H
        self.net=bundle.get_model().eval()
        print(bundle.get_labels())
    def forward(self,x):
        return self.net(x)[0]

name=sys.argv[1]
if name=='Separate':
    model=Separation()
    inputs={'mix':torch.randn(1,2,131072),'spectrum':torch.randn(1,4,2048,128)}
    outputs=['wave','bins']
elif name=='Hebrew':
    from transformers import Wav2Vec2ForCTC
    class Hebrew(torch.nn.Module):
        def __init__(self):
            super().__init__()
            self.net=Wav2Vec2ForCTC.from_pretrained(Path(os.environ['TORCH_HOME'])/'hebrew/ctc-hebrew',local_files_only=True,attn_implementation='eager').eval()
            assert self.net.config.pad_token_id==29 and self.net.config.vocab_size==32
        def forward(self,x):
            return self.net(x,return_dict=False)[0]
    model=Hebrew()
    inputs={'speech':torch.randn(1,160000)}
    outputs=['logits']
else:
    model=Speech()
    inputs={'speech':torch.randn(1,160000)}
    outputs=['logits']
model.eval()
traced=torch.jit.trace(model,tuple(inputs.values()),check_trace=False)
converted=ct.convert(traced,inputs=[ct.TensorType(name=k,shape=v.shape,dtype=numpy.float32) for k,v in inputs.items()],
    outputs=[ct.TensorType(name=k,dtype=numpy.float32) for k in outputs],minimum_deployment_target=ct.target.iOS16,
    convert_to='mlprogram',skip_model_load=True)
converted.save(str(Path(sys.argv[2])/(name+'.mlpackage')))
