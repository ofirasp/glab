"""Unpack only plain, flat files from a verified shared song package."""
import hashlib, json, shutil, sys, uuid, zipfile
from pathlib import Path

def unpack(source, stage, sid, expected, stamp):
    with open(source,'rb') as stream:
        digest=hashlib.sha256()
        for chunk in iter(lambda:stream.read(1024*1024),b''):
            digest.update(chunk)
        if digest.hexdigest()!=expected:
            raise ValueError('Song changed. Sync and retry.')
        with zipfile.ZipFile(stream) as archive:
            left=512*1024*1024
            for item in archive.infolist():
                name=item.filename
                left-=item.file_size
                if left<0 or not name or name.startswith('.') or '/' in name or '\\' in name:
                    raise ValueError('Invalid song package')
                with archive.open(item) as src, (stage/name).open('xb') as dest:
                    shutil.copyfileobj(src,dest)
    path=stage/'song.json'
    meta=json.loads(path.read_bytes())
    if uuid.UUID(meta['id']).hex!=sid or not meta.get('audioFile'):
        raise ValueError('Original recording required')
    meta['updated']=stamp
    path.write_text(json.dumps(meta,ensure_ascii=False))

if __name__=='__main__':
    unpack(sys.argv[1],Path(sys.argv[2]),*sys.argv[3:])
