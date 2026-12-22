#!/usr/bin/env python3
import os,plistlib,shutil,subprocess,sys,tempfile,zipfile
from pathlib import Path
root=Path(__file__).resolve().parent
output=Path(sys.argv[1]).resolve();output.mkdir(parents=True,exist_ok=True);stage=tempfile.TemporaryDirectory(prefix='glab-studio-build-');app=Path(stage.name)/'Guitar Lab Song Studio.app';mac=app/'Contents/MacOS';resources=app/'Contents/Resources';mac.mkdir(parents=True,exist_ok=True);resources.mkdir(parents=True,exist_ok=True)
dotnet=shutil.which('dotnet') or root.parents[2]/'work/dotnet10/dotnet'
subprocess.run([dotnet,'publish',root/'analysis','-c','Release','--no-self-contained','-p:UseAppHost=false','-o',resources/'analysis'],check=True)
for js in ('pdf-sync-runner.cjs','pdf-chord-alignment.js','pdf-sync-preparation.js'):
    shutil.copyfile(root.parents[1]/'src/GuitarPracticeLab.Web/wwwroot'/js,resources/js)
subprocess.run(['swiftc','-framework','Accelerate','-framework','AVFoundation','-framework','PDFKit','-O','-module-cache-path',str(output/'swift-module-cache'),'-target','x86_64-apple-macosx11.0','-framework','AppKit','-framework','Security',str(root/'main.swift'),str(root/'folder-import.swift'),str(root/'import-ui.swift'),str(root/'lyric-status.swift'),str(root/'supplied-lyrics.swift'),str(root/'riff-text.swift'),str(root/'connection-credentials.swift'),str(root/'library-versions.swift'),'-o',str(mac/'SongStudio')],check=True)
subprocess.run(['swiftc','-O','-module-cache-path',str(output/'swift-module-cache'),'-target','x86_64-apple-macosx11.0','-framework','Vision','-framework','CoreGraphics','-framework','CoreText','-framework','ImageIO',str(root/'riff-image.swift'),'-o',str(resources/'RiffImageImport')],check=True)
subprocess.run(['codesign','--force','--sign','-',str(resources/'RiffImageImport')],check=True)
for name in ['cloud_analysis.py','cloud_package.py','riff_images.py','worker.py','cloud_sync.py','cloud_pi.py','edit_progress.py','pi_update.py','supplied_lyrics.py','remote_import.py','pi_backup.py','auto_pdf.py','lyric_hints.py','lyric_progress.py','lyric_ctc.py','lyric_compare.py','lyric_map_pdf.py','lyric_pdf_sequence.py','lyric_pdf_text.py','lyric_result.py','lyric_language.py','lyric_hebrew_pdf.py','lyric_models.py','README.txt']:shutil.copyfile(root/name,resources/name)
shutil.copyfile(root.parent/'mac-backing/make-backing.py',resources/'make-backing.py')
# Keep a verified fallback; the running app prefers the newest external updater.
import json
updates=root.parents[2]/'outputs'
shutil.copyfile(updates/'GuitarLab-Update.zip',resources/'GuitarLab-Update.zip')
(resources/'update-source.json').write_text(json.dumps({'directory':str(updates)}))
iconset=Path(stage.name)/'Studio.iconset';iconset.mkdir()
icon=Path(stage.name)/'icon.png'
subprocess.run(['swiftc','-O','-module-cache-path',str(output/'swift-module-cache'),'-framework','AppKit',str(root/'icon.swift'),'-o',str(Path(stage.name)/'make-icon')],check=True)
subprocess.run([str(Path(stage.name)/'make-icon'),str(icon)],check=True)
for size in [16,32,128,256,512]:
 for scale in [1,2]:
  name='icon_'+str(size)+'x'+str(size)+('@2x' if scale==2 else '')+'.png'
  subprocess.run(['/usr/bin/sips','-z',str(size*scale),str(size*scale),str(icon),'--out',str(iconset/name)],stdout=subprocess.DEVNULL,check=True)
subprocess.run(['/usr/bin/iconutil','-c','icns',str(iconset),'-o',str(resources/'Studio.icns')],check=True)
(app/'Contents/Info.plist').write_bytes(plistlib.dumps({'CFBundleName':'Guitar Lab Song Studio','CFBundleDisplayName':'Guitar Lab Song Studio','CFBundleIdentifier':'local.guitarlab.songstudio','CFBundleExecutable':'SongStudio','CFBundlePackageType':'APPL','CFBundleShortVersionString':'2.4.53','CFBundleVersion':'66','CFBundleIconFile':'Studio.icns','LSMinimumSystemVersion':'11.0','NSHighResolutionCapable':True,'NSPrincipalClass':'NSApplication','NSHumanReadableCopyright':'Guitar Practice Lab'}))
for attribute in ['com.apple.FinderInfo','com.apple.ResourceFork']:
 subprocess.run(['/usr/bin/xattr','-dr',attribute,str(app)],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
subprocess.run(['codesign','--force','--deep','--sign','-',str(app)],check=True)
# Verify the staging app used by the ZIP before Finder/cloud sync can add metadata.
subprocess.run(['codesign','--verify','--deep','--strict',str(app)],check=True)
delivery=output/app.name
# Publish the whole bundle atomically. Reusing files inside an existing .app can
# leave an older bundle visible to Finder/File Provider while the ZIP is current.
with tempfile.TemporaryDirectory(prefix='.song-studio-publish-',dir=output) as publish:
 fresh=Path(publish)/app.name
 shutil.copytree(app,fresh,copy_function=shutil.copy)
 for attribute in ['com.apple.FinderInfo','com.apple.ResourceFork']:
  subprocess.run(['/usr/bin/xattr','-dr',attribute,str(fresh)],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
 subprocess.run(['/usr/bin/xattr','-cr',str(fresh)],check=True)
 if delivery.exists():delivery.rename(Path(publish)/'previous.app')
 fresh.rename(delivery)
# The archive below is written from the verified staging tree, not the Finder copy.
archive=output/'Guitar Lab Song Studio.zip'
with zipfile.ZipFile(archive,'w',zipfile.ZIP_DEFLATED) as bundle:
 for file in app.rglob('*'):
  if file.is_file():bundle.write(file,app.name+'/'+str(file.relative_to(app)))
print(delivery)
stage.cleanup()
