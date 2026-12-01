"""Stage-weighted progress for lyric preparation; percentages are estimates."""
import json,re,subprocess,sys

def progress(percent,message):
 print('GPL_EVENT '+json.dumps({'type':'progress','stage':'separate','percent':percent,'message':message,'estimated':True}),flush=True)

def output_progress(line,kind,duration):
 if kind=='separate' and re.search(r'it/s|s/it|seconds/s|s/seconds',line):
  match=re.search(r'(\d+(?:\.\d+)?)%\|',line)
  if match:return 20+min(100,float(match[1]))*.35
 if kind=='recognize' and duration>0:
  match=re.search(r'-->\s*(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)',line)
  if match:
   seconds=int(match[1] or 0)*3600+int(match[2])*60+float(match[3])
   return 75+min(1,seconds/duration)*17
 return None

def run(command,env,kind=None,duration=0):
 process=subprocess.Popen(command,env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,bufsize=1)
 pending='';last=-1
 try:
  while True:
   char=process.stdout.read(1)
   if not char:break
   if char in '\r\n':
    if pending:
     print(pending,flush=True)
     percent=output_progress(pending,kind,duration)
     if percent is not None and int(percent)>last:
      last=int(percent);progress(last,'Separating vocals…' if kind=='separate' else 'Recognizing sung words…')
     pending=''
   else:pending+=char
  if pending:print(pending,flush=True)
  code=process.wait()
  if code:raise subprocess.CalledProcessError(code,command)
 finally:
  process.stdout.close()
  if process.poll() is None:process.terminate();process.wait()
