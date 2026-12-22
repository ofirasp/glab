"""Mac catalog relay with independent iCloud importers. Every phone owns its own field snapshot."""
import base64, datetime, fcntl, hashlib, json, os, re, shlex, subprocess, tempfile, uuid, zipfile
from pathlib import Path
from urllib.parse import urlsplit

ROOT=Path.home()/'Library/Mobile Documents/com~apple~CloudDocs/Guitar Lab'

def stamp(iso):
    return datetime.datetime.fromisoformat(iso.replace('Z','+00:00'))

def atomic(path,data):
    with tempfile.NamedTemporaryFile(dir=path.parent,prefix='.sync-',delete=False) as f:
        tmp=Path(f.name)
        try:
            f.write(json.dumps(data,ensure_ascii=False,indent=2).encode())
            f.flush()
            os.fsync(f.fileno())
            os.replace(tmp,path)
        finally:tmp.unlink(missing_ok=True)

def remote(connection):
    code=Path(__file__).with_name('cloud_pi.py').read_text()
    cmd=['/usr/bin/ssh','-S',connection.socket,'-o','BatchMode=yes',connection.target,'python3 -c '+shlex.quote(code)]
    def call(query,output=None):
        reply=subprocess.run(cmd,input=json.dumps(query).encode(),stdout=output or subprocess.PIPE,
                             stderr=subprocess.PIPE,check=True,timeout=180)
        if output is None:return json.loads(reply.stdout)
    def send(entry,path):
        upload=cmd[:-1]+[cmd[-1]+' receive '+shlex.quote(json.dumps(entry))]
        with path.open('rb') as source:
            proc=subprocess.run(upload,stdin=source,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=420)
        if proc.returncode:
            raise ValueError('Pi rejected transfer: '+proc.stderr.decode(errors='replace').splitlines()[-1][:120] if proc.stderr else 'Transfer failed')
        return json.loads(proc.stdout)
    call.send=send
    return call

def phones(directory):
    winners={}
    for file in directory.glob('*.json'):
        if not re.fullmatch('[a-f0-9]{32}',file.stem) or file.is_symlink():continue
        if file.stat().st_size>16000000:raise ValueError('Oversized edits file')
        for sid,fields in json.loads(file.read_bytes()).items():
            for name in ('notes','lessonUrl','favourite','mainTimeline','simpleTimeline','rhythm'):
                edit=fields.get(name)
                if not edit:continue
                value=edit['value']
                if edit['by']!=file.stem or type(edit['at'])!=int or not 0<edit['at']<2**53:continue
                if name=='notes' and (not isinstance(value,str) or len(value.encode('utf-16-le'))>20000):continue
                if name=='lessonUrl':
                    if not isinstance(value,str) or len(value)>2048:continue
                    if value:
                        try:
                            url=urlsplit(value)
                            if (url.scheme!='https' or not url.hostname or url.username is not None
                                or url.port==0 or any(c.isspace() or ord(c)<32 or c==chr(92) for c in value)):continue
                        except ValueError:continue
                if name=='favourite' and type(value)!=bool:continue
                if name=='rhythm':
                    if not isinstance(value,dict) or not value.get('audio') or not isinstance(value.get('rhythm'),dict):continue
                if name.endswith('Timeline'):
                    if not isinstance(value,dict) or not isinstance(value.get('audio'),str) or not value['audio']:continue
                    if not isinstance(value.get('changes'),list) or not 1<=len(value['changes'])<=10000:continue
                key=(sid,name)
                if key not in winners or order(edit)>order(winners[key]):winners[key]=edit
    return winners

def order(edit):return edit['at'],edit['by']

def package(root,sid,state,call):
    with tempfile.NamedTemporaryFile(dir=root/'Songs',prefix='.sync-',delete=False) as f:
        tmp=Path(f.name)
        try:
            call(dict(id=sid,expected=state),f)
            f.flush()
            with zipfile.ZipFile(tmp) as archive:
                if archive.testzip() or any('/' in n or '\\' in n for n in archive.namelist()):
                    raise ValueError('Invalid package')
                song=json.loads(archive.read('song.json'))
                if uuid.UUID(song['id']).hex!=sid or song['updated']!=state['updated']:raise ValueError('Stale export')
                for image in song.get('images',[]):archive.getinfo(image['file'])
                for key in ('pdfFile','audioFile','backingFile'):
                    if song.get(key):archive.getinfo(song[key])
            f.seek(0)
            digest=hashlib.sha256()
            for block in iter(lambda:f.read(1024*1024),b''):digest.update(block)
            staged=tmp.with_name(tmp.name+'.ready')
            os.replace(tmp,staged)
            revision=dict(id=sid,title=song['title'],updated=song['updated'],sha256=digest.hexdigest())
            if song.get('images'):revision['imagesIncluded']=True
            return staged,revision
        finally:tmp.unlink(missing_ok=True)

