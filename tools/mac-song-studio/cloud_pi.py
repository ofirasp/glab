"""Run over Studio's existing SSH connection. Writes use the live song API."""
import os, contextlib, json, re, sys, urllib.request, uuid, zipfile
from pathlib import Path

def read(folder):
    meta=folder/'song.json'
    use=folder/'library-use.json'
    if folder.is_symlink() or meta.is_symlink() or use.is_symlink():
        raise ValueError('Unexpected link')
    song=json.loads(meta.read_bytes())
    if uuid.UUID(song['id']).hex!=folder.name:
        raise ValueError('Song identity mismatch')
    with use.open('rb') if use.exists() else contextlib.nullcontext() as f:
        fav=json.load(f).get('favourite',False) if f else False
        stamp=os.fstat(f.fileno()).st_mtime_ns//1000000 if f else 1
    clocks={uuid.UUID(r['id']).hex:r['riffClock'] for r in song.get('riffs',[]) if r.get('riffClock')}
    return dict(images={uuid.UUID(i['id']).hex:i['name'] for i in song.get('images',[])},riffClocks=clocks,updated=song['updated'],notes=song.get('notes',''),lessonUrl=song.get('lessonUrl') or '',favourite=fav,used=stamp,
                audio=(song.get('audioHash') or song.get('audioFile') or '').lower(),
                rhythmClock=song.get('rhythmClock'),mainClock=song.get('mainClock'),simpleClock=song.get('simpleClock'))

def put(sid,suffix,body):
    req=urllib.request.Request('http://127.0.0.1:5080/api/song-library/'+sid+suffix,
        data=json.dumps(body).encode(),method='PUT',headers={'Content-Type':'application/json'})
    with urllib.request.urlopen(req,timeout=20) as reply:
        reply.read()

def change_image(sid,op):
    import base64
    iid=uuid.UUID(op['id']).hex
    url='http://127.0.0.1:5080/api/song-library/'+sid+'/images'
    if op['remove']:
        req=urllib.request.Request(url+'/'+iid,method='DELETE')
    else:
        data=base64.b64decode(op['jpeg'],validate=True)
        if not 12<=len(data)<=8388608 or not data.startswith(bytes([255,216,255])):
            raise ValueError('Invalid song image')
        req=urllib.request.Request(url+'?name=Mobile-'+iid+'.jpg',data=data,
            method='POST',headers={'Content-Type':'image/jpeg'})
    with urllib.request.urlopen(req,timeout=60) as response:response.read()

def refresh(folder,request):
    """Commit analysis in place. Keep Pi attachments, usage, notes and edit clocks."""
    import base64, datetime, fcntl, hashlib, tempfile
    def stamp(value):return datetime.datetime.fromisoformat(value.replace('Z','+00:00'))
    root=folder.parent.parent
    with (root/'.cloud-receive.lock').open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        meta=folder/'song.json'
        original=meta.read_bytes()
        local=json.loads(original)
        incoming=request['refresh']
        if (read(folder)!=request['expected'] or uuid.UUID(incoming['id']).hex!=folder.name
            or stamp(incoming['updated'])<=stamp(local['updated'])):
            raise ValueError('Song changed during transfer')
        audio=local['audioFile']
        if Path(audio).name!=audio or (folder/audio).is_symlink():raise ValueError('Invalid audio')
        h=hashlib.sha256()
        with (folder/audio).open('rb') as f:
            for block in iter(lambda:f.read(1048576),b''):h.update(block)
        if h.hexdigest()!=incoming['audioHash'].lower() or h.hexdigest()!=local['audioHash'].lower():
            raise ValueError('Recording changed')
        sheet=None
        if request.get('pdf') is not None:
            name=incoming['pdfFile']
            if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_.-]{0,220}\.pdf',name):
                raise ValueError('Invalid PDF name')
            dest=folder/name
            sheet=base64.b64decode(request['pdf'],validate=True)
            digest=hashlib.sha256(sheet).hexdigest()
            if (not sheet.startswith(b'%PDF-') or dest.is_symlink() or
                (incoming.get('pdfHash') or digest).lower()!=digest):
                raise ValueError('PDF changed')
            if dest.exists() and dest.read_bytes()==sheet:sheet=None
            if sheet and dest.exists() and name!=local.get('pdfFile'):
                raise ValueError('PDF name already in use')
            for key in ('pdfKind','mobileSheet','blueChords','sheetPositions'):
                local.pop(key,None)
            local.update(pdfFile=name,pdfHash=digest)
        for key in ('updated','processingEngine','timedLyrics','simplePositions','cues',
                    'pages','sheetPositions','pdfKind','mobileSheet','blueChords'):
            if key in incoming:local[key]=incoming[key]
        for field,clock,flag in [('chordAnalysis','mainClock','corrected'),
                                  ('simpleChordAnalysis','simpleClock','corrected'),
                                  ('rhythm','rhythmClock','confirmed')]:
            if field not in incoming:continue
            prior=local.get(clock)
            latest=incoming.get(clock)
            if prior and (not latest or (prior['at'],prior['by'])>(latest['at'],latest['by'])):continue
            if (local.get(field) or {}).get(flag) and not (incoming[field] or {}).get(flag):continue
            local[field]=incoming[field]
            if latest:local[clock]=latest
        backup=Path(tempfile.mkdtemp(dir=root,prefix='song-sync-backup-'))
        (backup/'song.json').write_bytes(original)
        staged=backup/'next.json'
        staged.write_text(json.dumps(local,ensure_ascii=False,allow_nan=False))
        if sheet:
            (backup/'next.pdf').write_bytes(sheet)
            if dest.exists():os.link(dest,backup/'previous.pdf')
        if meta.read_bytes()!=original or read(folder)!=request['expected']:
            raise ValueError('Concurrent Pi edit')
        if sheet:os.replace(backup/'next.pdf',dest)
        try:os.replace(staged,meta)
        except Exception:
            if sheet:
                if (backup/'previous.pdf').exists():os.replace(backup/'previous.pdf',dest)
                else:dest.unlink()
            raise
        return read(folder)

