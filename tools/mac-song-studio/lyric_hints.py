#!/usr/bin/env python3
"""English/Hebrew lyric timing candidates; runs on the Mac, never overwrites chord edits."""
import argparse,hashlib,json,os,re,subprocess,sys
from pathlib import Path
from lyric_progress import progress,run
from lyric_result import write_result
from lyric_language import language

def main():
 p=argparse.ArgumentParser();p.add_argument('--job',type=Path,required=True);p.add_argument('--models',type=Path,required=True);args=p.parse_args()
 job=args.job;models=args.models;here=Path(__file__).parent
 progress(18,'Reading lyrics from the PDF…')
 from pypdf import PdfReader
 text='\n'.join(page.extract_text(extraction_mode='layout') for page in PdfReader(job/'source.pdf').pages)
 pdf_text=text
 supplied=(job/'supplied-lyrics.txt').read_text(encoding='utf-8') if (job/'supplied-lyrics.txt').exists() else ''
 lang=language(supplied or text)
 env=os.environ.copy()
 if lang=='he' or language(pdf_text)=='he':
  dependencies=models.parent/'hebrew-lyric-libraries';marker=dependencies/'.ready-v1'
  if not marker.exists():
   progress(19,'Preparing Hebrew lyric tools; first use downloads the models…')
   subprocess.run([sys.executable,'-m','pip','install','--target',str(dependencies),'--upgrade','transformers==4.46.3','numpy<2','pymupdf==1.26.6'],check=True,env=env)
   marker.write_text('ready')
  env['PYTHONPATH']=str(dependencies)+os.pathsep+env.get('PYTHONPATH','')
  sys.path.insert(0,str(dependencies))
 context=json.loads((job/'context.json').read_text())
 if language(pdf_text)=='he':
  from lyric_hebrew_pdf import extract
  lines,sequence=extract(job/'source.pdf',set(context['sequence']))
  if sum(len(line['words']) for line in lines)<3:raise ValueError('No readable Hebrew lyrics below the PDF chords were found.')
  (job/'pdf-lines.json').write_text(json.dumps(lines,ensure_ascii=False))
  (job/'pdf-sequence.json').write_text(json.dumps(sequence))
  text='\n'.join(line['text'] for line in lines)
 if supplied:
  from supplied_lyrics import stage as stage_supplied
  stage_supplied(job,supplied);text=supplied
 (job/'lyrics.txt').write_text(text)
 if hashlib.sha256((job/'source.mp3').read_bytes()).hexdigest().lower()!=context['audioSha256'].lower():raise ValueError('The recording changed; reconnect and try again.')
 env['TORCH_HOME']=str(models);env['OMP_NUM_THREADS']='3';env['NUMBA_CACHE_DIR']=str(models/'numba-cache');os.environ['NUMBA_CACHE_DIR']=env['NUMBA_CACHE_DIR']
 source_hash=context['audioSha256'].lower();stamp=job/'vocal-source.sha256'
 vocals=job/'separated/htdemucs/source/vocals.wav'
 cached=stamp.exists() and stamp.read_text()==source_hash and vocals.is_file()
 if not cached:
  import shutil
  shutil.rmtree(job/'vocals',ignore_errors=True)
  (job/'whisper.json').unlink(missing_ok=True)
  progress(20,'Separating vocals…' if (models/'hub/checkpoints/955717e8-8726e21a.th').exists() else 'Downloading the vocal model, then separating vocals…')
  run([sys.executable,'-m','demucs','--two-stems','vocals','-n','htdemucs','-d','cpu','--shifts','1','--segment','7','--overlap','0.25','-j','1','--out',str(job/'separated'),str(job/'source.mp3')],env=env,kind='separate')
  stamp.write_text(source_hash)
 vocals=job/'separated/htdemucs/source/vocals.wav'
 progress(55,'Aligning the printed lyrics; loading the speech model…')
 run([sys.executable,str(here/'lyric_ctc.py'),str(vocals),str(job/'lyrics.txt'),str(job/'vocals')],env=env)
 progress(75,'Checking the sung words independently; loading the speech model…')
 duration=float(subprocess.check_output(['ffprobe','-v','error','-show_entries','format=duration','-of','default=noprint_wrappers=1:nokey=1',str(vocals)],text=True))
 speech_model='small' if lang=='he' else 'base.en'
 if not (job/'whisper.json').exists():
  code="import torch,whisper,json,sys; torch.set_num_threads(3); model=whisper.load_model(sys.argv[4],device='cpu',download_root=sys.argv[2]); result=model.transcribe(sys.argv[1],language=sys.argv[5],fp16=False,word_timestamps=True,temperature=0,condition_on_previous_text=False,verbose=True); open(sys.argv[3],'w').write(json.dumps(result))"
  run([sys.executable,'-u','-c',code,str(vocals),str(models/'whisper'),str(job/'whisper.json'),speech_model,lang],env=env,kind='recognize',duration=duration)
 progress(93,'Comparing word timings and rejecting uncertain hints…')
 subprocess.run([sys.executable,str(here/'lyric_compare.py'),str(job)],env=env,check=True)
 progress(95,'Matching reliable words to the PDF chords…')
 subprocess.run([sys.executable,str(here/'lyric_map_pdf.py'),str(job)],env=env,check=True)
 hints=json.loads((job/'word-chord-hints.json').read_text())['hints']
 result=write_result(job,context,hints)
 print(result['message'],flush=True)
if __name__=='__main__':main()
