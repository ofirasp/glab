"""Exercise riff upload/drafts/segment storage in a disposable Pi library."""
import base64,json,os,socket,subprocess,tempfile,time,urllib.request,urllib.error
from pathlib import Path
repo=Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory(prefix='glab-riffs-') as tmp:
 root=Path(tmp);sid='11111111-1111-1111-1111-111111111111';other='22222222-2222-2222-2222-222222222222'
 library=root/'library';tools=root/'tools';tools.mkdir()
 for ident in (sid,other):
  folder=library/ident.replace('-','');folder.mkdir(parents=True)
  (folder/'original.pdf').write_bytes(b'%PDF-main');(folder/'original.mp3').write_bytes(b'audio')
  (folder/'song.json').write_text(json.dumps({'id':ident,'title':'Test','pdfFile':'original.pdf','audioFile':'original.mp3','duration':60,'pages':1,'notes':'Preserve notes','cues':[{'time':3,'page':1,'position':.2}]}))
 width,height=400,160;pixels=bytearray([255])*(width*height)
 for y in range(50,101,10):
  for x in range(20,381):pixels[y*width+x]=0
 for x in (20,200,380):
  for y in range(50,101):pixels[y*width+x]=0
 pgm=b'P5\n400 160\n255\n'+pixels;(root/'tab.pgm').write_bytes(pgm)
 xml='<doc><page width="400" height="160"><word xMin="60" xMax="80" yMin="94" yMax="106">0</word><word xMin="60" xMax="80" yMin="84" yMax="96">2</word></page></doc>'
 for name,code in {'pdfinfo':'print("Pages: 1")','pdftotext':'import sys,pathlib\nprint((\'<doc><page width="400" height="160"/></doc>\' if b"%PDF-bass" in pathlib.Path(sys.argv[-2]).read_bytes() else '+repr(xml)+') if "-bbox-layout" in sys.argv else "Tuning : B E A D G")','pdftoppm':'import sys,pathlib,base64\nassert \"-scale-to\" in sys.argv and \"-cropbox\" in sys.argv and \"-r\" not in sys.argv\np=pathlib.Path(sys.argv[-1]);p.with_suffix(".pgm" if "-gray" in sys.argv else ".png").write_bytes(pathlib.Path('+repr(str(root/'tab.pgm'))+').read_bytes() if "-gray" in sys.argv else base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aG1sAAAAASUVORK5CYII="))'}.items():
  f=tools/name;f.write_text('#!/usr/bin/env python3\n'+code+'\n');f.chmod(0o755)
 with socket.socket() as sock:sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
 env=dict(os.environ,GUITAR_SONG_LIBRARY=str(library),PATH=str(tools)+os.pathsep+os.environ['PATH'])
 with (root/'log').open('w') as log:
  process=subprocess.Popen([os.environ['GPL_TEST_DOTNET'],str(repo/'src/GuitarPracticeLab.Web/bin/Debug/net10.0/GuitarPracticeLab.Web.dll'),'--urls',f'http://127.0.0.1:{port}'],cwd=repo/'src/GuitarPracticeLab.Web',env=env,stdout=log,stderr=log)
  try:
   def call(path='',body=None,method='GET',expected=200,raw=False):
    data=body if isinstance(body,bytes) else json.dumps(body).encode() if body is not None else None
    req=urllib.request.Request(f'http://127.0.0.1:{port}/api/song-library'+path,data=data,method=method,headers={'Content-Type':'application/pdf' if isinstance(body,bytes) else 'application/json'})
    try:r=urllib.request.urlopen(req,timeout=20)
    except urllib.error.HTTPError as e:r=e
    with r:
     contents=r.read();assert r.status==expected,(r.status,contents);return contents if raw else json.loads(contents)
   for _ in range(100):
    try:call();break
    except urllib.error.URLError:time.sleep(.1)
   song=call('/'+sid+'/riffs?name=Intro.pdf',b'%PDF-riff','POST');part=song['riffs'][0];rid=part['id']
   assert len(part['notes'])==2 and any(n['string']==6 and n['fret']==0 for n in part['notes'])
   assert 'E|0' in part['tabText'] and 'A|2' in part['tabText'];assert (library/sid.replace('-','')/part['file'].replace('.pdf','.txt')).read_text()==part['tabText']
   assert part['reviewed'] and part['end']>0 and min(n['beat'] for n in part['notes'])==0
   targets=call('/'+sid+'/riffs/'+rid+'/note-targets');assert len(targets)==2 and all(n['spot']['page']==1 and 0<n['spot']['width']<1 for n in targets);assert next(s for s in call() if s['id']==sid)['riffs'][0]['revision']==part['revision']
   assert call('/'+sid+'/riffs/'+rid+'/pdf',raw=True)==b'%PDF-riff'
   assert call('/'+sid+'/riffs/'+rid+'/page/1',raw=True).startswith(b'\x89PNG')
   call('/'+sid+'/riffs/'+rid+'/page/2',expected=400)
   call('/'+other+'/riffs/'+rid+'/pdf',expected=404)
   edit=dict(part,start=12,end=18,bpm=91,beatsPerBar=4,reviewed=True,notes=[dict(n,beat=n['beat']+2.5) for n in part['notes']])
   saved=call('/'+sid+'/riffs/'+rid,edit,'PUT');assert saved['riffs'][0]['start']==12 and saved['riffs'][0]['end']==18
   assert saved['riffs'][0]['notes']==part['notes']
   call('/'+sid+'/riffs/'+rid,edit,'PUT',409)
   edit=saved['riffs'][0]
   for change in ({'end':11},{'end':61},{'bpm':0},{'notes':[{'beat':0,'string':7,'fret':2,'length':1,'technique':''}]}):call('/'+sid+'/riffs/'+rid,dict(edit,**change),'PUT',400)
   same=call('/'+sid+'/riffs?name=Intro.pdf',b'%PDF-riff','POST');assert len(same['riffs'])==1 and same['riffs'][0]['reviewed']
   call('/'+sid+'/riffs?name=Intro.pdf',b'%PDF-different','POST',409)
   call('/'+sid+'/riffs?name=Bad.pdf',b'not PDF','POST',400)
   current=next(s for s in call() if s['id']==sid)['riffs'][0]
   cleared=call('/'+sid+'/riffs/'+rid,dict(current,notes=[],reviewed=False),'PUT')['riffs'][0]
   repaired=call('/'+sid+'/riffs?name=Intro.pdf',b'%PDF-corrected-image','POST')['riffs'][0]
   assert repaired['id']==rid and len(repaired['notes'])==2 and repaired['revision']==cleared['revision']+1
   assert repaired['start']==12 and repaired['end']==18 and repaired['bpm']==91
   assert call('/'+sid+'/riffs/'+rid+'/pdf',raw=True)==b'%PDF-corrected-image'
   assert (library/sid.replace('-','')/(part['file']+'.original')).read_bytes()==b'%PDF-riff'
   call('/'+sid+'/riffs?name=Intro.pdf',b'%PDF-replace-notes','POST',409)
   cleared=call('/'+sid+'/riffs/'+rid,dict(repaired,notes=[],reviewed=False),'PUT')['riffs'][0]
   extracted=call('/'+sid+'/riffs/'+rid+'/extract',{'revision':cleared['revision']},'POST')['riffs'][0]
   assert len(extracted['notes'])==2 and extracted['draftVersion']==4
   assert extracted['start']==12 and extracted['end']==18
   call('/'+sid+'/riffs/'+rid+'/extract',{'revision':extracted['revision']},'POST',409)
   bass=call('/'+sid+'/riffs?name=Bass.pdf',b'%PDF-bass','POST');basspart=next(r for r in bass['riffs'] if r['name']=='Bass');assert basspart['notes']==[] and 'five-string bass' in basspart['extractionMessage'];call('/'+sid+'/riffs/'+basspart['id'],method='DELETE')
   text="""e|-------13----------12----------10------|
B|---------------------------------------|
G|---14------14--12------12--10------10--|
D|-0-----------0-----------0-------------|
A|---------------------------------------|
E|---------------------------------------|"""
   text_song=call('/'+sid+'/riffs/text',dict(name='Pasted intro',text=text),'POST');tab=next(r for r in text_song['riffs'] if r['name']=='Pasted intro');tid=tab['id']
   assert len(tab['notes'])==12 and tab['notes'][0]['beat']==0 and tab['notes'][0]['string']==4 and tab['notes'][0]['fret']==0
   assert [n['fret'] for n in tab['notes'] if n['string']==1]==[13,12,10]
   assert [n['fret'] for n in tab['notes'] if n['string']==3]==[14,14,12,12,10,10]
   assert all(n['spot']['page']==1 and 0<=n['spot']['x']<1 and 0<=n['spot']['y']<1 for n in tab['notes'])
   assert call('/'+sid+'/riffs/'+tid+'/note-targets')==tab['notes']
   reference=call('/'+sid+'/riffs/'+tid+'/pdf',raw=True);assert reference.startswith(b'%PDF-1.4')
   if os.environ.get('GPL_TEXT_TAB_PREVIEW'):Path(os.environ['GPL_TEXT_TAB_PREVIEW']).write_bytes(reference)
   text_source=library/sid.replace('-','')/tab['file'].replace('.pdf','.txt');assert text_source.read_text()==text
   duplicate=call('/'+sid+'/riffs/text',dict(name='Pasted intro',text=text),'POST');assert len(duplicate['riffs'])==2
   call('/'+sid+'/riffs/text',dict(name='Pasted intro',text=text.replace('13','15')),'POST',409)
   for invalid in [text.replace('e|','A|',1),text.replace('13','99'),text.replace('13','9'*100),text.split('\n')[0],'',text.replace('13','BAD')]:call('/'+sid+'/riffs/text',dict(name='Bad',text=invalid),'POST',400)
   technique_text='e|0h2p0/3-5b7----|\nB|----------------|\nG|----------------|\nD|----------------|\nA|----------------|\nE|----------------|'
   tech=call('/'+sid+'/riffs/text',dict(name='Techniques',text=technique_text),'POST')['riffs'][-1]
   assert [n['fret'] for n in tech['notes']]==[0,2,0,3,5] and [n['technique'] for n in tech['notes']]==['','hammer','pull','slide','bend']
   call('/'+sid+'/riffs/'+tech['id'],method='DELETE')
   multi=call('/'+sid+'/riffs/text',dict(name='Two groups',text=text+'\n\n'+text),'POST')['riffs'][-1]
   assert multi['pages']==2 and len(multi['notes'])==24 and multi['notes'][12]['beat']>multi['notes'][11]['beat']
   call('/'+sid+'/riffs/'+multi['id'],method='DELETE')
   # Existing PDF imports expose tab without reanalysis; Pi note edits update text.
   before=next(s for s in call() if s['id']==sid)['riffs'][0]
   changed=call('/'+sid+'/riffs/'+rid,dict(before,notes=[dict(n,fret=5 if n['string']==6 else n['fret']) for n in before['notes']]),'PUT')['riffs'][0]
   assert 'E|5' in changed['tabText'] and changed['start']==12
   same_tab=call('/'+sid+'/riffs/'+rid+'/text',dict(revision=changed['revision'],name=changed['name'],text=changed['tabText']),'PUT')['riffs'][0]
   assert same_tab['revision']==changed['revision'] and same_tab['notes']==changed['notes'], 'Unchanged text must retain precise Pi timing'
   new_text=changed['tabText'].replace('E|5','E|7')
   updated=call('/'+sid+'/riffs/'+rid+'/text',dict(revision=changed['revision'],name=changed['name'],text=new_text),'PUT')['riffs'][0]
   assert updated['id']==rid and len(next(s for s in call() if s['id']==sid)['riffs'])==2
   assert updated['start']==12 and updated['end']==18 and updated['bpm']==91 and updated['textBased']
   assert next(n for n in updated['notes'] if n['string']==6)['fret']==7
   assert (library/sid.replace('-','')/(updated['file']+'.original')).read_bytes()==b'%PDF-riff'
   call('/'+sid+'/riffs/'+rid+'/text',dict(revision=changed['revision'],name=changed['name'],text=new_text.replace('E|7','E|9')),'PUT',409)
   call('/'+sid+'/riffs/'+rid+'/text',dict(revision=updated['revision'],name=updated['name'],text='bad'),'PUT',400)
   unchanged=next(s for s in call() if s['id']==sid)['riffs'][0];assert unchanged==updated
   call('/'+sid+'/riffs/'+tid,method='DELETE');assert not text_source.exists()
   final=call('/'+sid+'/riffs/'+rid,method='DELETE');assert final['riffs']==[] and final['notes']=='Preserve notes' and final['cues'][0]['time']==3
   print('PASS pasted text tab sample, high frets/open strings, source/highlight retention, duplicate safety, invalid-input rejection, multi-group tabs and riff PDF upload, editable tab draft, preview, song isolation, bounded A–B timing, stale-write protection, duplicate safety, invalid input and preserved notes/cues')
  finally:process.terminate();process.wait(timeout=10)
