"""Compare a candidate with the audio-only baseline using an independent reference.

Model confidence, PDF order and lyric agreement are not reference accuracy.
"""
import argparse
import hashlib
import json
import math
from pathlib import Path


def changes(value, duration):
    result = value.get('changes', value.get('verifiedTimeline'))
    if not isinstance(result, list) or not result:
        raise ValueError('A nonempty chord timeline is required.')
    prior = -1
    cleaned = []
    for item in result:
        time, name = item.get('time'), item.get('name')
        if not isinstance(time, (int, float)) or not math.isfinite(time) or not 0 <= time < duration or time <= prior:
            raise ValueError('Chord times must be finite, ordered and inside the recording.')
        if name is not None and (not isinstance(name, str) or not name.strip()):
            raise ValueError('Chord names must be strings or null for no chord.')
        prior = time
        if not cleaned or cleaned[-1]['name'] != name:
            cleaned.append(dict(time=float(time), name=name))
    return cleaned


def at(timeline, time):
    return next((c['name'] for c in reversed(timeline) if c['time'] <= time), None)


def score(reference, actual, duration, tolerance):
    edges = sorted({0, duration, *(c['time'] for c in reference), *(c['time'] for c in actual)})
    correct_seconds = sum(end - start for start, end in zip(edges, edges[1:])
                          if at(reference, (start + end) / 2) == at(actual, (start + end) / 2))
    def boundaries(timeline):
        return [(c['time'], timeline[i - 1]['name'], c['name']) for i, c in enumerate(timeline) if i]
    expected, detected = boundaries(reference), boundaries(actual)
    # Ordered one-to-one matching: extra false fragments cannot reuse a true change.
    # Maximize matched changes, then minimize total absolute timing error.
    previous = [(0, 0.0)] * (len(detected) + 1)
    for t, before, after in expected:
        current = [(0, 0.0)]
        for j, (u, old, new) in enumerate(detected):
            options = [previous[j + 1], current[j]]
            if before == old and after == new and abs(t - u) <= tolerance:
                n, error = previous[j]
                options.append((n + 1, error + abs(t - u)))
            current.append(max(options, key=lambda item: (item[0], -item[1])))
        previous = current
    matched, error = previous[-1]
    precision = matched / len(detected) if detected else 1.0
    recall = matched / len(expected) if expected else 1.0
    return dict(chordAccuracy=correct_seconds / duration, changePrecision=precision,
                changeRecall=recall, changeF1=2 * precision * recall / (precision + recall) if precision + recall else 0,
                matchedChanges=matched, referenceChanges=len(expected), detectedChanges=len(detected),
                meanMatchedTimingError=error / matched if matched else None)


def evaluate(reference, baseline, candidate, duration, target=None, tolerance=.5):
    if not math.isfinite(duration) or duration <= 0:
        raise ValueError('A positive recording duration is required.')
    if (target is not None and not 0 <= target <= 1) or not 0 < tolerance <= 1:
        raise ValueError('Optional target must be 0–1; timing tolerance must be greater than zero and at most one second.')
    reviewed = reference.get('reviewComplete') is True and bool(reference.get('reviewSource', '').strip())
    through = reference.get('verifiedThrough', 0)
    reviewed = reviewed and isinstance(through, (int, float)) and math.isfinite(through) and through >= duration - .05
    if not reviewed:
        return dict(passed=False, status='not-measured', target=target, timingTolerance=tolerance,
                    reasons=['An independently reviewed full-track reference is missing. Lyric agreement is not measured chord accuracy.'],
                    baseline=None, candidate=None)
    truth = changes(reference, duration)
    if truth[0]['time'] != 0:
        raise ValueError('A full-track reference must start at zero, including any no-chord intro.')
    before = score(truth, changes(baseline, duration), duration, tolerance)
    after = score(truth, changes(candidate, duration), duration, tolerance)
    primary = ('chordAccuracy', 'changePrecision', 'changeRecall')
    reasons = []
    for metric in primary:
        if target is not None and after[metric] + 1e-9 < target:
            reasons.append(metric + ' is below the target.')
        if after[metric] + 1e-9 < before[metric]:
            reasons.append(metric + ' is worse than the pre-lyrics baseline.')
    return dict(passed=not reasons, status='passed' if not reasons else 'rejected', target=target,
                timingTolerance=tolerance, reasons=reasons, baseline=before, candidate=after,
                scope='This reviewed recording only; not a guarantee for other songs.')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('reference', 'baseline', 'candidate', 'output'):
        parser.add_argument('--' + name, type=Path, required=True)
    parser.add_argument('--duration', type=float, required=True)
    parser.add_argument('--target', type=float, default=None)
    parser.add_argument('--timing-tolerance', type=float, default=.5)
    args = parser.parse_args()
    if args.output.resolve() in {getattr(args,name).resolve() for name in ('reference','baseline','candidate')}:
        parser.error('The report output must not overwrite a reference or analysis input.')
    result = evaluate(*(json.loads(getattr(args, name).read_text()) for name in ('reference', 'baseline', 'candidate')),
                      args.duration, args.target, args.timing_tolerance)
    repo = Path(__file__).resolve().parents[2]
    result['sources'] = {name: hashlib.sha256((repo / 'src/GuitarPracticeLab.Web' / name).read_bytes()).hexdigest()
                         for name in ('SongChordAnalysis.cs', 'ChordDetector.cs', 'PdfChords.cs', 'SongLibrary.cs')}
    result['inputs'] = {name: hashlib.sha256(getattr(args, name).read_bytes()).hexdigest()
                       for name in ('reference', 'baseline', 'candidate')}
    result['evaluatorHash'] = hashlib.sha256(Path(__file__).read_bytes()).hexdigest()
    args.output.write_text(json.dumps(result, indent=2) + '\n')
    print(result['status'] + ': ' + ('; '.join(result['reasons']) or 'Comparison checks passed; this is not a claim of perfect extraction.'))
    return 0 if result['passed'] else 1


if __name__ == '__main__':
    raise SystemExit(main())
