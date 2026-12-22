#!/usr/bin/env python3
"""Song Studio processing bridge. Request, including password, arrives on stdin."""
import base64,errno,fcntl,hashlib,importlib.util,json,os,pty,re,select,shlex,shutil,signal,subprocess,sys,tempfile,termios,time,unicodedata,uuid
from pathlib import Path
sys.dont_write_bytecode=True
HERE=Path(__file__).resolve().parent
if str(HERE) not in sys.path:sys.path.insert(0,str(HERE))
from riff_images import prepare_riff_file
UPLOAD=False;UPLOAD_LAST=0.;UPLOAD_AUTO=False;EDIT_PROGRESS=None

def event(kind,**values):
 global UPLOAD_LAST
 if UPLOAD and kind=='progress':
  ranges={'connect':(0,2),'download':(2,18),'separate':(18,65),'send':(65,72),'import':(72,76),'lyrics':(76,92),'analyze':(92,98),'sync':(98,99)}
  start,end=ranges.get(values.get('stage'),(UPLOAD_LAST,UPLOAD_LAST))
  value=float(values.get('percent',0))
  percent=value if values.pop('overall',False) else start+(end-start)*max(0,min(100,value))/100
  UPLOAD_LAST=max(UPLOAD_LAST,min(99,percent));values.update(percent=UPLOAD_LAST,estimated=True)
 if EDIT_PROGRESS is not None and kind=='progress':values=EDIT_PROGRESS.values(values)
 print('GPL_EVENT '+json.dumps({'type':kind,**values}),flush=True)
def stage(name,message):event('progress',stage=name,message=message)

def edit_step(phase,percent,message,stage_name='send'):
 if EDIT_PROGRESS is None:return
 EDIT_PROGRESS.phase=phase;event('progress',stage=stage_name,percent=percent,message=message)

def edit_file_done(kind,value,message):
 if EDIT_PROGRESS is not None:edit_step('files',EDIT_PROGRESS.file_percent(kind,value),message)

def run_processing(command,env,kind=None,duration=0,progress_range=(0,100)):
 if EDIT_PROGRESS is None:return subprocess.run(command,env=env,check=True)
 from edit_progress import stream_process
 return stream_process(command,env,lambda **values:event('progress',**values),kind,duration,progress_range)

def run_upload_process(command,env,check=True,kind='separate',duration=0,begin=18,end=None):
 """Forward carriage-return progress from Demucs/Whisper as overall estimates."""
 end=end if end is not None else 55 if UPLOAD_AUTO else 65
 with subprocess.Popen(command,env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,bufsize=1) as process:
  pending=''
  while True:
   char=process.stdout.read(1)
   if not char:break
   if char not in '\r\n':pending+=char;continue
   if not pending:continue
   print(pending,flush=True);fraction=None
   if kind=='separate':
    match=re.search(r'(\d+(?:\.\d+)?)%\|',pending)
    if match:fraction=float(match[1])/100
   elif duration>0:
    match=re.search(r'-->\s*(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)',pending)
    if match:fraction=(int(match[1] or 0)*3600+int(match[2])*60+float(match[3]))/duration
   if fraction is not None:event('progress',stage='separate',percent=begin+(end-begin)*min(1,max(0,fraction)),overall=True,message='Creating backing…' if kind=='separate' else 'Recognizing words for the Auto PDF…')
   pending=''
  if pending:print(pending,flush=True)
  if process.wait() and check:raise subprocess.CalledProcessError(process.returncode,command)
def prepare_pdf_sync(connection,sid):
 stage('sync','Syncing the PDF on the Pi…')
 saved=connection.remote({'action':'sync-pdf','songId':sid})
 if saved.get('kept'):return 'Kept your saved PDF sync matches.'
 if not saved.get('saved'):raise ValueError('PDF sync was not saved on the Pi.')
 message='Auto PDF prepared and saved on the Pi.'
 if saved.get('toCheck'):message+=' '+str(saved['toCheck'])+' sections need review in Sync PDF.'
 return message

def lyric_environment(tools,python,environment):
 env=environment.copy()
 deps=tools/'lyric-libraries';marker=deps/'.ready-v1'
 if not marker.exists():
  stage('lyrics','Preparing local lyric tools. First use downloads speech models…')
  subprocess.run([str(python),'-m','pip','install','--target',str(deps),'--upgrade','--no-deps','pypdf','openai-whisper','tiktoken','numba==0.61.2','llvmlite==0.44.0','more-itertools','regex','requests','charset-normalizer','idna','urllib3','certifi'],env=env,check=True)
  marker.write_text('ready')
 env['PYTHONPATH']=str(deps)
 return env

def create_auto_pdf(connection,title,original,vocals,job,tools,python,environment,capo=0,supplied_text="",draft=None,render_title=None):
 """Finish the draft before publishing any library files. Failure keeps the Pi unchanged."""
 event('progress',stage='separate',percent=55,overall=True,message='Preparing an Auto PDF: analyzing the recording on the Pi…' if draft is None else 'Preparing the Auto PDF from saved chords…')
 job.mkdir(exist_ok=True)
 if draft is None:
  remote_job=uuid.uuid4().hex
  connection.send_audio_draft(original,remote_job)
  draft=connection.remote({'action':'auto-analysis','job':remote_job,'capo':capo})
 if draft.get('audioSha256')!=hashlib.sha256(original.read_bytes()).hexdigest():raise ValueError('Auto PDF analysis does not match this recording.')
 (job/'audio-draft.json').write_text(json.dumps(draft))
 env=lyric_environment(tools,python,environment)
 deps=tools/'auto-pdf-libraries';marker=deps/'.ready-v1'
 if not marker.exists():
  stage('separate','Preparing the Auto PDF tools for first use…')
  subprocess.run([str(python),'-m','pip','install','--target',str(deps),'--upgrade','pymupdf==1.26.6'],env=env,check=True)
  marker.write_text('ready')
 env['PYTHONPATH']=str(deps)+os.pathsep+env.get('PYTHONPATH','')
 from supplied_lyrics import stage as stage_supplied,transcript
 supplied=stage_supplied(job,supplied_text)
 event('progress',stage='separate',percent=58,overall=True,message='Aligning your supplied lyrics to the recording…' if supplied else 'Preparing an Auto PDF: recognizing the sung words on this Mac…')
 if supplied:
  env=hebrew_environment(tools,python,env,supplied_text)
  env['TORCH_HOME']=str(tools/'vocal-models');env['NUMBA_CACHE_DIR']=str(tools/'vocal-models/numba-cache')
  if not (job/'vocals/alignment.json').exists():run_processing([str(python),str(HERE/'lyric_ctc.py'),str(vocals),str(job/'lyrics.txt'),str(job/'vocals')],env)
  result=transcript(json.loads((job/'vocals/alignment.json').read_text()),json.loads((job/'supplied-lines.json').read_text()))
  (job/'supplied-transcript.json').write_text(json.dumps(result,ensure_ascii=False))
 else:
  if not (job/'whisper.json').exists():recognize_auto_pdf(vocals,tools,job,python,env,draft['duration'])
 event('progress',stage='separate',percent=84 if EDIT_PROGRESS is not None else 64,overall=True,message='Laying out the Auto PDF; lyrics and chords remain an editable draft…')
 output=job/(title+'.pdf')
 run_processing([str(python),str(HERE/'auto_pdf.py'),'--job',str(job),'--title',render_title or title,'--output',str(output)],env)
 if not output.is_file() or output.stat().st_size>20*1024*1024:raise ValueError('Could not create an Auto PDF under 20 MB. Add a supplied PDF instead.')
 return output