def execute(root,request,output,write=put):
    if not request:
        return {p.name:read(p) for p in root.iterdir() if re.fullmatch('[a-f0-9]{32}',p.name) and (p/'song.json').is_file()}
    sid=request['id']
    if not re.fullmatch('[a-f0-9]{32}',sid):raise ValueError('Invalid song ID')
    folder=root/sid
    current=read(folder)
    if current!=request['expected']:raise ValueError('Pi changed, retrying next sync')
    if 'refresh' in request:return refresh(folder,request)
    if 'changes' in request:
        changes=request['changes']
        if 'image' in changes:
            op=changes['image']
            iid=uuid.UUID(op['id']).hex
            if op['remove']:
                if iid in current['images']:change_image(sid,op)
            elif 'Mobile-'+iid+'.jpg' not in current['images'].values():
                change_image(sid,op)
            return read(folder)
        settings={k:changes[k] for k in ('notes','lessonUrl') if k in changes}
        if settings:
            write(sid,'',dict(settings,expectedUpdated=current['updated']))
        if 'favourite' in changes and read(folder)['favourite']==current['favourite']:
            write(sid,'/favourite',dict(favourite=changes['favourite']))
        for kind in ('main','simple'):
            edit=changes.get(kind+'Timeline')
            if not edit:continue
            song=json.loads((folder/'song.json').read_bytes())
            value=edit['value']
            previous=song.get('simpleChordAnalysis' if kind=='simple' else 'chordAnalysis')
            if not previous or value['audio']!=(song.get('audioHash') or song.get('audioFile') or '').lower():
                raise ValueError('Recording or sheet changed')
            clock=dict(at=edit['at'],by=edit['by'])
            write(sid,'/chord-timeline',dict(audioVersion=song['audioFile'],variant='simple' if kind=='simple' else '',
                  previous=previous,analysis=dict(shift=previous.get('shift',0),changes=value['changes']),clock=clock))
            if read(folder)[kind+'Clock']!=clock:raise ValueError('Update Pi timeline support')
        if 'rhythm' in changes:
            edit=changes['rhythm']
            song=json.loads((folder/'song.json').read_bytes())
            if edit['value']['audio']!=(song.get('audioHash') or song.get('audioFile') or '').lower():
                raise ValueError('Recording changed')
            clock=dict(at=edit['at'],by=edit['by'])
            write(sid,'/rhythm',dict(audioVersion=song['audioFile'],rhythm=edit['value']['rhythm'],clock=clock))
            if read(folder)['rhythmClock']!=clock:raise ValueError('Update Pi rhythm support')
        for item in changes.get('riffs',[]):
            write(sid,'/riff-sync',item)
            rid=uuid.UUID(item['part']['id']).hex
            if not read(folder)['riffClocks'].get(rid):raise ValueError('Update Pi riff support')
        return read(folder)
    metadata=json.loads((folder/'song.json').read_bytes())
    refs={Path(p['file']).stem for p in metadata.get('riffs',[])}
    images={i['file'] for i in metadata.get('images',[])}
    with zipfile.ZipFile(output,'w') as archive:
        for file in sorted(folder.iterdir()):
            if re.fullmatch(r'riff-[a-f0-9]{32}(?:-[a-f0-9]{32})?',file.stem) and file.stem not in refs:continue
            if file.name.startswith('.') or file.name.endswith('.tmp') or file.is_symlink() or not file.is_file():continue
            if not (file.name in images and re.fullmatch('image-[0-9a-f]{32}',file.name)) and file.suffix.lower() not in ('.json','.pdf','.mp3','.m4a','.wav','.jpg','.jpeg','.png','.webp','.txt','.gif','.heic','.aac','.ogg','.flac'):continue
            if file.name=='song.json':
                song=json.loads(file.read_bytes())
                # Pi's default PDF filename is a placeholder for audio-only songs.
                if song.get('pages')==0 and song.get('pdfFile')=='original.pdf' and not (folder/'original.pdf').is_file():
                    song.pop('pdfFile')
                    archive.writestr('song.json',json.dumps(song).encode(),compress_type=zipfile.ZIP_DEFLATED)
                    continue
            archive.write(file,file.name,compress_type=zipfile.ZIP_DEFLATED if file.suffix=='.json' else zipfile.ZIP_STORED)
    if read(folder)['updated']!=current['updated']:raise ValueError('Song changed during export')

