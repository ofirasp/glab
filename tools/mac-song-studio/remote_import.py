#!/usr/bin/env python3
"""Runs on the Pi over SSH. Receives configuration on stdin, never credentials."""
import hashlib,json,os,re,shutil,sys,urllib.parse,urllib.request,unicodedata
from pathlib import Path

def digest(path):
 with path.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def safe_name(value):
 value=unicodedata.normalize('NFC',value.strip())
 if not value or value in ('.','..') or value.startswith('.') or len(value.encode('utf-8'))>180 or re.search(r'[\x00-\x1f\x7f/\\:<>"|?*]',value):raise ValueError('Choose a song name without slashes or special filename characters.')
 return value

def execute(config,home=None,api=None):
 home=Path(home or Path.home());root=home/'GuitarPracticeLab';recordings=root/'recordings'
 if config.get('action')=='test':return {'connected':True,'message':'Connected to the Pi.','python':sys.version.split()[0]}
 def call(path,method='POST',body=None,data=None):
  if api:return api(path,method,body,data)
  headers={}
  if data is not None:headers['Content-Type']='application/octet-stream'
  if body is not None:data=json.dumps(body).encode();headers['Content-Type']='application/json'
  req=urllib.request.Request('http://127.0.0.1:5080/api/song-library'+path,data=data,headers=headers,method=method)
  try:
   with urllib.request.urlopen(req,timeout=1800) as response:return json.load(response)
  except urllib.error.HTTPError as e:
   raw=e.read(8192).decode('utf-8','replace').strip()
   message=''
   try:
    detail=json.loads(raw)
    if isinstance(detail,dict):message=detail.get('message') or detail.get('detail') or detail.get('title') or ''
    elif isinstance(detail,str):message=detail
   except ValueError:
    if raw and '<html' not in raw.lower() and '<!doctype' not in raw.lower():message=raw[:1000]
   if not message:
    message='The Pi rejected this upload (HTTP '+str(e.code)+'). Check that the latest Pi updater is installed and try a cropped riff part.' if e.code==400 and '/riffs' in path else 'Pi request failed (HTTP '+str(e.code)+').'
   raise ValueError(message) from e

 def analyze_song(song,sid):
  result={'songId':sid,'warnings':[]}
  if isinstance(song.get('chordAnalysis'),dict) and song['chordAnalysis'].get('corrected'):
   result['warnings'].append('Kept the existing manual chord corrections.');result['pdfSyncPending']=config.get('syncPdf',False)
  else:
   try:
    call('/'+sid+'/analyze-chords',body={'shift':config.get('capo',0),'variant':''});result['pdfSyncPending']=config.get('syncPdf',False)
   except Exception as e:result['warnings'].append('Chord analysis: '+str(e))
  if not song.get('rhythm'):
   try:
    estimate=call('/'+sid+'/rhythm/analyze');rhythm=estimate['estimate'];rhythm['meter']=rhythm.get('meter') or '4/4'
    call('/'+sid+'/rhythm',method='PUT',body={'audioVersion':estimate['audioVersion'],'rhythm':rhythm})
   except Exception as e:result['warnings'].append('Rhythm analysis: '+str(e))
  else:result['warnings'].append('Kept the saved rhythm and bar-start settings.')
  return result

 action=config.get('action')
 if action=='list':return {'songs':call('',method='GET')}
 if action=='delete-song':
  sid=str(config.get('songId',''))
  if not re.fullmatch(r'[a-fA-F0-9-]{32,36}',sid) or not config.get('expectedUpdated'):raise ValueError('Refresh and select a song before deleting it.')
  try:result=call('/'+sid+'/all-data?'+urllib.parse.urlencode({'expectedUpdated':config['expectedUpdated']}),method='DELETE')
  except ValueError as error:
   if any(code in str(error) for code in ['HTTP 404','HTTP 405']):raise ValueError('Install the latest Pi updater to remove a song and all its data.') from error
   raise
  if not result.get('allDataDeleted'):raise ValueError('The Pi did not confirm complete song deletion.')
  return result
 if action=='auto-analysis':
  job=str(config.get('job',''))
  if not re.fullmatch(r'[a-f0-9]{32}',job):raise ValueError('Invalid Auto PDF job.')
  incoming=root/'.song-studio-incoming'/job;source=incoming/'auto-original.mp3'
  try:
   if incoming.is_symlink() or source.is_symlink() or not source.is_file() or source.stat().st_size>100*1024*1024:raise ValueError('Invalid Auto PDF recording upload.')
   try:return call('/auto-pdf-analysis?'+urllib.parse.urlencode({'shift':config.get('capo',0)}),data=source.read_bytes())
   except ValueError as error:
    if any(code in str(error) for code in ['HTTP 404','HTTP 405']):raise ValueError('Install the latest Pi updater before creating an Auto PDF.') from error
    raise
  finally:shutil.rmtree(incoming,ignore_errors=True)
 if action=='analyze-upload':
  sid=str(config.get('songId',''))
  if not re.fullmatch(r'[a-fA-F0-9-]{32,36}',sid):raise ValueError('Select a valid song.')
  song=next((s for s in call('',method='GET') if s['id']==sid),None)
  if song is None:raise ValueError('The uploaded song is no longer in the library.')
  return analyze_song(song,sid)
 if action=='sync-pdf':
  sid=str(config.get('songId',''))
  if not re.fullmatch(r'[a-fA-F0-9-]{32,36}',sid):raise ValueError('Select a valid song.')
  try:return call('/'+sid+'/prepare-pdf-sync',body={})
  except ValueError as error:
   if any(code in str(error) for code in ['HTTP 404','HTTP 405']):raise ValueError('Install the latest Pi updater to prepare PDF sync during upload.') from error
   raise
 if action=='supplied-lyrics-save':
  sid=str(config.get('songId',''))
  if not re.fullmatch(r'[a-fA-F0-9-]{32,36}',sid):raise ValueError('Select a valid song.')
  body={'text':config.get('text','')}
  if config.get('onlyIfEmpty') and not call('/'+sid+'/supplied-lyrics',method='GET').get('supportsGeneratedLyrics'):
   raise ValueError('Install the latest Pi updater to save generated lyrics without replacing existing text.')
  for key in ('onlyIfEmpty','audioSha256','expectedUpdated'):
   if key in config:body[key]=config[key]
  try:return call('/'+sid+'/supplied-lyrics',method='PUT',body=body)
  except ValueError as error:
   if 'HTTP 404' in str(error):raise ValueError('Install the latest Pi updater to save supplied lyrics.') from error
   raise
 if action in ('lyrics-context','lyrics-save'):
  sid=str(config.get('songId',''))
  if not re.fullmatch(r'[a-fA-F0-9-]{32,36}',sid):raise ValueError('Select a valid song.')
  if action=='lyrics-context':return call('/'+sid+'/analysis-context',method='GET')
  result=call('/'+sid+'/lyric-hints',method='PUT',body=config['document'])
  result['song']=next(s for s in call('',method='GET') if s['id']==sid)
  return result
 if action in ('edit-auto-context','edit-auto-save'):
  sid=str(config.get('songId',''))
  if not re.fullmatch(r'[a-fA-F0-9-]{32,36}',sid):raise ValueError('Select a valid song.')
  if action=='edit-auto-context':return call('/'+sid+'/edit-auto-pdf',method='GET')
  import base64
  pdf=base64.b64decode(config.get('data',''),validate=True)
  if not pdf.startswith(b'%PDF-') or len(pdf)>20*1024*1024:raise ValueError('Choose an Auto PDF up to 20 MB.')
  return call('/'+sid+'/edit-auto-pdf?'+urllib.parse.urlencode({'expectedUpdated':config.get('expectedUpdated','')}),data=pdf)
 if action=='song-pdf':
  sid=str(config.get('songId',''));variant=config.get('pdfVariant')
  if not re.fullmatch(r'[a-fA-F0-9-]{32,36}',sid) or variant not in ('main','simple') or not config.get('expectedUpdated'):raise ValueError('Refresh and select a song and PDF version.')
  import base64
  pdf=base64.b64decode(config.get('data',''),validate=True)
  if not pdf.startswith(b'%PDF-') or len(pdf)>20*1024*1024:raise ValueError('Choose a PDF up to 20 MB.')
  return call('/'+sid+'/pdf-variant?'+urllib.parse.urlencode({'variant':variant,'expectedUpdated':config['expectedUpdated']}),data=pdf)
 if action=='riff-text':
  sid=str(config.get('songId',''))
  if not re.fullmatch(r'[a-fA-F0-9-]{32,36}',sid):raise ValueError('Select a valid song.')
  rid=str(config.get('riffId',''))
  if rid:
   if not re.fullmatch(r'[a-fA-F0-9-]{32,36}',rid):raise ValueError('Select a valid riff.')
   return {'song':call('/'+sid+'/riffs/'+rid+'/text',method='PUT',body={'name':config.get('name'),'text':config.get('text'),'revision':int(config.get('revision',0))}),'message':'Riff tab updated on the Pi.'}
  return {'song':call('/'+sid+'/riffs/text',body={'name':config.get('name'),'text':config.get('text')}),'message':'Text riff saved on the Pi.'}
 if action in ('riff','riff-delete'):
  sid=str(config.get('songId',''))
  if not re.fullmatch(r'[a-fA-F0-9-]{32,36}',sid):raise ValueError('Select a valid song.')
  if action=='riff-delete':
   rid=str(config.get('riffId',''))
   if not re.fullmatch(r'[a-fA-F0-9-]{32,36}',rid):raise ValueError('Select a valid riff.')
   return {'song':call('/'+sid+'/riffs/'+rid,method='DELETE')}
  import base64
  pdf=base64.b64decode(config.get('data',''),validate=True)
  if not pdf.startswith(b'%PDF-') or len(pdf)>20*1024*1024:raise ValueError('Choose a riff PDF up to 20 MB.')
  return {'song':call('/'+sid+'/riffs?'+urllib.parse.urlencode({'name':str(config.get('name','Riff.pdf'))[:160]}),data=pdf)}
 if action in ('edit','image','image-delete'):
  sid=str(config.get('songId',''))
  if not re.fullmatch(r'[a-fA-F0-9-]{32,36}',sid):raise ValueError('Select a valid song.')
  if action=='image-delete':
   image_id=str(config.get('imageId',''))
   if not re.fullmatch(r'[a-fA-F0-9-]{32,36}',image_id):raise ValueError('Select a valid image.')
   return {'song':call('/'+sid+'/images/'+image_id,method='DELETE')}
  if action=='edit':
   if 'title' in config:
    try:call('/'+sid+'/title',method='GET')
    except ValueError as error:raise ValueError('Install the latest Pi update before saving edits with the song title. Pending edits were kept. '+str(error)) from error
   settings={key:config[key] for key in ('notes','lessonUrl','expectedUpdated') if key in config}
   baseline=config.get('baseline')
   if isinstance(baseline,dict) and all(key in baseline for key in ('notes','lessonUrl')):
    latest=next((s for s in call('',method='GET') if s['id']==sid),None)
    if latest and latest.get('updated') and all((latest.get(key) or '')==(baseline.get(key) or '') for key in ('notes','lessonUrl','title') if key in baseline):
     settings['expectedUpdated']=latest.get('updated')
   song=call('/'+sid,method='PUT',body=settings)
   if 'title' in config:
    try:song=call('/'+sid+'/title',method='PUT',body={'title':config['title'],'expectedUpdated':song.get('updated')})
    except ValueError as error:raise ValueError('Notes were saved, but the title was not changed. Install the latest Pi update and try again. '+str(error)) from error
   if config.get('suppliedLyricsProvided',bool(config.get('suppliedLyrics'))):song=call('/'+sid+'/supplied-lyrics',method='PUT',body={'text':config.get('suppliedLyrics',''),'expectedUpdated':song.get('updated')})['song']
   return {'song':song}
  import base64
  image=base64.b64decode(config.get('data',''),validate=True)
  if len(image)>8*1024*1024:raise ValueError('Images must be no larger than 8 MB.')
  return {'song':call('/'+sid+'/images?'+urllib.parse.urlencode({'name':str(config.get('name','Image'))[:160]}),data=image)}
 name=safe_name(config['name']);names=[name+'.pdf',name+'-original.mp3',name+'-backing.mp3']
 if config.get('hasSimple'):names.append(name+'-simple.pdf')
 key=lambda value:unicodedata.normalize('NFC',str(value).strip()).casefold()
 existing_songs=[];title_matches=[]
 library=root/'song-library'
 if library.is_dir():
  for metadata in library.glob('*/song.json'):
   try:
    saved=json.loads(metadata.read_text());stem=saved.get('pdfStem') or saved.get('title') or ''
    pdf_hash=config.get('pdfHash') or (config.get('hashes') or [''])[0]
    title_match=any(key(value)==key(name) for value in [stem,saved.get('title','')])
    if title_match or (pdf_hash and saved.get('pdfHash','').casefold()==pdf_hash.casefold()):
     existing_songs.append((metadata,saved))
     if title_match:title_matches.append((metadata,saved))
   except (OSError,ValueError):pass
 if len(title_matches)>1:raise ValueError('More than one Pi song has this title. Resolve the duplicate titles before replacing it.')
 candidates=title_matches or existing_songs
 if len(candidates)>1:raise ValueError('This PDF matches more than one Pi song. Choose a unique song title.')
 existing_files={}
 if recordings.is_dir():
  for target in recordings.iterdir():
   for wanted in names:
    if key(target.name)==key(wanted):existing_files.setdefault(wanted,[]).append(target)
 if any(len(matches)>1 for matches in existing_files.values()):raise ValueError('The Pi has duplicate filenames for this title. Resolve them before uploading.')
 if config.get('action')=='check':return {'existing':[p.name for matches in existing_files.values() for p in matches],'libraryExisting':bool(existing_songs),'existingTitles':[saved.get('title',name) for _,saved in existing_songs]}

 job=config['job']
 if not re.fullmatch(r'[a-f0-9]{32}',job):raise ValueError('Invalid transfer job.')
 incoming=root/'incoming'/job;recordings.mkdir(parents=True,exist_ok=True)
 source_names=['source.pdf','source-original.mp3','source-backing.mp3']
 if config.get('hasSimple'):source_names.append('source-simple.pdf')
 sources=[incoming/n for n in source_names]
 hashes=config['hashes']
 if not isinstance(hashes,list) or len(hashes)!=len(sources):raise ValueError('The uploaded file list is incomplete.')
 for source,expected in zip(sources,hashes):
  if not source.is_file() or source.is_symlink() or digest(source)!=expected:raise ValueError('An uploaded file failed verification. Please send it again.')
 if (existing_files or existing_songs) and not config.get('replace'):raise ValueError('This song title or its files already exist on the Pi. Confirm replacement or choose another title.')
 backup=recordings/'.song-studio-backups'/job
 if config.get('import',True) and existing_songs:
  backup.mkdir(parents=True,exist_ok=True)
  for metadata,saved in existing_songs:
   shutil.copy2(metadata,backup/('song-'+metadata.parent.name+'.json'))
   old_pdf=metadata.parent/Path(saved.get('pdfFile','original.pdf')).name
   if old_pdf.is_file():shutil.copy2(old_pdf,backup/('sheet-'+metadata.parent.name+'.pdf'))
 for matches in existing_files.values():
  for target in matches:
   if target.is_symlink():raise ValueError('A target filename is a symbolic link. Choose another title.')
   if not target.is_file():raise ValueError('An upload filename conflicts with a folder on the Pi.')
 for matches in existing_files.values():
  for target in matches:backup.mkdir(parents=True,exist_ok=True);shutil.copy2(target,backup/target.name)
 for source,n in zip(sources,names):
  for old in existing_files.get(n,[]):
   if old.name!=n:old.unlink()
  os.replace(source,recordings/n)
 shutil.rmtree(incoming,ignore_errors=True)
 result={'transferred':True,'imported':False,'files':names,'warnings':[]}
 if not config.get('import',True):return result

 try:
  pdf=recordings/names[0]
  if candidates:
   song=call('/'+str(candidates[0][1]['id'])+'/pdf?'+urllib.parse.urlencode({'name':names[0],'rename':'true','keepCues':'true'}),data=pdf.read_bytes())
  else:song=call('/pdf?'+urllib.parse.urlencode({'name':names[0]}),data=pdf.read_bytes())
  sid=song['id'];had_audio=bool(song.get('hasAudio'));old_audio_version=song.get('audioVersion');original=recordings/names[1]
  # Explicitly attach the chosen original; the Pi validates and attaches its backing.
  song=call('/'+sid+'/audio?'+urllib.parse.urlencode({'name':names[1]}),data=original.read_bytes())
  if not song.get('hasBacking') or old_audio_version==song.get('audioVersion'):
   song=call('/'+sid+'/audio?'+urllib.parse.urlencode({'variant':'backing','name':names[2]}),data=(recordings/names[2]).read_bytes())
  result.update(imported=True,songId=sid)
  if config.get('suppliedLyricsProvided',bool(config.get('suppliedLyrics'))):
   try:song=call('/'+sid+'/supplied-lyrics',method='PUT',body={'text':config.get('suppliedLyrics',''),'expectedUpdated':song.get('updated')})['song']
   except Exception as error:result['warnings'].append('Supplied lyrics were kept on the Mac but could not be saved on the Pi. Install the latest Pi updater and use Edit → Save to Pi. '+str(error))
  if had_audio and old_audio_version!=song.get('audioVersion'):result['warnings'].append('The original recording changed. The Pi reset its old timing/analysis; a metadata backup was kept.')
  if config.get('analyze',True):
   analyzed=analyze_song(song,sid);result['warnings'].extend(analyzed['warnings']);result['pdfSyncPending']=analyzed.get('pdfSyncPending',False)
 except Exception as e:result['warnings'].append('Files were sent, but import needs attention: '+str(e))
 return result

if __name__=='__main__':
 try:print(json.dumps(execute(json.load(sys.stdin))))
 except Exception as e:print(json.dumps({'error':str(e)}));sys.exit(1)