def remove_everywhere(root,call,delete,sid,expected=None,pending=None):
    """Only explicit new requests can remove a Pi copy. Old removed entries were cloud-only."""
    sid=uuid.UUID(sid).hex
    manifest=root/'library.json'
    recovery=root/'Recovery'
    songs=root/'Songs'
    if any(p.is_symlink() for p in (manifest,recovery,songs)):raise ValueError('Unexpected library link')
    recovery.mkdir(exist_ok=True)
    live=call({})
    state=live.get(sid)
    if pending is None:
        if not state or stamp(state['updated'])!=stamp(expected):raise ValueError('Song changed. Refresh the Pi library.')
    elif state and stamp(state['updated'])>stamp(pending):
        raise ValueError('Newer Pi edit. Review the song in Edit before deleting.')
    # Export and validate the Pi package before taking the catalog lock.
    staged=None
    if state:
        staged,_=package(root,sid,state,call)
    fd=os.open(root,os.O_RDONLY)
    try:
        fcntl.flock(fd,fcntl.LOCK_EX)
        doc=json.loads(manifest.read_bytes())
        if doc['version']!=1:raise ValueError('Unknown catalog')
        removed=doc.setdefault('removed',{})
        queue=doc.setdefault('pendingPiRemoval',{})
        row=next((e for e in doc['songs'] if e['id']==sid),None)
        if pending is not None:
            if row or not pending or removed.get(sid)!=pending or queue.get(sid)!=pending:return False
        else:
            when=datetime.datetime.now(datetime.timezone.utc).isoformat()
            if row:
                source=songs/(sid+'.zip')
                if source.is_symlink() or not source.is_file():raise ValueError('Download the song from iCloud first.')
                with source.open('rb') as f:
                    digest=hashlib.sha256()
                    for block in iter(lambda:f.read(1048576),b''):digest.update(block)
                if digest.hexdigest().lower()!=row['sha256'].lower():raise ValueError('iCloud song changed. Sync first.')
                doc['songs'].remove(row)
            removed[sid]=queue[sid]=when
        if staged:
            os.replace(staged,recovery/(sid+'-pi-'+uuid.uuid4().hex+'.zip'))
        if pending is None:
            backup=recovery/(sid+'-'+uuid.uuid4().hex+'.zip')
            if row:os.replace(source,backup)
            try:atomic(manifest,doc)
            except Exception:
                if row:os.replace(backup,source)
                raise
        if state:
            result=delete(sid,state['updated'])
            if not result.get('allDataDeleted'):raise ValueError('Pi removal unconfirmed')
        queue.pop(sid,None)
        atomic(manifest,doc)
        return True
    finally:
        os.close(fd)
        if staged:staged.unlink(missing_ok=True)

def riff_files(root):
    folder=root/'RiffEdits'
    if folder.is_symlink():raise ValueError('Invalid riff directory')
    latest={}
    for path in folder.glob('*.json'):
        match=re.fullmatch(r'([a-f0-9]{32})[.]([a-f0-9]{32})[.]([0-9]{1,16})[.]([a-f0-9]{32})[.]json',path.name)
        if not match or path.is_symlink():continue
        sid,rid,at,writer=match.groups()
        key=(int(at),writer)
        if key[0]>int(datetime.datetime.now().timestamp()*1000)+300000:continue
        group=latest.setdefault(sid,{})
        if rid not in group or key>group[rid][0]:group[rid]=(key,path)
    return latest

def riff_changes(files,state):
    for rid,(key,path) in files.items():
        prior=state.get('riffClocks',{}).get(rid)
        if prior and key<=order(prior):continue
        if path.stat().st_size>28000000:raise ValueError('Oversized riff')
        packet=json.loads(path.read_bytes())
        part=packet['part']
        if uuid.UUID(part['id']).hex!=rid or order(part['riffClock'])!=key:raise ValueError('Riff identity changed')
        if packet['audio']==state.get('audio'):yield packet