def receive(root,entry,stream,verify=None):
    """Install only a new cloud import. Stage outside the recursively scanned library."""
    import fcntl, hashlib, shutil, tempfile, unicodedata
    sid=entry['id']
    if not re.fullmatch('[a-f0-9]{32}',sid):raise ValueError('Invalid song id')
    def title(value):
        return ' '.join(unicodedata.normalize('NFKC',value).casefold().split())
    limit=512*1024*1024
    with tempfile.TemporaryDirectory(dir=root.parent,prefix='.cloud-in-') as tmp:
        stage=Path(tmp)/'song'
        stage.mkdir()
        digest=hashlib.sha256()
        with tempfile.TemporaryFile(dir=tmp) as buf:
            while True:
                data=stream.read(1024*1024)
                if not data:break
                if buf.tell()+len(data)>limit:raise ValueError('Oversized song')
                digest.update(data)
                buf.write(data)
            if digest.hexdigest()!=entry['sha256']:raise ValueError('Incomplete iCloud package')
            with zipfile.ZipFile(buf) as z:
                if len(z.infolist())>128:raise ValueError('Too many files')
                for item in z.infolist():
                    name=item.filename
                    limit-=item.file_size
                    if limit<0 or not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_.-]{0,220}\.(json|mp3|m4a|txt|pdf|wav)',name):
                        raise ValueError('Invalid song package')
                    with z.open(item) as src,(stage/name).open('xb') as dest:
                        shutil.copyfileobj(src,dest)
        meta=stage/'song.json'
        m=json.loads(meta.read_bytes())
        if (uuid.UUID(m['id']).hex!=sid or m['title']!=entry['title'] or not title(m['title'])
                or m['updated']!=entry['updated'] or m.get('audioFile')!='song.mp3'):
            raise ValueError('Song identity mismatch')
        for key,options in [('audioFile',('song.mp3',)),('backingFile',('backing.mp3','backing.m4a','backing.wav')),('pdfFile',('chords.pdf','original.pdf'))]:
            name=m.get(key)
            if name and (name not in options or not (stage/name).stat().st_size):
                raise ValueError('Invalid song file')
        audio=hashlib.sha256()
        with (stage/'song.mp3').open('rb') as src:
            for block in iter(lambda:src.read(1048576),b''):audio.update(block)
        if m['audioHash'].lower()!=audio.hexdigest():raise ValueError('Audio hash mismatch')
        # Pi's System.Text.Json expects a hyphenated Guid. Preserve the timeline verbatim.
        m.update(id=str(uuid.UUID(sid)),audioName=m['title']+'.mp3',backingName=m.get('backingFile') or '',pdfStem=m['title'])
        if m.get('pdfFile'):
            m['pdfHash']=hashlib.sha256((stage/m['pdfFile']).read_bytes()).hexdigest()
        else:m['pdfFile']='original.pdf'
        if m.get('images') or m.get('riffs'):raise ValueError('Unexpected attachments')
        meta.write_text(json.dumps(m,ensure_ascii=False,allow_nan=False))
        with (root.parent/'.cloud-receive.lock').open('a') as lock:
            fcntl.flock(lock,fcntl.LOCK_EX)
            target=root/sid
            if os.path.lexists(target):return 'existing'
            for path in root.glob('*/song.json'):
                old=json.loads(path.read_bytes())
                if (uuid.UUID(old['id']).hex==sid or title(old['title'])==title(m['title'])
                    or (old.get('audioHash') or '').lower()==audio.hexdigest()):
                    return 'duplicate'
            stage.rename(target)
            if verify:
                try:verify(sid)
                except Exception:
                    if (target/'song.json').read_bytes()==json.dumps(m,ensure_ascii=False,allow_nan=False).encode():
                        target.rename(stage)
                    raise
            return 'added'

def verify_live(sid):
    with urllib.request.urlopen('http://127.0.0.1:5080/api/song-library',timeout=45) as response:
        if not any(uuid.UUID(row['id']).hex==sid for row in json.load(response)):
            raise ValueError('Pi did not load song')

if __name__=='__main__':
    if len(sys.argv)>1 and sys.argv[1]=='receive':
        entry=json.loads(sys.argv[2])
        print(json.dumps(receive(Path.home()/'GuitarPracticeLab/song-library',entry,sys.stdin.buffer,verify_live)))
        sys.exit()
    result=execute(Path.home()/'GuitarPracticeLab/song-library',json.load(sys.stdin),sys.stdout.buffer)
    if result is not None: print(json.dumps(result))
