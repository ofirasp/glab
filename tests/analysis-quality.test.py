import importlib.util
from pathlib import Path

path = Path(__file__).resolve().parents[1] / 'tools/chord-update/quality.py'
spec = importlib.util.spec_from_file_location('analysis_quality', path)
quality = importlib.util.module_from_spec(spec)
spec.loader.exec_module(quality)

def timeline(*pairs):
    return {'changes': [{'time': t, 'name': n} for t, n in pairs]}

truth = timeline((0, 'G'), (5, 'C')) | dict(reviewComplete=True, reviewSource='Synthetic test reference', verifiedThrough=10)
late = timeline((0, 'G'), (6, 'C'))
good = timeline((0, 'G'), (5.1, 'C'))
r = quality.evaluate(truth, late, good, 10, target=.9)
assert r['passed'] and abs(r['candidate']['chordAccuracy'] - .99) < 1e-9
print('PASS candidate must reach target for chord coverage and change timing')

r = quality.evaluate(truth, truth, good, 10)
assert not r['passed'] and any('worse' in reason for reason in r['reasons'])
print('PASS regression rejected regardless of headline percentage')

fragmented = timeline((0, 'G'), (2, 'Em'), (2.1, 'G'), (5, 'C'))
r = quality.evaluate(truth, late, fragmented, 10, target=.9)
assert not r['passed'] and r['candidate']['chordAccuracy'] > .9 and r['candidate']['changePrecision'] < .9
print('PASS false short fragments are penalized even with high time coverage')

r = quality.evaluate(truth | dict(reviewComplete=False), late, good, 10)
assert r['status'] == 'not-measured' and r['candidate'] is None and not r['passed']
r = quality.evaluate(truth | dict(verifiedThrough=5), late, good, 10)
assert r['status'] == 'not-measured'
print('PASS partial/unchecked reference cannot produce an accuracy claim')

r = quality.evaluate(truth, late, timeline((0, 'G')), 10, target=.9)
assert not r['passed'] and r['candidate']['changeRecall'] == 0
print('PASS missing changes cannot get a good timing score')

for candidate in [timeline((3, 'C'), (2, 'G')), timeline((float('nan'), 'G'))]:
    try:
        quality.evaluate(truth, late, candidate, 10)
        raise AssertionError('Accepted invalid timeline')
    except ValueError:
        pass
print('PASS invalid and unordered times rejected')

r=quality.evaluate(truth,timeline((0,"G"),(8,"C")),timeline((0,"G"),(6.5,"C")),10)
assert r["passed"] and r["target"] is None and r["candidate"]["chordAccuracy"]<.9
print("PASS default comparison has no fixed percentage threshold")
