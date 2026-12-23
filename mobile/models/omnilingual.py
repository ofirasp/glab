"""Export Omnilingual 300M CTC for Android.

Usage: omnilingual.py FOLDER, with model.onnx and tokens.txt from
https://huggingface.co/csukuangfj/sherpa-onnx-omnilingual-asr-1600-languages-300M-ctc-2025-11-12
at revision 98ab94b2a45a0d13f852c80ae77c52766ac1ea25 in the folder. Needs onnx
and onnxruntime. Copy the contents of FOLDER/out to mobile/Android/Models.
"""
import hashlib
import json
import sys
import tempfile
from pathlib import Path
import onnx
import onnx.utils
from onnxruntime.quantization import QuantType, quantize_dynamic

folder=Path(sys.argv[1])
out=folder/'out'
out.mkdir()
digest=hashlib.sha256()
with open(folder/'model.onnx','rb') as f:
    while block:=f.read(1<<20):
        digest.update(block)
assert digest.hexdigest()=='25f6faecf3f541626e6d3b793103d9544c2f52b0f4f40373b4e2720ac3ff77d5'

# The convolutions at the start need far more memory than the rest. Keep them
# in a separate model so the app can run them in short pieces.
cut='/model/feature_extractor/Transpose_output_0'
model=onnx.load(folder/'model.onnx')
for node in model.graph.node:
    for names in (node.input,node.output):
        for i,name in enumerate(names):
            if name==cut:
                names[i]='features'
kept=[v for v in model.graph.value_info if v.name not in (cut,'features')]
del model.graph.value_info[:]
model.graph.value_info.extend(kept)
model.graph.value_info.append(onnx.helper.make_tensor_value_info('features',onnx.TensorProto.FLOAT,['N','frames',512]))
parts=onnx.utils.Extractor(model)
onnx.save_model(parts.extract_model(['x'],['features']),out/'omnilingual-front.onnx')

# Scale each channel separately. One scale per matrix, as in the published INT8
# model, misplaced some sung lines.
with tempfile.TemporaryDirectory(dir=folder) as temp:
    plain,packed=Path(temp)/'plain.onnx',Path(temp)/'packed.onnx'
    onnx.save_model(parts.extract_model(['features'],['logits']),plain,save_as_external_data=True,location='plain.bin')
    quantize_dynamic(plain,packed,op_types_to_quantize=['MatMul'],per_channel=True,weight_type=QuantType.QInt8,
        use_external_data_format=True,extra_options={'MatMulConstBOnly':True})
    onnx.save_model(onnx.load(packed),out/'omnilingual.onnx',save_as_external_data=True,
        all_tensors_to_one_file=True,location='omnilingual.bin',size_threshold=1024)

tokens={}
for line in open(folder/'tokens.txt',encoding='utf8').read().split('\n'):
    if line:
        token,i=line.rsplit(' ',1)
        tokens[int(i)]=token
assert len(tokens)==9812 and tokens[0]=='<s>'
(out/'omni-vocabulary.json').write_text(json.dumps([tokens[i] for i in range(len(tokens))],ensure_ascii=False),encoding='utf8')
