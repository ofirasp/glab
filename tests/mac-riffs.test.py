"""Mac bridge handles riff actions independently of Upload form fields."""
import base64,contextlib,importlib.util,io,json,tempfile
from pathlib import Path
from unittest.mock import patch
root=Path(__file__).resolve().parents[1]/'tools/mac-song-studio'
def load(name):
 spec=importlib.util.spec_from_file_location(name,root/(name+'.py'));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
worker=load('worker');remote=load('remote_import');sid='11111111-1111-1111-1111-111111111111';rid='22222222-2222-2222-2222-222222222222'
with tempfile.TemporaryDirectory() as folder:
 pdf=Path(folder)/'Intro.pdf';pdf.write_bytes(b'%PDF-riff-test');config={'action':'riff-edit','songId':sid,'riffPdfs':[str(pdf)],'name':'','pdf':'','url':'','target':'ofiras@glab.local'};assert worker.validate(dict(config))['riffPdfs']==[str(pdf)]
 bad=Path(folder)/'Bad.pdf';bad.write_bytes(b'not PDF');image=Path(folder)/'Riff.jpg';image.write_bytes(b'invalid image')
 for value in ({**config,'riffPdfs':[str(image)]},{**config,'riffPdfs':[str(bad)]},{**config,'songId':'../escape'},{**config,'riffPdfs':[]}):
  try:worker.validate(value);raise AssertionError('accepted invalid riff')
  except ValueError:pass
 calls=[]
 def api(path,method,body,data):
  calls.append((path,method,data));return {'id':sid,'riffs':[{'id':rid,'name':'Intro'}]}
 class SSH:
  def __init__(self,*a):pass
  def connect(self):pass
  def close(self):pass
  def remote(self,c):return remote.execute(c,api=api)
 with patch.object(worker,'SSH',SSH),contextlib.redirect_stdout(io.StringIO()) as result:worker.run(dict(config))
 events=[json.loads(x[10:]) for x in result.getvalue().splitlines() if x.startswith('GPL_EVENT ')]
 assert any(e.get('riffUploaded')==str(pdf) for e in events)
 assert calls[0][0].endswith('/riffs?name=Intro.pdf') and calls[0][2]==pdf.read_bytes()
 with patch.object(worker,'SSH',SSH),contextlib.redirect_stdout(io.StringIO()):worker.run({'action':'riff-delete','songId':sid,'riffId':rid,'target':'ofiras@glab.local','name':''})
 assert calls[-1][:2]==('/'+sid+'/riffs/'+rid,'DELETE')

print('PASS independent riff upload validation, PDF bytes transfer, partial-upload acknowledgement and song-scoped removal')

import urllib.error,urllib.request
from unittest.mock import patch
sent=[]
def response(request,timeout):
 sent.append(request)
 return io.BytesIO(json.dumps({'id':sid,'riffs':[]}).encode())
with patch.object(remote.urllib.request,'urlopen',response):
 remote.execute({'action':'riff','songId':sid,'name':'Intro.pdf','data':base64.b64encode(b'%PDF-test').decode()})
assert sent[0].get_header('Content-type')=='application/octet-stream'
for payload,expected in [(b'{"message":"Use 1-10 pages"}','Use 1-10 pages'),(b'"Specific PDF error"','Specific PDF error'),(b'Too large','Too large'),(b'', 'HTTP 400')]:
 def reject(request,timeout):raise urllib.error.HTTPError(request.full_url,400,'Bad Request',{},io.BytesIO(payload))
 with patch.object(remote.urllib.request,'urlopen',reject):
  try:remote.execute({'action':'riff','songId':sid,'name':'Intro.pdf','data':base64.b64encode(b'%PDF-test').decode()});raise AssertionError('error was hidden')
  except ValueError as error:assert expected in str(error),str(error)
print('PASS binary HTTP content type and JSON/string/plain/empty error messages')

# Riff/analysis changes may advance the song revision without changing edited fields.
saved={'id':sid,'updated':'new','notes':'original','lessonUrl':'https://lesson'};puts=[]
def edit_api(path,method,body,data):
 if method=='GET':return [saved]
 puts.append(body);return dict(saved,**body)