def refresh_song(root,entry,state,call):
    # Validate one stable ZIP. Only the sheet and analysis travel over SSH.
    sid=entry['id']
    package_path=root/'Songs'/(sid+'.zip')
    if package_path.is_symlink():raise ValueError('Invalid package link')
    with package_path.open('rb') as stream:
        digest=hashlib.sha256()
        for block in iter(lambda:stream.read(1048576),b''):digest.update(block)
        if digest.hexdigest()!=entry['sha256']:raise ValueError('Incomplete iCloud package')
        with zipfile.ZipFile(stream) as z:
            def member(name,limit):
                if z.namelist().count(name)!=1 or z.getinfo(name).file_size>limit:
                    raise ValueError('Invalid song package')
                return z.read(name)
            song=json.loads(member('song.json',32*1024*1024))
            if (uuid.UUID(song['id']).hex!=sid or song['updated']!=entry['updated'] or
                not state.get('audio') or state['audio']!=(song.get('audioHash') or '').lower()):
                raise ValueError('Recording or revision mismatch')
            if not entry.get('processed') and not song.get('processingEngine'):
                raise ValueError('Unrecognized newer package')
            pdf=None
            if song.get('pdfFile'):
                name=song['pdfFile']
                if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_.-]{0,220}\.pdf',name):
                    raise ValueError('Invalid PDF name')
                sheet=member(name,64*1024*1024)
                if not sheet.startswith(b'%PDF-'):raise ValueError('Invalid PDF')
                pdf=base64.b64encode(sheet).decode()
    latest=json.loads((root/'library.json').read_bytes())
    if entry not in latest['songs'] or sid in latest.get('removed',{}):
        raise ValueError('Song changed during sync')
    return call(dict(id=sid,expected=state,refresh=song,pdf=pdf))

def image_changes(root,sid,state,call):
    # The phone's immutable add ID travels in the Pi image name. Pi assigns its
    # own attachment ID. A receipt prevents replay after a later Pi deletion.
    directory=root/'ImageEdits'/sid
    if directory.parent.is_symlink() or directory.is_symlink():raise ValueError('Invalid image directory')
    if not directory.exists():return state
    files=sorted(directory.iterdir(),key=lambda f:f.suffix!='.remove')
    for path in files:
        if not re.fullmatch(r'[0-9a-f]{32}\.(add|remove)',path.name):continue
        if path.is_symlink():raise ValueError('Unexpected image link')
        iid=path.stem
        receipt=path.with_name(path.name+'.done')
        if receipt.is_symlink():raise ValueError('Unexpected receipt link')
        if receipt.exists():
            path.unlink(missing_ok=True)
            continue
        if (directory/('.'+receipt.name+'.icloud')).exists():raise ValueError('Download image receipt')
        name='Mobile-'+iid+'.jpg'
        if path.suffix=='.remove':
            target=iid if iid in state['images'] else next((k for k,v in state['images'].items() if v==name),None)
            if target:
                state=call(dict(id=sid,expected=state,changes={'image':dict(id=target,remove=True)}))
                if target in state['images']:raise ValueError('Image removal incomplete')
        elif not any((directory/f).exists() for f in (iid+'.remove',iid+'.remove.done','.'+iid+'.remove.done.icloud','.'+iid+'.remove.icloud')) and name not in state['images'].values():
            if path.stat().st_size>8388608:raise ValueError('Image too large')
            data=path.read_bytes()
            if not 12<=len(data)<=8388608 or not data.startswith(bytes([255,216,255])):raise ValueError('Invalid JPEG')
            op=dict(id=iid,remove=False,jpeg=base64.b64encode(data).decode())
            state=call(dict(id=sid,expected=state,changes={'image':op}))
            if name not in state['images'].values():raise ValueError('Image upload incomplete')
        atomic(receipt,dict(updated=state['updated']))
        path.unlink(missing_ok=True)
    return state