def hebrew_environment(tools,python,environment,text):
 from lyric_language import language
 env=environment.copy()
 if language(text)=='he':
  deps=tools/'hebrew-lyric-libraries';marker=deps/'.ready-v1'
  if not marker.exists():
   subprocess.run([str(python),'-m','pip','install','--target',str(deps),'--upgrade','transformers==4.46.3','numpy<2','pymupdf==1.26.6'],env=env,check=True);marker.write_text('ready')
  env['PYTHONPATH']=str(deps)+os.pathsep+env.get('PYTHONPATH','')
 return env

def recognize_auto_pdf(vocals,tools,job,python,env,duration):
 code="import torch,whisper,json,sys; torch.set_num_threads(3); model=whisper.load_model('small',device='cpu',download_root=sys.argv[2]); result=model.transcribe(sys.argv[1],fp16=False,word_timestamps=True,temperature=0,condition_on_previous_text=False,verbose=True); open(sys.argv[3],'w').write(json.dumps(result))"
 command=[str(python),'-u','-c',code,str(vocals),str(tools/'vocal-models/whisper'),str(job/'whisper.json')]
 if EDIT_PROGRESS is not None:run_processing(command,env,kind='recognize',duration=duration,progress_range=(58,80))
 else:run_upload_process(command,env=env,kind='recognize',duration=duration,begin=58,end=64)

def save_generated_lyrics(connection,sid,job,audio_hash=None,expected_updated=None):
 from supplied_lyrics import recognized_text
 text=recognized_text(job)
 if not text:return None
 if audio_hash is None:
  for name in ['context.json','audio-draft.json']:
   if (job/name).exists():audio_hash=json.loads((job/name).read_text()).get('audioSha256');break
 if not audio_hash:raise ValueError('Generated lyrics have no recording identity; the draft was kept on this Mac.')
 request={'action':'supplied-lyrics-save','songId':sid,'text':text,'onlyIfEmpty':True,'audioSha256':audio_hash}
 if expected_updated is not None:request['expectedUpdated']=expected_updated
 saved=connection.remote(request)
 (job/'generated-lyrics.txt').write_text(text,encoding='utf-8')
 song=saved.get('song',{});event('song',song=song)
 event('lyrics-source',songId=sid,title=song.get('title',''),text=saved.get('text',text))
 return saved

def prepare_upload_lyrics(connection,sid,original,vocals,job,tools,python,environment,supplied_text=""):
 from lyric_result import read_result
 stage('lyrics','Preparing lyric hints on this Mac using the separated vocals…')
 env=lyric_environment(tools,python,environment)
 context=connection.remote({'action':'lyrics-context','songId':sid})
 if hashlib.sha256(original.read_bytes()).hexdigest().lower()!=context['audioSha256'].lower():raise ValueError('The recording on the Pi changed; prepare lyric hints again from Edit.')
 from supplied_lyrics import stage as stage_supplied
 job.mkdir();stage_supplied(job,supplied_text);(job/'context.json').write_text(json.dumps(context));(job/'source.mp3').symlink_to(original.resolve())
 code='import urllib.request,sys,shutil; shutil.copyfileobj(urllib.request.urlopen('+repr('http://127.0.0.1:5080/api/song-library/'+sid+'/pdf')+'),sys.stdout.buffer)'
 with (job/'source.pdf').open('wb') as destination:subprocess.run(['/usr/bin/ssh','-S',connection.socket,connection.target,'python3 -c '+shlex.quote(code)],stdout=destination,check=True)
 cached=job/'separated/htdemucs/source/vocals.wav';cached.parent.mkdir(parents=True);cached.symlink_to(vocals.resolve());(job/'vocal-source.sha256').write_text(context['audioSha256'].lower())
 with subprocess.Popen([str(python),str(HERE/'lyric_hints.py'),'--job',str(job),'--models',str(tools/'vocal-models')],env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,bufsize=1) as process:
  for line in process.stdout:
   if line.startswith('GPL_EVENT '):
    try:
     value=json.loads(line[10:]);value['stage']='lyrics';event(value.pop('type','progress'),**value);continue
    except ValueError:pass
   print(line,end='',flush=True)
  if process.wait():
   save_generated_lyrics(connection,sid,job,context['audioSha256'])
   raise ValueError('Lyric preparation failed. Existing hints were kept; see processing details.')
 save_generated_lyrics(connection,sid,job,context['audioSha256'])
 document,message=read_result(job)
 if document is None:return message
 saved=connection.remote({'action':'lyrics-save','songId':sid,'document':document})
 return saved.get('message','Lyric hints saved on the Pi.')

def finish_lyrics(connection,job,sid,complete=True):
 from lyric_result import read_result
 save_generated_lyrics(connection,sid,job)
 document,message=read_result(job)
 if document is None:
  if complete:event('complete',message=message,warnings=['Existing lyric hints and chord edits were kept.'])
  return message
 event('progress',stage='send',percent=98,estimated=True,message='Saving lyric hints on the Pi…')
 result=connection.remote({'action':'lyrics-save','songId':sid,'document':document})
 event('song',song=result['song'])
 if complete:event('complete',message=result['message'])
 return result['message']

