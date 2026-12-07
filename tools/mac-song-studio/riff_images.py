"""Local image recognition; keep a stable conversion for safe upload retries."""
import hashlib,json,subprocess,tempfile
from pathlib import Path

def prepare_riff_file(file,helper=None,cache=None):
 source=Path(file)
 if source.suffix.lower()=='.pdf':return source,{}
 helper=Path(helper or Path(__file__).with_name('RiffImageImport'))
 if not helper.is_file():raise ValueError('The riff image reader is missing. Install the latest Song Studio app.')
 cache=Path(cache or Path.home()/'Library/Caches/GuitarLabSongStudio/riff-images-v2')
 cache.mkdir(parents=True,exist_ok=True)
 digest=hashlib.sha256(b'riff-image-v2\0'+source.read_bytes()).hexdigest()
 result=cache/(digest+'.pdf');metadata=cache/(digest+'.json')
 if result.is_file() and metadata.is_file() and result.stat().st_size<=20*1024*1024:
  with result.open('rb') as data:
   if data.read(5)==b'%PDF-':
    try:return result,json.loads(metadata.read_text())
    except (ValueError,OSError):pass
 with tempfile.TemporaryDirectory(prefix='convert-',dir=cache) as temporary:
  generated=Path(temporary)/'riff.pdf'
  try:process=subprocess.run([str(helper),str(source),str(generated)],capture_output=True,text=True,timeout=180)
  except subprocess.TimeoutExpired as error:raise ValueError('Reading the riff image took too long. Crop it to a shorter, clearer tab part and try again.') from error
  if process.returncode or not generated.is_file():raise ValueError(process.stderr.strip()[-500:] or 'Could not read this riff image. Choose a clear JPG or PNG.')
  if generated.stat().st_size>20*1024*1024:raise ValueError('The riff image reference exceeds 20 MB. Use a smaller image.')
  try:info=json.loads(process.stdout)
  except ValueError as error:raise ValueError('The image reader returned an incomplete result. Please retry.') from error
  generated.replace(result)
  pending=Path(temporary)/'metadata.json';pending.write_text(json.dumps(info));pending.replace(metadata)
 return result,info