def sync(root,call,delete=None,progress=None):
    manifest=root/'library.json'
    catalog=json.loads(manifest.read_bytes())
    if catalog['version']!=1:raise ValueError('Unknown catalog')
    entries={e['id']:e for e in catalog['songs']}
    live=call({})
    removed=catalog.get("removed",{})
    if entries and not (entries.keys() | removed.keys()) & live.keys():raise ValueError('Different Pi library')
    directory=root/'Edits'
    if directory.is_symlink() or (root/'Songs').is_symlink():raise ValueError('Unexpected link')
    directory.mkdir(exist_ok=True)
    records_path=directory/'pi.json'
    if records_path.is_symlink() or (directory/'.pi.json.icloud').exists():raise ValueError('Pi edits unavailable')
    records=json.loads(records_path.read_bytes()) if records_path.exists() else {}
    incoming=phones(directory)
    riffs=riff_files(root)
    changed=0
    failures=[]
    if delete:
        for sid,when in catalog.get('pendingPiRemoval',{}).items():
            if sid in entries or not when or removed.get(sid)!=when:continue
            try:
                if remove_everywhere(root,call,delete,sid,pending=when):changed+=1
            except Exception as exc:
                failures.append((sid,str(exc) if isinstance(exc,ValueError) else type(exc).__name__))
    # Only cloud-origin packages missing from Pi. Never resurrect a previous Pi export.
    missing=[e for sid,e in entries.items() if sid not in live and sid not in records
             and sid not in removed and sid not in catalog.get('pendingPiRemoval',{})]
    for index,entry in enumerate(missing,1):
        sid=entry['id']
        try:
            if not re.fullmatch('[a-f0-9]{32}',sid):raise ValueError('Invalid ID')
            path=root/'Songs'/(sid+'.zip')
            if path.is_symlink():raise ValueError('Invalid package link')
            if not path.is_file():raise ValueError('Download song ZIP in Finder')
            with zipfile.ZipFile(path) as archive:
                if archive.getinfo('song.json').file_size>32*1024*1024:raise ValueError('Metadata too large')
                meta=json.loads(archive.read('song.json'))
                if meta.get('audioFile')!='song.mp3':continue
            if progress:progress('Sending to Pi %d/%d · %s'%(index,len(missing),entry['title']))
            latest=json.loads(manifest.read_bytes())
            if entry not in latest['songs'] or sid in latest.get('removed',{}):continue
            status=call.send(entry,path)
            if status=='duplicate':raise ValueError('Same audio or title on Pi')
            if status=='added':
                changed+=1
                if sid in riffs or (root/'ImageEdits'/sid).exists():live[sid]=call({})[sid]
        except Exception as exc:
            failures.append((sid,str(exc) if isinstance(exc,ValueError) else type(exc).__name__))
    for sid,state in live.items():
        try:
            if not re.fullmatch('[0-9a-f]{32}',sid):raise ValueError('Invalid id')
            if sid in removed:continue
            old=entries.get(sid)
            if old and stamp(old['updated'])>stamp(state['updated']):
                if progress:progress('Updating on Pi · '+old['title'])
                state=refresh_song(root,old,state,call)
                changed+=1
            state=image_changes(root,sid,state,call)
            row=records.get(sid,{})
            merged={}
            changes={}
            updated_ms=int(stamp(state['updated']).timestamp()*1000)
            for name,at in [('notes',updated_ms),('lessonUrl',updated_ms),('favourite',state['used'])]:
                # An absent link on first sync is not a deletion.
                if name=='lessonUrl' and not state[name] and name not in row:at=1
                previous=row.get(name)
                # Polling, playback and edits of other fields must not renew an unchanged value.
                local=previous if previous and previous['value']==state[name] else dict(value=state[name],at=at,by='pi')
                phone=incoming.get((sid,name))
                winner=phone if phone and order(phone)>order(local) else local
                merged[name]=winner
                if winner['value']!=state[name]:changes[name]=winner['value']
            for kind in ('main','simple','rhythm'):
                key='rhythm' if kind=='rhythm' else kind+'Timeline'
                edit=incoming.get((sid,key))
                prior=state.get(kind+'Clock')
                if edit and edit['value']['audio']==state.get('audio') and (not prior or order(edit)>order(prior)):
                    changes[key]=edit
            # Send each PDF independently to keep memory bounded.
            for packet in riff_changes(riffs.get(sid,{}),state):
                state=call(dict(id=sid,expected=state,changes={'riffs':[packet]}))
            if changes:
                state=call(dict(id=sid,expected=state,changes=changes))
                if any(state[k]!=v['value'] for k,v in merged.items()):raise ValueError('Concurrent Pi change')
            if row!=merged:
                records[sid]=merged
                atomic(records_path,records)
            # Repair older exports that skipped Pi's extensionless image files.
            if not old or stamp(old['updated'])<stamp(state['updated']) or (state.get('images') and not old.get('imagesIncluded') and old['updated']==state['updated']):
                staged,revision=package(root,sid,state,call)
                # A large Pi transfer may span an entire iCloud import. Never
                # replace the catalog with the snapshot from before the transfer.
                fd=os.open(root,os.O_RDONLY)
                try:
                    fcntl.flock(fd,fcntl.LOCK_EX)
                    latest=json.loads(manifest.read_bytes())
                    if latest['version']!=1:raise ValueError('Unknown catalog')
                    current={row['id']:row for row in latest['songs']}
                    if sid in latest.get('removed',{}) or current.get(sid)!=old:raise ValueError('Concurrent song change')
                    current[sid]=revision
                    latest['songs']=list(current.values())
                    os.replace(staged,root/'Songs'/(sid+'.zip'))
                    atomic(manifest,latest)
                finally:
                    staged.unlink(missing_ok=True)
                    os.close(fd)
                changed+=1
        except Exception as exc:
            failures.append((sid,str(exc) if isinstance(exc,ValueError) else type(exc).__name__))
    if failures:raise ValueError('Retry needed for '+str(len(failures))+(' song' if len(failures)==1 else ' songs')+' · '+entries.get(failures[0][0],{}).get('title',failures[0][0])+' ('+failures[0][1]+')')
    return changed