def process_edit_options(connection,config):
 prepare=config.get('prepareEditLyrics',False);generate=config.get('generateAutoPdf',False)
 if not (prepare or generate):return '',None,[]
 sid=config['songId']
 edit_step('lyrics' if prepare else 'auto',0,'Checking the selected lyric/PDF options…','lyrics')
 context=connection.remote({'action':'edit-auto-context','songId':sid}) if generate else None
 hint_context=None;warnings=[]
 if prepare:
  try:hint_context=connection.remote({'action':'lyrics-context','songId':sid})
  except Exception as error:
   if not generate:raise
   warnings.append('Lyric hints could not be prepared; existing hints were kept. '+str(error)[:300]);prepare=False
 tools=Path(os.environ.get('GPL_TOOLS_DIR',str(Path.home()/'Documents/Codex/GuitarPracticeLabTools')));tools.mkdir(parents=True,exist_ok=True)
 env=os.environ.copy();env.pop('PYTHONPATH',None);env['TORCH_HOME']=str(tools/'vocal-models');env['OMP_NUM_THREADS']='3'
 if Path('/etc/ssl/cert.pem').exists():env['SSL_CERT_FILE']=env['REQUESTS_CA_BUNDLE']='/etc/ssl/cert.pem'
 edit_step('lyrics' if prepare else 'auto',8,'Preparing local lyric/PDF tools…','lyrics')
 stage('lyrics','Preparing the selected lyric/PDF options on this Mac…')
 python=load_helper().prepare_runtime(tools,env);env=lyric_environment(tools,python,env)
 messages=[];output=None
 with tempfile.TemporaryDirectory(prefix='glab-edit-lyrics-',dir=tools) as temporary:
  job=Path(temporary)
  text=config.get('suppliedLyrics','') or (context or {}).get('text','')
  from supplied_lyrics import stage as stage_supplied
  stage_supplied(job,text)
  if prepare:(job/'context.json').write_text(json.dumps(hint_context))
  for suffix,name in [('audio','source.mp3')]+([('pdf','source.pdf')] if prepare else []):
   code='import urllib.request,sys,shutil; shutil.copyfileobj(urllib.request.urlopen('+repr('http://127.0.0.1:5080/api/song-library/'+sid+'/'+suffix)+'),sys.stdout.buffer)'
   with (job/name).open('wb') as destination:subprocess.run(['/usr/bin/ssh','-S',connection.socket,connection.target,'python3 -c '+shlex.quote(code)],stdout=destination,check=True)
  edit_step('lyrics' if prepare else 'auto',18,'Recording and PDF loaded from the Pi.','download')
  original=job/'source.mp3';actual=hashlib.sha256(original.read_bytes()).hexdigest()
  for saved in [context,hint_context]:
   if saved and actual!=saved['audioSha256'].lower():raise ValueError('The recording changed. Notes and lyrics were saved; refresh before preparing them again.')
  if prepare:
   try:
    run_processing([str(python),str(HERE/'lyric_hints.py'),'--job',str(job),'--models',str(tools/'vocal-models')],env)
    messages.append(finish_lyrics(connection,job,sid,complete=False))
   except Exception as error:
    save_generated_lyrics(connection,sid,job,actual)
    if not generate:raise
    warnings.append('Lyric hints could not be prepared; existing hints were kept. '+str(error)[:300])
  if prepare:edit_step('lyrics',100,'Lyric hint preparation finished.','lyrics')
  if generate:
   edit_step('auto',0,'Preparing the Auto PDF…','separate')
   # Hints may have just updated the song revision. Use the latest snapshot.
   context=connection.remote({'action':'edit-auto-context','songId':sid});song=context['song']
   if context['audioSha256'].lower()!=actual:raise ValueError('The recording changed; the saved song was kept.')
   vocals=job/'separated/htdemucs/source/vocals.wav'
   if not vocals.exists():
    stage('separate','Separating vocals for the Auto PDF…')
    run_processing([str(python),'-m','demucs','--two-stems','vocals','-n','htdemucs','-d','cpu','--shifts','1','--segment','7','--overlap','0.25','-j','1','--out',str(job/'separated'),str(original)],env,kind='separate',progress_range=(18,50))
   draft={'analysis':song['chordAnalysis'],'duration':song['duration'],'audioSha256':actual}
   document=create_auto_pdf(connection,'Auto PDF',original,vocals,job,tools,python,env,supplied_text=text,draft=draft,render_title=song['title'])
   saved=save_generated_lyrics(connection,sid,job,actual,song['updated'])
   if saved:song=saved['song']
   destination=tools/'exports'/('auto-pdf-'+sid);destination.mkdir(parents=True,exist_ok=True)
   output=destination/'Auto PDF.pdf';shutil.copyfile(document,output)
   edit_step('auto',92,'Saving the generated Auto PDF to the Pi…')
   result=connection.remote({'action':'edit-auto-save','songId':sid,'expectedUpdated':song['updated'],'data':base64.b64encode(document.read_bytes()).decode()})
   event('song',song=result['song']);messages.append(result['message']);edit_step('auto',100,'Auto PDF saved on the Pi.')
 return ' '.join(messages),str(output.parent) if output else None,warnings

def load_helper():
 path=HERE/'make-backing.py'
 if not path.exists():path=HERE.parent/'mac-backing/make-backing.py'
 spec=importlib.util.spec_from_file_location('backing_helper',path);helper=importlib.util.module_from_spec(spec);spec.loader.exec_module(helper);return helper

def validate_riff_files(files,required=False):
 if not isinstance(files,list) or len(files)>40 or required and not files:raise ValueError('Choose 1–40 riff PDF or image parts.')
 for value in files:
  if not isinstance(value,str):raise ValueError('Choose valid riff PDF or image files.')
  file=Path(value)
  if not file.is_file() or file.suffix.lower() not in ('.pdf','.jpg','.jpeg','.png') or file.stat().st_size>20*1024*1024:raise ValueError('Choose riff PDFs, JPGs or PNGs up to 20 MB each.')
  with file.open('rb') as source:
   header=source.read(8)
   valid=header.startswith(b'%PDF-') if file.suffix.lower()=='.pdf' else header.startswith(b'\x89PNG\r\n\x1a\n') if file.suffix.lower()=='.png' else header.startswith(b'\xff\xd8\xff')
   if not valid:raise ValueError('Choose valid riff PDF, JPG or PNG files.')

def validate_riff_texts(values):
 if not isinstance(values,list) or len(values)>40:raise ValueError('Add up to 40 text riff parts.')
 for value in values:
  if not isinstance(value,dict) or not isinstance(value.get('id'),str) or not isinstance(value.get('name'),str) or not value['name'].strip() or len(value['name'])>120 or not isinstance(value.get('text'),str) or not value['text'].strip() or len(value['text'])>50000:raise ValueError('Enter a riff name and up to 50,000 characters of guitar tab.')

