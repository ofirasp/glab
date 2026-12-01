"""English uses its original bundle; Hebrew loads a separate cached CTC model."""
import os
from pathlib import Path
HEBREW_CTC='imvladikon/wav2vec2-xls-r-300m-hebrew'

def load_ctc(language):
    if language=='en':
        import torchaudio
        bundle=torchaudio.pipelines.WAV2VEC2_ASR_BASE_960H
        return bundle.get_model().eval(),list(bundle.get_labels()),0,None
    from transformers import Wav2Vec2ForCTC,Wav2Vec2Processor
    root=Path(os.environ['TORCH_HOME'])/'hebrew';root.mkdir(parents=True,exist_ok=True)
    local=root/'ctc-hebrew';source=str(local) if (local/'config.json').exists() else HEBREW_CTC
    processor=Wav2Vec2Processor.from_pretrained(source,cache_dir=str(root/'hub'))
    model=Wav2Vec2ForCTC.from_pretrained(source,cache_dir=str(root/'hub'),use_safetensors=True).eval()
    if not local.exists():
        processor.save_pretrained(local);model.save_pretrained(local)
    vocab=processor.tokenizer.get_vocab();labels=['']*len(vocab)
    for label,index in vocab.items():labels[index]=label
    return model,labels,processor.tokenizer.pad_token_id,processor.feature_extractor
