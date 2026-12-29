"""Build the mobile project from a fresh snapshot and upload through Xcode."""
import argparse
import fcntl
import filecmp
import os
from pathlib import Path
import plistlib
import re
import shutil
import subprocess
import tempfile
import threading
import time
import xml.etree.ElementTree as ET

mobile = Path(__file__).resolve().parent
project = mobile / 'App/GuitarLab.Mobile.csproj'
archives = Path.home() / 'Library/Developer/Xcode/Archives'
team = 'A3K6C29C5V'
bundle = 'com.ofirasp.guitarlab'


def require(ok, message):
    if not ok:
        raise SystemExit(message)


def run(*args, cwd=None):
    subprocess.run(args, check=True, cwd=cwd)


def copy_build_folder(source, destination):
    started = time.monotonic()
    finished = threading.Event()
    status = 'Scanning files'

    def report():
        while not finished.wait(10):
            print(f'  {status} ({int(time.monotonic()-started)}s elapsed)', flush=True)

    def copy_file(src, dst):
        nonlocal status
        status = f'Copying {Path(src).relative_to(source)}'
        return shutil.copy2(src, dst)

    print(f'Copying {source.name}…', flush=True)
    reporter = threading.Thread(target=report, daemon=True)
    reporter.start()
    try:
        shutil.copytree(source, destination, copy_function=copy_file,
                        ignore=shutil.ignore_patterns('bin','obj','.DS_Store','Separate.mlmodelc','Hebrew.mlmodelc'))
    finally:
        finished.set()
        reporter.join()


def uuid(binary):
    output = subprocess.check_output(['xcrun', 'dwarfdump', '--uuid', binary], text=True)
    return re.search(r'UUID: ([A-Fa-f0-9-]+)', output).group(1)