def save_riff_changes(connection,sid,files,removals=(),texts=()):
 warnings=[]
 for rid in dict.fromkeys(removals):
  stage('send','Removing the selected riff…')
  result=connection.remote({'action':'riff-delete','songId':sid,'riffId':rid})
  event('song',song=result['song'],riffRemoved=rid);edit_file_done('riff-remove',rid,'Riff removal saved.')
 pending=list(dict.fromkeys(files))
 for index,file in enumerate(pending):
  stage('send','Saving riff '+str(index+1)+' of '+str(len(pending))+' and converting its notes to editable tab…')
  if Path(file).suffix.lower()!='.pdf':stage('send','Reading tab numbers from '+Path(file).name+' on this Mac…')
  prepared,info=prepare_riff_file(file)
  result=connection.remote({'action':'riff','songId':sid,'name':Path(file).stem+'.pdf','data':base64.b64encode(prepared.read_bytes()).decode()})
  if info and not info.get('recognizedFrets'):warnings.append(Path(file).name+': no readable tab found. The image is saved; add notes or paste tab manually.')
  event('song',song=result['song'],riffUploaded=file);edit_file_done('riff',file,'Riff saved: '+Path(file).name)

 for value in texts:
  stage('send','Saving text riff '+value['name']+'…')
  result=connection.remote({'action':'riff-text','songId':sid,'name':value['name'],'text':value['text'],**({k:value[k] for k in ('riffId','revision')} if value.get('riffId') else {})})
  event('song',song=result['song'],riffTextUploaded=value['id']);edit_file_done('riff-text',value['id'],'Text riff saved: '+value['name'])
 return warnings

def validate(config):
 from_remote=importlib.util.spec_from_file_location('remote_song_import',HERE/'remote_import.py');module=importlib.util.module_from_spec(from_remote);from_remote.loader.exec_module(module)
 target=config.get('target','ofiras@glab.local').strip()
 if not re.fullmatch(r'[A-Za-z0-9_.-]+@[A-Za-z0-9][A-Za-z0-9.-]*',target):raise ValueError('Enter the Pi login as username@hostname, for example ofiras@glab.local.')
 from supplied_lyrics import clean
 config['suppliedLyrics']=clean(config.get('suppliedLyrics',''))
 config['target']=target
 if config.get('action') in ('test','list','backup','restore','tunnel','update-app','update-status'):return config
 if config.get('action')=='delete-song':
  if not re.fullmatch(r'[a-fA-F0-9-]{32,36}',str(config.get('songId',''))) or not config.get('expectedUpdated'):raise ValueError('Refresh and select a song before deleting it.')
  return config
 if config.get('action')=='song-pdf':
  if not re.fullmatch(r'[a-fA-F0-9-]{32,36}',str(config.get('songId',''))) or config.get('pdfVariant') not in ('main','simple') or not config.get('expectedUpdated'):raise ValueError('Refresh and select a song before uploading its PDF.')
  pdf=Path(config.get('editPdf',''))
  if not pdf.is_file() or pdf.suffix.lower()!='.pdf' or pdf.stat().st_size>20*1024*1024:raise ValueError('Choose a PDF up to 20 MB.')
  with pdf.open('rb') as stream:
   if stream.read(5)!=b'%PDF-':raise ValueError('Choose a valid PDF file.')
  return config
 if config.get('action')=='lyrics':
  if not re.fullmatch(r'[a-fA-F0-9-]{32,36}',str(config.get('songId',''))):raise ValueError('Select a song from the Pi library.')
  return config
 if config.get('action') in ('riff-edit','riff-delete'):
  if not re.fullmatch(r'[a-fA-F0-9-]{32,36}',str(config.get('songId',''))):raise ValueError('Select a song from the Pi library.')
  if config['action']=='riff-delete':
   if not re.fullmatch(r'[a-fA-F0-9-]{32,36}',str(config.get('riffId',''))):raise ValueError('Choose a riff to remove.')
  else:
   validate_riff_files(config.get('riffPdfs',[]),required=not bool(config.get('riffTexts')))
   validate_riff_texts(config.get('riffTexts',[]))
  return config
 if config.get('action')=='edit':
  if 'title' in config and (not isinstance(config['title'],str) or not config['title'].strip() or len(config['title'].strip())>160 or any(ord(c)<32 for c in config['title'])):raise ValueError('Enter a song title of 1–160 characters.')
  validate_riff_files(config.get('riffPdfs',[]))
  validate_riff_texts(config.get('riffTexts',[]))
  riff_removals=config.get('removeRiffs',[])
  if not isinstance(riff_removals,list) or len(riff_removals)>40 or any(not isinstance(rid,str) or not re.fullmatch(r'[a-fA-F0-9-]{32,36}',rid) for rid in riff_removals):raise ValueError('Invalid riff removal list.')
  if not re.fullmatch(r'[a-fA-F0-9-]{32,36}',str(config.get('songId',''))):raise ValueError('Select a song from the Pi library.')
  if not isinstance(config.get('notes',''),str) or len(config.get('notes',''))>10000:raise ValueError('Notes are limited to 10,000 characters.')
  if len(config.get('lessonUrl',''))>2048:raise ValueError('Lesson link is too long.')
  removals=config.get('removeImages',[])
  if not isinstance(removals,list) or len(removals)>30 or any(not isinstance(value,str) or not re.fullmatch(r'[a-fA-F0-9-]{32,36}',value) for value in removals):raise ValueError('Invalid image removal list.')
  images=config.get('images',[])
  if not isinstance(images,list) or len(images)>30:raise ValueError('Choose up to 30 images.')
  for image in images:
   file=Path(image)
   if not file.is_file() or file.suffix.lower() not in ('.png','.jpg','.jpeg','.heic','.webp') or file.stat().st_size>30*1024*1024:raise ValueError('Choose PNG, JPEG, HEIC or WebP files up to 30 MB each.')
  return config
 config['name']=module.safe_name(unicodedata.normalize('NFC',config.get('name','')))
 for key,label in [('pdf','main'),('simplePdf','simple')]:
  if not config.get(key):continue
  pdf=Path(config.get(key,'')).expanduser()
  if not pdf.is_file() or pdf.suffix.lower()!='.pdf' or pdf.stat().st_size>20*1024*1024:raise ValueError('Choose a '+label+' PDF no larger than 20 MB.')
  with pdf.open('rb') as stream:
   if stream.read(5)!=b'%PDF-':raise ValueError('The selected '+label+' file is not a PDF.')
  config[key]=str(pdf.resolve())
 if config.get('simplePdf') and config.get('simplePdf')==config.get('pdf'):raise ValueError('Choose a different PDF for the simple version.')
 if config.get('simplePdf') and not config.get('pdf'):raise ValueError('Add a main PDF before adding a simple PDF.')
 config['url']=load_helper().is_youtube(config.get('url',''))
 if not config['url']:raise ValueError('Enter a YouTube or YouTube Music URL.')
 capo=config.get('capo',0)
 if not isinstance(capo,int) or isinstance(capo,bool) or not -12<=capo<=12:raise ValueError('Capo / tuning shift must be from −12 to +12 semitones.')
 return config