config={'action':'edit','songId':sid,'expectedUpdated':'old','notes':'my edits','lessonUrl':'https://lesson','baseline':{'notes':'original','lessonUrl':'https://lesson'}}
remote.execute(config,api=edit_api);assert puts[-1]['expectedUpdated']=='new'
saved['notes']='changed on Pi';remote.execute(config,api=edit_api);assert puts[-1]['expectedUpdated']=='old'
print('PASS unrelated Pi changes can refresh the revision; real note conflicts retain overwrite protection')

text='e|--13--|\nB|------|\nG|--14--|\nD|0-----|\nA|------|\nE|------|'
payload={'id':'text-draft-1','name':'Pasted intro','text':text}
worker.validate_riff_texts([payload])
seen=[]
def text_api(path,method,body,data):
 assert path=='/'+sid+'/riffs/text' and method=='POST' and data is None
 assert body==dict(name=payload['name'],text=text);seen.append(body)
 return dict(id=sid,riffs=[dict(id=rid,name=payload['name'])])
remote.execute(dict(action='riff-text',songId=sid,name=payload['name'],text=text),api=text_api)
for invalid in [None,[dict(payload,text='')],[dict(payload,name='')],[dict(payload,text='x'*50001)]]:
 try:worker.validate_riff_texts(invalid);raise AssertionError('Invalid text accepted')
 except ValueError:pass
class TextSSH:
 def remote(self,c):return remote.execute(c,api=text_api)
with contextlib.redirect_stdout(io.StringIO()) as log:worker.save_riff_changes(TextSSH(),sid,[],texts=[payload])
events=[json.loads(line[10:]) for line in log.getvalue().splitlines() if line.startswith('GPL_EVENT ')]
assert any(e.get('riffTextUploaded')==payload['id'] for e in events)
print('PASS text-riff validation, JSON transfer, song scoping and per-tab save acknowledgement')

# Editing an existing tab uses its riff ID and revision, not the add route.
def edit_text_api(path,method,body,data):
 assert path=='/'+sid+'/riffs/'+rid+'/text' and method=='PUT'
 assert body==dict(name=payload['name'],text=text,revision=7)
 return dict(id=sid,riffs=[dict(id=rid,name=payload['name'],tabText=text)])
remote.execute(dict(action='riff-text',songId=sid,riffId=rid,revision='7',name=payload['name'],text=text),api=edit_text_api)
class EditTextSSH:
 def remote(self,c):return remote.execute(c,api=edit_text_api)
with contextlib.redirect_stdout(io.StringIO()):worker.save_riff_changes(EditTextSSH(),sid,[],texts=[dict(payload,riffId=rid,revision='7')])
print('PASS existing tab edits retain riff identity and revision protection without creating duplicates')

# Image riffs are converted locally, but retain the original pending-file identity.
with tempfile.TemporaryDirectory() as folder:
 image=Path(folder)/'Solo.JPG';image.write_bytes(b'\xff\xd8\xffimage-fixture')
 png=Path(folder)/'Verse.PNG';png.write_bytes(b'\x89PNG\r\n\x1a\nfixture')
 worker.validate_riff_files([str(image),str(png)])
 prepared=Path(folder)/'recognized.pdf';prepared.write_bytes(b'%PDF-recognized-image')
 sent=[]
 class ImageSSH:
  def remote(self,c):sent.append(c);return {'song':{'id':sid,'riffs':[{'id':rid}]}}
 with patch.object(worker,'prepare_riff_file',return_value=(prepared,{'recognizedFrets':10})),contextlib.redirect_stdout(io.StringIO()) as log:
  assert worker.save_riff_changes(ImageSSH(),sid,[str(image)])==[]
 assert sent[0]['name']=='Solo.pdf' and base64.b64decode(sent[0]['data'])==prepared.read_bytes()
 assert any(json.loads(line[10:]).get('riffUploaded')==str(image) for line in log.getvalue().splitlines() if line.startswith('GPL_EVENT '))
 with patch.object(worker,'prepare_riff_file',return_value=(prepared,{'recognizedFrets':0})),contextlib.redirect_stdout(io.StringIO()):
  warnings=worker.save_riff_changes(ImageSSH(),sid,[str(image)])
 assert len(warnings)==1 and 'no readable tab' in warnings[0]
print('PASS JPG/PNG validation, local image conversion, original-file acknowledgement and explicit unreadable-image warning')
