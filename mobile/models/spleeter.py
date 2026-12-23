"""Export Deezer 2stems checkpoint to Core ML, or to ONNX for Android.

Run "extract CHECKPOINT" with TensorFlow, then "convert" or "onnx" with torch,
all in the same folder. Copy Spleeter.onnx to mobile/Android/Models.
"""
import sys
import numpy as np
if sys.argv[1]=='extract':
    import tensorflow as tf
    reader=tf.train.load_checkpoint(sys.argv[2])
    np.savez('weights.npz',**{k:reader.get_tensor(k) for k in reader.get_variable_to_shape_map()})
    sys.exit()

import torch
import torch.nn.functional as F
torch.set_num_threads(3)
weights={k:torch.from_numpy(np.asarray(a)) for k,a in np.load('weights.npz').items()}

def params(name,i,*keys):
    prefix=name+(f'_{i}' if i else '')+'/'
    return [weights[prefix+k] for k in keys]

def conv(i,up=False):
    w,b=params('conv2d_transpose' if up else 'conv2d',i,'kernel','bias')
    return w.permute(3,2,0,1).contiguous(),b

def norm(x,i):
    return F.batch_norm(x,*params('batch_normalization',i,'moving_mean','moving_variance','gamma','beta'),eps=.001)

def stem(x,s):
    skips=[]
    for i in range(6):
        # TensorFlow SAME padding for odd kernels at stride two.
        y=F.conv2d(F.pad(x,(1,2,1,2)),*conv(7*s+i),stride=2)
        skips.append(y)
        if i<5:
            x=F.leaky_relu(norm(y,12*s+i),.2)
    x=skips.pop()
    for i in range(6):
        x=F.conv_transpose2d(x,*conv(6*s+i,True),stride=2,padding=1)[:,:,:-1,:-1]
        x=norm(F.relu(x),12*s+6+i)
        if skips:
            x=torch.cat([skips.pop(),x],1)
    return torch.sigmoid(F.conv2d(x,*conv(7*s+6),padding=3,dilation=2))

class Masks(torch.nn.Module):
    def forward(self,x):
        return torch.cat([stem(x,0),stem(x,1)],1)

x=torch.zeros(1,2,512,1024)
if sys.argv[1]=='onnx':
    torch.onnx.export(Masks().eval(),x,'Spleeter.onnx',input_names=['magnitude'],
                      output_names=['masks'],opset_version=17)
    sys.exit()

import coremltools as ct
traced=torch.jit.trace(Masks().eval(),x,check_trace=False)
ct.convert(traced,inputs=[ct.TensorType(name='magnitude',shape=x.shape)],
           outputs=[ct.TensorType(name='masks',dtype=np.float32)],
           minimum_deployment_target=ct.target.iOS16,compute_precision=ct.precision.FLOAT32,
           convert_to='mlprogram',skip_model_load=True).save('Spleeter.mlpackage')