def terminal_auth(command,password,env=None,timeout=45,on_line=None):
 """Give OpenSSH a private controlling terminal, as in the working Terminal helper."""
 master,slave=pty.openpty();attributes=termios.tcgetattr(slave);attributes[3]&=~termios.ECHO;termios.tcsetattr(slave,termios.TCSANOW,attributes)
 def child_terminal():
  os.setsid();fcntl.ioctl(slave,termios.TIOCSCTTY,0)
 process=None;output=bytearray();pending='';answered=0;deadline=time.monotonic()+timeout;line_buffer=bytearray()
 def forward(data,final=False):
  if on_line is None:return
  line_buffer.extend(data)
  while b'\n' in line_buffer:
   raw,_,remaining=line_buffer.partition(b'\n');line_buffer[:]=remaining
   text=raw.decode('utf-8','replace').rstrip('\r');on_line(text.replace(password,'[hidden]') if password else text)
  if final and line_buffer:
   text=line_buffer.decode('utf-8','replace').rstrip('\r');on_line(text.replace(password,'[hidden]') if password else text);line_buffer.clear()
 try:
  process=subprocess.Popen(command,stdin=slave,stdout=slave,stderr=slave,env=env,preexec_fn=child_terminal,close_fds=True);os.close(slave);slave=-1
  while True:
   if time.monotonic()>deadline:raise ValueError('SSH connection timed out. Check the Pi address and network.')
   readable,_,_=select.select([master],[],[],.15)
   if readable:
    try:data=os.read(master,4096)
    except OSError as error:
     if error.errno==errno.EIO:data=b''
     else:raise
    if data:
     output.extend(data);forward(data);pending=(pending+data.decode('utf-8','replace'))[-8192:]
     if re.search(r'(?:password|passphrase)[^:\r\n]{0,160}:\s*$',pending,re.I):
      if not password:raise ValueError('Enter the Pi password in the app, or use a working SSH key.')
      if answered:raise ValueError('The Pi rejected the password. Check the login and the password entered in the app.')
      os.write(master,password.encode('utf-8')+b'\n');answered+=1;pending=''
    elif process.poll() is not None:break
   if process.poll() is not None:
    # Drain any final SSH error without ever logging terminal input.
    while select.select([master],[],[],0)[0]:
     try:data=os.read(master,4096)
     except OSError:break
     if not data:break
     output.extend(data);forward(data)
    break
  forward(b'',final=True)
  text=bytes(output).decode('utf-8','replace')
  if password:text=text.replace(password,'[hidden]')
  return process.wait(),text,answered
 finally:
  if process is not None and process.poll() is None:
   try:os.killpg(process.pid,signal.SIGTERM)
   except ProcessLookupError:pass
   process.wait(timeout=5)
  if slave!=-1:os.close(slave)
  os.close(master)