def verify(archive, source, version, number, install_symbols=True):
    app = archive / 'Products/Applications/GuitarLab.Mobile.app'
    ext = app / 'PlugIns/RoutineShare.appex'
    for folder, identifier in [(app, bundle), (ext, bundle+'.RoutineShare')]:
        info = plistlib.loads((folder/'Info.plist').read_bytes())
        require((info['CFBundleIdentifier'], info['CFBundleShortVersionString'],
                 info['CFBundleVersion']) == (identifier, version, str(number)),
                f'Unexpected app identity or version in {folder}')
    run('codesign', '--verify', '--deep', '--strict', app)
    models = source/'Models'
    require({p.name for p in app.glob('*.mlmodelc')} ==
            {'Spleeter.mlmodelc','Speech.mlmodelc','OmniASR_CTC_300M_int8.mlmodelc'},
            'Unexpected model selection')
    for root, target in [(models, app), (source/'Resources/Raw/wwwroot', app/'wwwroot')]:
        for f in root.rglob('*'):
            rel = f.relative_to(root)
            if not f.is_file() or f.name.startswith('.') or rel.parts[0] in (
                    'Hebrew.mlmodelc', 'Separate.mlmodelc'):
                continue
            require(filecmp.cmp(f, target/rel, shallow=False), f'Mismatch in {rel}')
    require(filecmp.cmp(source/'obj/practice-pack.js', app/'wwwroot/practice-pack.js',
                        shallow=False), 'Practice bundle mismatch')
    symbol = source/'obj/Release/ios-arm64/RoutineShare.appex.build/RoutineShare.dSYM'
    require(uuid(symbol) == uuid(ext/'RoutineShare'), 'Extension symbols mismatch')
    if install_symbols:
        run('ditto', symbol, archive/'dSYMs/RoutineShare.appex.dSYM')
    print('Verified app, extension, symbols, models and song and practice files.')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--dry-run', action='store_true')
    args = parser.parse_args()
    (Path.home()/".guitarlab").mkdir(exist_ok=True)
    lock = open(Path.home()/'.guitarlab/testflight.lock', 'a')
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        raise SystemExit('A release is already running.')
    original = project.read_bytes()
    xml = ET.fromstring(original)
    version = xml.findtext('.//ApplicationDisplayVersion')
    last = int(xml.findtext('.//ApplicationVersion'))
    require(xml.findtext('.//ApplicationId') == bundle, 'Unexpected project')
    print(f'Guitar Lab {version}   •   Next local build {last+1}')
    if not args.dry_run:
        answer = input(f'Build number [Return for {last+1}, q to cancel] ').strip()
        if answer.lower() == 'q':
            return
        require(not answer or re.fullmatch('[1-9][0-9]*', answer), 'Invalid build number')
        number = int(answer or last+1)
        require(number > last, 'Choose a higher build number.')
        if input(f'Build and upload {version} ({number}) to TestFlight? [y/N] ').strip().lower() not in ('y','yes'):
            print('Cancelled.')
            return
    else:
        number = last+1
    updated = original.replace(f'<ApplicationVersion>{last}</ApplicationVersion>'.encode(),
                               f'<ApplicationVersion>{number}</ApplicationVersion>'.encode())
    require(updated != original, 'Cannot set build number')
    run('dotnet', '--version')
    run('xcrun','--sdk','iphoneos','--show-sdk-version')
    require(shutil.which('xcodebuild'), 'Install Xcode')
    with tempfile.TemporaryDirectory(prefix='guitar-release.', dir='/private/tmp') as tmp:
        root = Path(tmp)
        app = root/'mobile/App'
        web = Path('src/GuitarPracticeLab.Web')
        print('Preparing a clean build folder…')
        for folder in [Path('mobile/App'), Path('mobile/backing'), web/'wwwroot']:
            copy_build_folder(mobile.parent/folder, root/folder)
        for f in (mobile.parent/web).glob('*.cs'):
            shutil.copy2(f, root/web/f.name)
        shutil.copy2(mobile/'pack-practice.py', app.parent)
        shutil.copy2(mobile/'viewer-tail.js', app.parent)
        (app/project.name).write_bytes(updated)
        print('Packaging practice exercises…', flush=True)
        run('python3','../pack-practice.py','obj/practice-pack.js',cwd=app)
        options = root/'upload.plist'
        options.write_bytes(plistlib.dumps(dict(destination='upload', method='app-store-connect',
            teamID=team, signingStyle='automatic', manageAppVersionAndBuildNumber=False, uploadSymbols=True)))
        run('plutil','-lint',options)
        if args.dry_run:
            print('Dry run complete. No build or upload.')
            return
        before = set(archives.glob('*/*.xcarchive'))
        print(f'Building and archiving Guitar Lab {version} ({number})…', flush=True)
        run('dotnet','publish','-c','Release','-f','net10.0-ios','-r','ios-arm64',
            '-p:ArchiveOnBuild=true',cwd=app)
        matches = [a for a in set(archives.glob('*/*.xcarchive'))-before
                   if (a/'Products/Applications/GuitarLab.Mobile.app').is_dir()]
        require(len(matches)==1, 'Cannot uniquely identify the new archive. Upload stopped.')
        archive = matches[0]
        print(archive)
        verify(archive, app, version, number)
        require(project.read_bytes()==original, 'Project changed during build. Upload stopped.')
        print(f'Uploading build {number} to TestFlight…', flush=True)
        run('xcodebuild','-exportArchive','-archivePath',archive,'-exportOptionsPlist',options,
            '-allowProvisioningUpdates','-exportPath',root/'export')
        print(f'Uploaded Guitar Lab {version} ({number}). Check TestFlight for processing status.')
        if project.read_bytes()==original:
            project.write_bytes(updated)
        else:
            print('Project changed during upload. Update its build number manually.')


if __name__ == '__main__':
    try:
        main()
    except (KeyboardInterrupt, EOFError):
        raise SystemExit('Cancelled.')
    except subprocess.CalledProcessError as error:
        raise SystemExit(f'{error.cmd[0]} failed. See the output above.')
