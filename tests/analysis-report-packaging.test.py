"""Reject unusable analyzer check reports before creating an update payload."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

repo = Path(__file__).resolve().parents[1]
sources = {name: hashlib.sha256((repo / 'src/GuitarPracticeLab.Web' / name).read_bytes()).hexdigest()
           for name in ('SongChordAnalysis.cs', 'ChordDetector.cs', 'PdfChords.cs', 'SongLibrary.cs')}
fixtures = {path.name: hashlib.sha256(path.read_bytes()).hexdigest()
            for path in (repo / 'tests/fixtures/song-analysis').glob('*.json.gz')}
base = dict(passed=True, baselineEstablished=False, inputMode='audio-replay', checkedPoints=24,
            invariantChecks=158, cases=[{}] * 10, sources=sources, fixtures=fixtures)
cases = [
    ('failed checks', dict(passed=False), 'have not passed'),
    ('baseline rewrite', dict(baselineEstablished=True), 'have not passed'),
    ('features only', dict(inputMode='saved-features'), 'have not passed'),
    ('incomplete corpus', dict(cases=[{}]), 'have not passed'),
    ('changed source', dict(sources={}), 'report is stale'),
    ('changed fixtures', dict(fixtures={}), 'fixture report is stale'),
]
with tempfile.TemporaryDirectory() as folder:
    root = Path(folder)
    for name, override, message in cases:
        report = root / 'report.json'
        report.write_text(json.dumps(base | override))
        result = subprocess.run([sys.executable, str(repo / 'tools/chord-update/build-update.py'),
                                 str(root / 'output'), '--analysis-report', str(report)],
                                capture_output=True, text=True)
        assert result.returncode != 0 and message in result.stderr, (name, result.stderr)
        assert not (root / 'output').exists(), name
        print('PASS', name)
    report.write_text(json.dumps(base))
    evaluator_hash = hashlib.sha256((repo / 'tools/chord-update/quality.py').read_bytes()).hexdigest()
    metrics = dict(chordAccuracy=.95, changePrecision=.95, changeRecall=.95)
    quality = dict(passed=True,status='passed',target=.9,timingTolerance=.5,evaluatorHash=evaluator_hash,
                   baseline=metrics,candidate=metrics,sources=sources)
    quality_cases = [
                ('unmeasured accuracy',quality | dict(passed=False,status='not-measured'),'quality comparison has not passed'),
        ('below 90%',quality | dict(candidate=metrics | dict(chordAccuracy=.89)),'regresses or fails'),
        ('worse than baseline',quality | dict(baseline=metrics | dict(chordAccuracy=1)),'regresses or fails'),
        ('stale evaluator',quality | dict(evaluatorHash='old'),'evaluator'),
        ('overly loose timing',quality | dict(timingTolerance=5),'timing tolerance'),
        ('stale quality source',quality | dict(sources={}),'Quality report is stale'),
    ]
    for name, data, message in quality_cases:
        command=[sys.executable,str(repo / 'tools/chord-update/build-update.py'),str(root/'output'),
                 '--analysis-report',str(report)]
        if data is not None:
            quality_path=root/'quality.json';quality_path.write_text(json.dumps(data));command+=['--quality-report',str(quality_path)]
        result=subprocess.run(command,capture_output=True,text=True)
        assert result.returncode!=0 and message in result.stderr,(name,result.stderr)
        assert not (root/'output').exists(),name
        print('PASS',name)

    # The user explicitly removed the mandatory numerical-quality gate.
    result=subprocess.run([sys.executable,str(repo/'tools/chord-update/build-update.py'),str(root/'draft-output'),
                           '--analysis-report',str(report)],capture_output=True,text=True)
    assert result.returncode==0,result.stderr
    print('PASS regression report can package a draft without a numerical quality report')