class SSH:
 def __init__(self,target,password):
  self.target=target;self.password=password;self.temporary=tempfile.TemporaryDirectory(prefix='glab-ssh-');self.folder=Path(self.temporary.name);self.folder.chmod(0o700);self.socket=str(self.folder/'control')
 def connect(self):
  if subprocess.run(['/usr/bin/ssh','-S',self.socket,'-O','check',self.target],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode==0:return
  command=['/usr/bin/ssh','-M','-S',self.socket,'-fN','-o','ControlPersist=600','-o','ConnectTimeout=12','-o','ServerAliveInterval=20','-o','ServerAliveCountMax=3','-o','StrictHostKeyChecking=accept-new','-o','NumberOfPasswordPrompts=1']
  if self.password:command+=['-o','PreferredAuthentications=password,keyboard-interactive','-o','PasswordAuthentication=yes']
  else:command+=['-o','BatchMode=yes']
  command.append(self.target);env=os.environ.copy();env.pop('SSH_ASKPASS',None);env['SSH_ASKPASS_REQUIRE']='never'
  code,text,answered=terminal_auth(command,self.password,env)
  if code:
   if 'Permission denied' in text:
    detail='The Pi rejected the entered password.' if answered else 'SSH login failed. Enter the Pi password, or leave it blank only when an SSH key works.'
    raise ValueError(detail+' Your existing password does not need to be changed. '+text.strip())
   raise ValueError('Could not connect to the Pi. '+text.strip())
 def remote(self,config):
  self.connect();code=(HERE/'remote_import.py').read_text()
  command='python3 -c '+shlex.quote(code)
  process=subprocess.run(['/usr/bin/ssh','-S',self.socket,'-o','ConnectTimeout=12',self.target,command],input=json.dumps(config),stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
  try:result=json.loads(process.stdout)
  except Exception:raise ValueError('The Pi could not run the import helper. '+process.stderr.strip())
  if process.returncode or result.get('error'):raise ValueError(result.get('error') or process.stderr.strip())
  return result
 def send(self,files,job):
  self.connect();directory='GuitarPracticeLab/incoming/'+job
  subprocess.run(['/usr/bin/ssh','-S',self.socket,self.target,'mkdir -p '+directory],check=True)
  for source,name in zip(files,['source.pdf','source-original.mp3','source-backing.mp3','source-simple.pdf']):
   subprocess.run(['/usr/bin/scp','-o','ControlPath='+self.socket,'-o','ConnectTimeout=12',str(source),self.target+':'+directory+'/'+name],check=True)
 def send_audio_draft(self,source,job):
  if not re.fullmatch(r'[a-f0-9]{32}',job):raise ValueError('Invalid Auto PDF job.')
  directory='GuitarPracticeLab/.song-studio-incoming/'+job
  subprocess.run(['/usr/bin/ssh','-S',self.socket,self.target,'mkdir -p '+directory],check=True)
  subprocess.run(['/usr/bin/scp','-o','ControlPath='+self.socket,'-o','ConnectTimeout=12',str(source),self.target+':'+directory+'/auto-original.mp3'],check=True)
 def close(self):
  subprocess.run(['/usr/bin/ssh','-S',self.socket,'-O','exit',self.target],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
  self.password='';self.temporary.cleanup()

def run(config):
 global UPLOAD,UPLOAD_LAST,UPLOAD_AUTO,EDIT_PROGRESS
 EDIT_PROGRESS=None
 UPLOAD=config.get('action')=='create';UPLOAD_LAST=0.;UPLOAD_AUTO=not bool(config.get('pdf'))
 config=validate(config)
 if config.get('action')=='edit':
  from edit_progress import EditProgress
  EDIT_PROGRESS=EditProgress(config)
 if config.get('action')=='update-status':
  from pi_update import check_status
  event('update-status',**check_status(HERE,config.get('appDirectory'),config.get('updateFile')));return
 update_data=None
 if config.get('action')=='update-app':
  from pi_update import choose,payload
  update_data=payload(choose(HERE,config.get('appDirectory'),config.get('updateFile')))
 password=config.pop('password','');connection=SSH(config['target'],password);password=''
 try:
  stage('connect','Connecting to '+config['target']+'…');connection.connect()
  edit_step('connect',100,'Connected to the Pi.','connect')
  if config.get('action')=='update-app':
   from pi_update import install
   install(connection,update_data,event,terminal_auth);return
  def delete_pi(sid,updated):
   return connection.remote({'action':'delete-song','songId':sid,'expectedUpdated':updated})
  if config.get('action')=='delete-song':
   import cloud_sync
   stage('send','Backing up and removing the song from iCloud and the Pi…')
   cloud_sync.remove_everywhere(cloud_sync.ROOT,cloud_sync.remote(connection),delete_pi,config['songId'],expected=config['expectedUpdated'])
   library=connection.remote({'action':'list'});event('library',songs=library['songs'])
   message='Removed from the Pi and iCloud. Other devices update on sync.'
   event('complete',message=message);return
  if config.get('action')=='tunnel':
   forward='127.0.0.1:5081:127.0.0.1:5080'
   result=subprocess.run(['/usr/bin/ssh','-S',connection.socket,'-O','forward','-o','ExitOnForwardFailure=yes','-L',forward,connection.target],stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
   if result.returncode:raise ValueError('Could not open the browser tunnel on port 5081. Close an existing tunnel using that port and reconnect. '+result.stderr.strip())
   event('tunnel-ready',message='Browser ready · http://127.0.0.1:5081/')
   import cloud_sync
   relay=cloud_sync.remote(connection)
   control=Path(tempfile.gettempdir())/('songstudio-sync-'+str(os.getppid()))
   request=control.with_suffix('.request')
   reply=control.with_suffix('.reply')
   def report(message,done=False):
    cloud_sync.atomic(reply,dict(token=token,message=message,done=done))
    if not done:event('cloud',message=message)
   token=''
   next_sync=0
   previous=None
   while True:
    requested=request.read_text() if request.exists() else ''
    if requested!=token or time.monotonic()>=next_sync:
     token=requested
     report('Checking Pi…')
     try:
      count=cloud_sync.sync(cloud_sync.ROOT,relay,delete_pi,report)
      result='iCloud synced'+(' · '+str(count)+' updated' if count else '')
     except Exception as exc:
      result='iCloud retry · '+(str(exc) if isinstance(exc,ValueError) else type(exc).__name__)
     report(result,True)
     event('cloud',message=result)
     previous=result
     next_sync=time.monotonic()+20
    for _ in range(10):
     time.sleep(0.5)
     if request.exists() and request.read_text()!=token:break
    if subprocess.run(['/usr/bin/ssh','-S',connection.socket,'-O','check',connection.target],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode:raise ValueError('Browser tunnel disconnected. Reconnect Song Studio.')
  if config.get('action') in ('backup','restore'):
   code=(HERE/'pi_backup.py').read_text();base=['/usr/bin/ssh','-S',connection.socket,connection.target]
   if config['action']=='backup':
    folder=Path(config.get('backupFolder','')).expanduser();folder.mkdir(parents=True,exist_ok=True)
    destination=folder/('GuitarLab-'+time.strftime('%Y%m%d-%H%M%S')+'-'+uuid.uuid4().hex[:6]+'.tar.gz');partial=destination.with_suffix('.partial')
    stage('send','Backing up Pi data and browser profiles to this Mac…')
    try:
     with partial.open('xb') as output:
      os.chmod(partial,0o600)
      process=subprocess.Popen(base+['python3 -c '+shlex.quote(code)+' backup'],stdout=output,stderr=subprocess.PIPE,text=True)
      errors=[]
      for line in process.stderr:
       if line.startswith('GPL_EVENT '):print(line.rstrip(),flush=True)
       else:errors.append(line);errors=errors[-30:]
      process.stderr.close()
      if process.wait():raise ValueError('Backup failed: '+''.join(errors)[-1500:])
     event('progress',stage='send',percent=90,message='Verifying the backup archive…')
     import tarfile
     with tarfile.open(partial,'r:gz') as archive:
      for member in archive:
       if member.isfile():
        with archive.extractfile(member) as data:
         while data.read(1024*1024):pass
     partial.rename(destination)
    finally:partial.unlink(missing_ok=True)
    event('complete',message='Backup verified and saved on this Mac.',output=str(folder));return
   source=Path(config.get('backupFile','')).expanduser()
   if not source.is_file():raise ValueError('Choose a Guitar Lab backup archive.')
   remote='/tmp/glab-restore-'+uuid.uuid4().hex+'.tar.gz'
   try:
    stage('send','Sending backup to the Pi…')
    subprocess.run(['/usr/bin/scp','-o','ControlPath='+connection.socket,str(source),connection.target+':'+remote],check=True)
    stage('import','Restoring data; keeping a safety copy of replaced files…')
    result=subprocess.run(base+['python3 -c '+shlex.quote(code)+' restore '+shlex.quote(remote)],stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
    if result.returncode:raise ValueError('Restore failed: '+result.stderr[-1500:])
    restored=json.loads(result.stdout)
    event('complete',message='Restored '+str(restored['files'])+' files. Restart the Pi before opening the app. Safety copy: '+restored['safety']);return
   finally:subprocess.run(base+['rm -f '+shlex.quote(remote)],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
  if config.get('action')=='test':
   result=connection.remote({'action':'test'});event('complete',message=result['message']);return
  if config.get('action')=='list':
   result=connection.remote({'action':'list'});event('library',songs=result['songs']);event('complete',message='Song library loaded.');return
  if config.get('action')=='song-pdf':
   stage('send','Uploading the '+config['pdfVariant'].title()+' PDF to the Pi…')
   result=connection.remote({'action':'song-pdf','songId':config['songId'],'pdfVariant':config['pdfVariant'],'expectedUpdated':config['expectedUpdated'],'data':base64.b64encode(Path(config['editPdf']).read_bytes()).decode()})
   event('song',song=result['song']);event('complete',message=result['message']);return
  if config.get('action')=='lyrics':
   sid=str(config.get('songId',''))
   if not re.fullmatch(r'[a-fA-F0-9-]{32,36}',sid):raise ValueError('Select a valid song.')
   if config.get('suppliedLyricsProvided',bool(config.get('suppliedLyrics'))):
    saved=connection.remote({'action':'supplied-lyrics-save','songId':sid,'text':config.get('suppliedLyrics','')});event('song',song=saved['song'])
   event('progress',stage='download',percent=2,estimated=True,message='Reading the song and PDF from the Pi…')
   context=connection.remote({'action':'lyrics-context','songId':sid})
   tools=Path(os.environ.get('GPL_TOOLS_DIR',str(Path.home()/'Documents/Codex/GuitarPracticeLabTools')));tools.mkdir(parents=True,exist_ok=True)
   env=os.environ.copy();env.pop('PYTHONPATH',None);env['TORCH_HOME']=str(tools/'vocal-models');env['OMP_NUM_THREADS']='3'
   if Path('/etc/ssl/cert.pem').exists():env['SSL_CERT_FILE']=env['REQUESTS_CA_BUNDLE']='/etc/ssl/cert.pem'
   event('progress',stage='download',percent=5,estimated=True,message='Preparing local tools; first use may take longer…')
   python=load_helper().prepare_runtime(tools,env)
   env=lyric_environment(tools,python,env)
   with tempfile.TemporaryDirectory(prefix='glab-lyrics-',dir=tools) as temp:
    event('progress',stage='download',percent=12,estimated=True,message='Copying the recording and PDF from the Pi…')
    job=Path(temp);(job/'context.json').write_text(json.dumps(context))
    from supplied_lyrics import stage as stage_supplied
    stage_supplied(job,config.get('suppliedLyrics',''))
    for suffix,name in [('audio','source.mp3'),('pdf','source.pdf')]:
     code='import urllib.request,sys; r=urllib.request.urlopen('+repr('http://127.0.0.1:5080/api/song-library/'+sid+'/'+suffix)+'); import shutil; shutil.copyfileobj(r,sys.stdout.buffer)'
     with (job/name).open('wb') as destination:subprocess.run(['/usr/bin/ssh','-S',connection.socket,connection.target,'python3 -c '+shlex.quote(code)],stdout=destination,check=True)
    stage('separate','Preparing lyric timing hints (English / Hebrew) on this Mac. This can take several minutes…')
    try:subprocess.run([str(python),str(HERE/'lyric_hints.py'),'--job',str(job),'--models',str(tools/'vocal-models')],env=env,check=True)
    except Exception:
     save_generated_lyrics(connection,sid,job,context['audioSha256']);raise
    finish_lyrics(connection,job,sid)
   return
  if config.get('action') in ('riff-edit','riff-delete'):
   if config['action']=='riff-delete':
    result=connection.remote({'action':'riff-delete','songId':config['songId'],'riffId':config['riffId']});event('song',song=result['song'])
   else:
    warnings=save_riff_changes(connection,config['songId'],config.get('riffPdfs',[]),texts=config.get('riffTexts',[]))
   event('complete',message='Riff parts saved on the Pi. Open Song notes → Riffs to review notes and set the A–B segment.',warnings=warnings if config['action']=='riff-edit' else []);return
  if config.get('action')=='edit':
   edit_step('save',0,'Saving the song title, notes and lyrics…')
   result=connection.remote({key:config[key] for key in ('action','songId','title','notes','lessonUrl','expectedUpdated','baseline','suppliedLyrics','suppliedLyricsProvided') if key in config})
   event('song',song=result['song']);edit_step('save',100,'Song details saved on the Pi.')
   if EDIT_PROGRESS is not None and EDIT_PROGRESS.files:edit_step('files',0,'Saving images and riff changes…')
   for image_id in dict.fromkeys(config.get('removeImages',[])):
    stage('send','Removing saved image…')
    result=connection.remote({'action':'image-delete','songId':config['songId'],'imageId':image_id})
    event('song',song=result['song'],removed=image_id);edit_file_done('image-remove',image_id,'Image removal saved.')
   with tempfile.TemporaryDirectory(prefix='song-studio-images-') as temporary:
    for index,image in enumerate(config.get('images',[])):
     stage('send','Uploading image '+str(index+1)+' of '+str(len(config['images']))+'…')
     encoded=Path(temporary)/'image.jpg'
     conversion=subprocess.run(['/usr/bin/sips','-s','format','jpeg','-Z','2400',image,'--out',str(encoded)],stdout=subprocess.PIPE,stderr=subprocess.PIPE)
     if conversion.returncode or not encoded.is_file():raise ValueError('Could not convert '+Path(image).name+'. Notes were saved; choose the remaining images and try again.')
     if encoded.stat().st_size>8*1024*1024:raise ValueError('Converted image exceeds 8 MB. Notes were saved; use a smaller image.')
     result=connection.remote({'action':'image','songId':config['songId'],'name':Path(image).stem+'.jpg','data':base64.b64encode(encoded.read_bytes()).decode()})
     event('song',song=result['song'],uploaded=image);edit_file_done('image',image,'Image saved: '+Path(image).name)
   try:riff_warnings=save_riff_changes(connection,config['songId'],config.get('riffPdfs',[]),config.get('removeRiffs',[]),config.get('riffTexts',[]))
   except Exception as error:raise ValueError('Other song edits were saved, but some riff changes did not finish. The remaining riff parts are still pending. '+str(error)) from error
   try:extra,output,warnings=process_edit_options(connection,config)
   except Exception as error:raise ValueError('Song edits were saved on the Pi, but the selected lyric/PDF option did not finish. '+str(error)) from error
   edit_step('finish',100,'All selected save steps finished.')
   event('complete',message='Saved on the Pi. '+('Riff changes saved. ' if config.get('riffPdfs') or config.get('riffTexts') or config.get('removeRiffs') else '')+extra,output=output or '',warnings=riff_warnings+warnings);return
  check=connection.remote({'action':'check','name':config['name'],'import':config.get('import',True),'pdfHash':hashlib.sha256(Path(config['pdf']).read_bytes()).hexdigest() if config.get('pdf') else '','hasSimple':bool(config.get('simplePdf'))})
  if config.get('action')=='check-upload':event('upload-check',**check);event('complete',message='Song title checked on the Pi.');return
  if (check['existing'] or check.get('libraryExisting')) and not config.get('replace'):raise ValueError('A song or files with this name already exist on the Pi. Choose another name, or enable replacement to keep backups.')
  helper=load_helper()
  if not shutil.which('ffmpeg') or not shutil.which('ffprobe'):raise ValueError('FFmpeg is missing on this Mac. Install FFmpeg before creating backing tracks.')
  tools=Path(os.environ.get('GPL_TOOLS_DIR',str(Path.home()/'Documents/Codex/GuitarPracticeLabTools')));tools.mkdir(parents=True,exist_ok=True)
  env=os.environ.copy();env.pop('PYTHONPATH',None);env['TORCH_HOME']=str(tools/'vocal-models');env['OMP_NUM_THREADS']='4'
  if Path('/etc/ssl/cert.pem').exists():env['SSL_CERT_FILE']=env['REQUESTS_CA_BUNDLE']='/etc/ssl/cert.pem'
  stage('download','Preparing audio tools…');python=helper.prepare_runtime(tools,env)
  output=Path.home()/'Documents/Codex/GuitarPracticeLabAudio';output.mkdir(parents=True,exist_ok=True)
  stage('download','Downloading the original recording from YouTube…');source=helper.download(config['url'],python,output,env)
  info=helper.audio_info(source)
  if source.stat().st_size>100*1024*1024 or not 0<float(info['format']['duration'])<=7200:raise ValueError('Choose an MP3 no larger than 100 MB and no longer than two hours.')
  stage('separate','Removing vocals on this Mac. This can take several minutes…')
  with tempfile.TemporaryDirectory(prefix='song-studio-',dir=tools) as temp:
   temporary=Path(temp);run_upload_process([str(python),'-m','demucs','--two-stems','vocals','-n','htdemucs','-d','cpu','--shifts','1','--segment','7','--overlap','0.25','-j','1','--out',str(temporary),str(source)],env=env,check=True)
   stem=temporary/'htdemucs'/source.stem/'no_vocals.wav'
   if not stem.is_file():raise ValueError('The backing track could not be created.')
   pair=temporary/'pair';pair.mkdir();original,backing=helper.encode_pair(source,stem,pair)
   main_pdf=Path(config['pdf']) if config.get('pdf') else create_auto_pdf(connection,config['name'],original,temporary/'htdemucs'/source.stem/'vocals.wav',temporary/'auto-pdf',tools,python,env,config.get('capo',0),config.get('suppliedLyrics',''))
   folder=output/config['name'];n=2
   while folder.exists():folder=output/(config['name']+' ('+str(n)+')');n+=1
   folder.mkdir();names=[config['name']+'.pdf',config['name']+'-original.mp3',config['name']+'-backing.mp3'];files=[]
   for src,name in zip([main_pdf,original,backing],names):destination=folder/name;shutil.copy2(src,destination);files.append(destination)
   if not config.get('pdf'):
    for extra in ['audio-draft.json','whisper.json','supplied-transcript.json']:
     if (temporary/'auto-pdf'/extra).exists():shutil.copy2(temporary/'auto-pdf'/extra,folder/extra)
    shutil.copy2(main_pdf.with_suffix('.draft.json'),folder/(config['name']+'.draft.json'))
   if config.get('simplePdf'):
    simple=folder/(config['name']+'-simple.pdf');shutil.copy2(config['simplePdf'],simple);files.append(simple)
   if config.get('suppliedLyrics'): (folder/'supplied-lyrics.txt').write_text(config['suppliedLyrics'],encoding='utf-8')
   event('output',path=str(folder));stage('send','Sending the chord sheets, original and backing to the Pi…');job=uuid.uuid4().hex;connection.send(files,job)
   stage('import','Importing the song on the Pi…' if config.get('import',True) else 'Saving the files on the Pi…')
   hashes=[hashlib.sha256(f.read_bytes()).hexdigest() for f in files]
   result=connection.remote({**config,'action':'publish','job':job,'hashes':hashes,'hasSimple':bool(config.get('simplePdf')),'analyze':False})
   warnings=result.get('warnings',[]);message='Imported into the Pi song library. Open Library on the Pi to see it.' if result.get('imported') else 'Files sent to the Pi recordings folder.'
   if result.get('imported'):
    sid=result['songId']
    if not config.get('pdf'):
     try:save_generated_lyrics(connection,sid,temporary/'auto-pdf',hashlib.sha256(original.read_bytes()).hexdigest())
     except Exception as error:warnings.append('Generated lyrics could not be saved for editing: '+str(error))
    if config.get('prepareLyrics',False):
     try:message+=' '+prepare_upload_lyrics(connection,sid,files[1],temporary/'htdemucs'/source.stem/'vocals.wav',temporary/'lyrics',tools,python,env,config.get('suppliedLyrics',''))
     except Exception as error:warnings.append('Lyric hints need attention: '+str(error))
    if config.get('analyze',True):
     stage('analyze','Analyzing chords and rhythm on the Pi…')
     try:
      analyzed=connection.remote({'action':'analyze-upload','songId':sid,'capo':config.get('capo',0),'syncPdf':config.get('syncPdf',False)})
      warnings.extend(analyzed.get('warnings',[]))
      if analyzed.get('pdfSyncPending'):
       try:message+=' '+prepare_pdf_sync(connection,sid)
       except Exception as error:warnings.append('PDF sync needs attention: '+str(error))
     except Exception as error:warnings.append('Chord analysis needs attention: '+str(error))
   event('complete',message=message,warnings=warnings,output=str(folder),imported=result.get('imported',False))
 finally:
  try:connection.close()
  finally:EDIT_PROGRESS=None

if __name__=='__main__':
 try:
  os.setsid()
 except OSError:pass
 signal.signal(signal.SIGTERM,lambda *_:(_ for _ in ()).throw(KeyboardInterrupt()))
 try:run(json.load(sys.stdin))
 except KeyboardInterrupt:event('cancelled',message='Cancelled. Completed Mac files are kept.');sys.exit(130)
 except Exception as e:event('error',message=str(e));sys.exit(1)
