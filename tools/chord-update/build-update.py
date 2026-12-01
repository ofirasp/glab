#!/usr/bin/env python3
"""Build a self-contained Mac installer plus an optional standalone ZIP."""
import argparse,base64,hashlib,io,json,math,zipfile
from datetime import datetime,timezone
from pathlib import Path
parser=argparse.ArgumentParser();parser.add_argument('output',type=Path)
parser.add_argument('--analysis-report',type=Path,help='Require a passing recording-regression report matching the packaged analyzer')
parser.add_argument('--quality-report',type=Path,help='Optional independently reviewed comparison with the pre-lyrics result')
args=parser.parse_args()
if args.quality_report and not args.analysis_report:parser.error('--quality-report requires --analysis-report')
repo=Path(__file__).resolve().parents[2];tools=Path(__file__).resolve().parent
if args.analysis_report:
 report=json.loads(args.analysis_report.read_text())
 if not report.get('passed') or report.get('baselineEstablished') or report.get('inputMode')!='audio-replay' or report.get('checkedPoints',0)<24 or report.get('invariantChecks',0)<158 or len(report.get('cases',[]))<10:
  raise SystemExit('Chord analysis regression checks have not passed against the saved baseline.')
 for name in ('SongChordAnalysis.cs','ChordDetector.cs','PdfChords.cs','SongLibrary.cs'):
  actual=hashlib.sha256((repo/'src/GuitarPracticeLab.Web'/name).read_bytes()).hexdigest()
  if report.get('sources',{}).get(name)!=actual:raise SystemExit('Analysis report is stale: '+name)
 for fixture in (repo/'tests/fixtures/song-analysis').glob('*.json.gz'):
  if report.get('fixtures',{}).get(fixture.name)!=hashlib.sha256(fixture.read_bytes()).hexdigest():
   raise SystemExit('Analysis fixture report is stale: '+fixture.name)
 if args.quality_report:
  quality=json.loads(args.quality_report.read_text())
  if not quality.get('passed') or quality.get('status')!='passed' :
   raise SystemExit('Independent quality comparison has not passed.')
  if not 0<quality.get('timingTolerance',0)<=.5 or quality.get('evaluatorHash')!=hashlib.sha256((tools/'quality.py').read_bytes()).hexdigest():
   raise SystemExit('Quality evaluator or timing tolerance is not valid for this release.')
  for metric in ('chordAccuracy','changePrecision','changeRecall'):
   before=(quality.get('baseline') or {}).get(metric,-1);after=(quality.get('candidate') or {}).get(metric,-1)
   if not all(isinstance(x,(int,float)) and math.isfinite(x) and 0<=x<=1 for x in (before,after)) or (quality.get('target') is not None and after+1e-9<quality['target']) or after+1e-9<before:
    raise SystemExit('Quality report regresses or fails its optional target: '+metric)
  for name in ('SongChordAnalysis.cs','ChordDetector.cs','PdfChords.cs','SongLibrary.cs'):
   if quality.get('sources',{}).get(name)!=hashlib.sha256((repo/'src/GuitarPracticeLab.Web'/name).read_bytes()).hexdigest():
    raise SystemExit('Quality report is stale: '+name)
manifest=json.loads((tools/'manifest.json').read_text());buffer=io.BytesIO()
with zipfile.ZipFile(buffer,'w',zipfile.ZIP_DEFLATED) as archive:
 for name,hashes in manifest.items():
  file=repo/'src/GuitarPracticeLab.Web'/name
  if hashlib.sha256(file.read_bytes()).hexdigest()!=hashes['after']:raise SystemExit('Update manifest is stale: '+name)
  archive.writestr('GuitarLab-Chord-Update/payload/'+name,file.read_bytes())
 for name in ('install.sh','manifest.json','README.md'):archive.writestr('GuitarLab-Chord-Update/'+name,(tools/name).read_bytes())
 identity={'sources':{name:entry['after'] for name,entry in manifest.items()},'installer':hashlib.sha256((tools/'install.sh').read_bytes()).hexdigest()}
 release_id=hashlib.sha256(json.dumps(identity,sort_keys=True,separators=(',',':')).encode()).hexdigest()
 archive.comment=json.dumps({'releaseId':release_id,'builtAt':datetime.now(timezone.utc).isoformat()}).encode()

script='''#!/bin/bash
set -euo pipefail
umask 077
temporary=$(mktemp -d /tmp/glab-update.XXXXXX)
socket="$temporary/ssh"
archive="$temporary/update.zip"
target="${GPL_PI_TARGET:-ofiras@glab.local}"
[[ "$target" =~ ^[A-Za-z0-9_.@:-]+$ ]] || { echo 'Invalid Pi SSH destination.'; exit 1; }
cleanup() { ssh -S "$socket" -O exit "$target" >/dev/null 2>&1 || true; rm -f "$archive"; rmdir "$temporary" 2>/dev/null || true; }
trap cleanup EXIT
python3 - "$0" "$archive" <<'PAYLOAD_PY'
import base64,sys
from pathlib import Path
encoded=Path(sys.argv[1]).read_text().split('\\n__GPL_PAYLOAD__\\n',1)[1]
Path(sys.argv[2]).write_bytes(base64.b64decode(encoded))
PAYLOAD_PY
remote="GuitarPracticeLab/updates/app-$(date +%Y%m%d-%H%M%S)-$$"
echo 'Guitar Practice Lab update: PDF-guided chord drafts and lyric timing hints.'
echo 'Enter the Pi SSH password when asked. Sudo may ask separately.'
ssh -M -S "$socket" -o ControlPersist=120 -o ServerAliveInterval=30 -fnN "$target"
ssh -S "$socket" "$target" "mkdir -p '$remote'"
scp -o "ControlPath=$socket" "$archive" "$target:$remote/update.zip"
ssh -t -S "$socket" "$target" "cd '$remote' && unzip -q update.zip && bash GuitarLab-Chord-Update/install.sh"
echo 'Done. Restart the Pi once to activate the Lessons browser helper.'
exit 0
__GPL_PAYLOAD__
'''
args.output.mkdir(parents=True,exist_ok=True)
(args.output/'GuitarLab-Update.zip').write_bytes(buffer.getvalue())
command=args.output/'Update Guitar Practice Lab.command';command.write_text(script+base64.encodebytes(buffer.getvalue()).decode());command.chmod(0o755)
with zipfile.ZipFile(io.BytesIO(buffer.getvalue())) as archive:assert archive.testzip() is None
print(command.resolve())
