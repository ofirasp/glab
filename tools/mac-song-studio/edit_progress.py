"""Overall Edit-save estimates, advanced by acknowledged files and tool output."""
import json,math,subprocess
from pathlib import Path
from lyric_progress import output_progress

class EditProgress:
 def __init__(self,config):
  self.files={}
  for kind,key in [('image','images'),('riff','riffPdfs')]:
   for value in config.get(key,[]):self.files[(kind,value)]=max(65536,Path(value).stat().st_size)
  for kind,key in [('image-remove','removeImages'),('riff-remove','removeRiffs')]:
   for value in config.get(key,[]):self.files[(kind,value)]=65536
  for value in config.get('riffTexts',[]):self.files[('riff-text',value['id'])]=max(65536,len(value['text'].encode()))
  weights=[('connect',2),('save',8)]
  if self.files:weights.append(('files',30))
  if config.get('prepareEditLyrics'):weights.append(('lyrics',70))
  if config.get('generateAutoPdf'):weights.append(('auto',20 if config.get('prepareEditLyrics') else 70))
  weights.append(('finish',3));total=sum(weight for _,weight in weights);position=0;self.bounds={}
  for name,weight in weights:self.bounds[name]=(99*position/total,99*(position+weight)/total);position+=weight
  self.phase='connect';self.last=0.;self.completed=set()
 def values(self,values):
  values=dict(values);values.pop('overall',None)
  percent=values.get('percent')
  if isinstance(percent,(int,float)) and math.isfinite(percent):
   start,end=self.bounds.get(self.phase,(self.last,self.last))
   self.last=max(self.last,min(99,start+(end-start)*max(0,min(100,percent))/100))
  values.update(percent=self.last,estimated=True)
  return values
 def file_percent(self,kind,value):
  self.completed.add((kind,value));total=sum(self.files.values())
  return 100*sum(weight for key,weight in self.files.items() if key in self.completed)/total if total else 100

def stream_process(command,env,emit,kind=None,duration=0,progress_range=(0,100)):
 """Remap child progress before it reaches the Mac, including CR progress bars."""
 with subprocess.Popen(command,env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,bufsize=1) as process:
  pending=''
  def line(text):
   if text.startswith('GPL_EVENT '):
    try:
     value=json.loads(text[10:])
     if value.get('type')=='progress':value.pop('type');emit(**value);return
    except (ValueError,AttributeError,TypeError):pass
    print('  '+text,flush=True);return
   print(text,flush=True)
   value=output_progress(text,kind,duration)
   if value is not None:
    fraction=(value-20)/35 if kind=='separate' else (value-75)/17
    start,end=progress_range
    emit(stage='separate',percent=start+(end-start)*max(0,min(1,fraction)),message='Separating vocals…' if kind=='separate' else 'Recognizing sung words…')
  try:
   while True:
    char=process.stdout.read(1)
    if not char:break
    if char in '\r\n':
     if pending:line(pending);pending=''
    else:pending+=char
   if pending:line(pending)
   if process.wait():raise subprocess.CalledProcessError(process.returncode,command)
  finally:
   if process.poll() is None:process.terminate();process.wait()
