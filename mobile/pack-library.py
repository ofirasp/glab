"""Pack verified snapshots from the Pi into a new portable library directory."""
import argparse, hashlib, json, re, tarfile, uuid, zipfile
from pathlib import Path

def digest(data):
    return hashlib.sha256(data).hexdigest()

def snapshot(path, files):
    with tarfile.open(path) as archive:
        checks = json.load(archive.extractfile('checksums.json'))
        for name, expected in checks.items():
            if not re.fullmatch(r'[a-f0-9]{32}/[^/\\]+', name):
                raise ValueError('Unexpected path: '+name)
            entry = archive.getmember(name)
            if not entry.isfile():
                raise ValueError('Invalid entry: '+name)
            data = archive.extractfile(entry).read()
            if digest(data) != expected:
                raise ValueError('Checksum failed: '+name)
            song, filename = name.split('/')
            dest = files/song
            dest.mkdir(exist_ok=True)
            file = dest/filename
            if file.exists() and digest(file.read_bytes()) != expected:
                raise ValueError('Conflicting files: '+name)
            file.write_bytes(data)
        print(path.name, len(checks), 'files verified')

def pack(files, dest):
    dest.mkdir()
    (dest/'Songs').mkdir()
    catalog = []
    for folder in sorted(files.iterdir()):
        song = json.loads((folder/'song.json').read_bytes())
        assert uuid.UUID(song['id']).hex == folder.name
        for field in ('pdfFile','audioFile','backingFile'):
            name = song.get(field)
            if name and (Path(name).name != name or not (folder/name).is_file()):
                raise ValueError('Missing '+field)
        package = dest/'Songs'/(folder.name+'.zip')
        with zipfile.ZipFile(package,'x') as output:
            for file in sorted(folder.iterdir()):
                info = zipfile.ZipInfo(file.name)
                if file.suffix == '.json':
                    info.compress_type = zipfile.ZIP_DEFLATED
                output.writestr(info,file.read_bytes())
        catalog.append(dict(id=folder.name,title=song['title'],updated=song['updated'],
                            sha256=digest(package.read_bytes())))
    (dest/'library.json').write_text(json.dumps(dict(version=1,songs=catalog),ensure_ascii=False,indent=2))
    print(len(catalog),'songs packaged')

if __name__ == '__main__':
    arg = argparse.ArgumentParser()
    arg.add_argument('output', type=Path)
    arg.add_argument('archives', type=Path, nargs='+')
    args = arg.parse_args()
    files = args.output.with_suffix('.source')
    files.mkdir()
    for path in args.archives:
        snapshot(path, files)
    pack(files, args.output)
