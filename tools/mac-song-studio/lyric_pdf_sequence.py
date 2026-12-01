"""Conservative occurrence matching between two PDF text extractors."""
import math


def occurrence_indices(extracted, expected):
    """Map only occurrences present at the same index in every best alignment.

    Repeated chord names around a missing token can have several equally good
    placements. Those occurrences stay unmapped rather than shifting all later
    hints to the wrong printed chord.
    """
    n, m = len(extracted), len(expected)
    if extracted == expected:
        return dict(enumerate(range(n)))
    if not n or not m:
        return {}
    forward = [[0] * (m + 1) for _ in range(n + 1)]
    for i, name in enumerate(extracted):
        for j, other in enumerate(expected):
            forward[i + 1][j + 1] = forward[i][j] + 1 if name == other else max(forward[i][j + 1], forward[i + 1][j])
    length = forward[n][m]
    # Large disagreements indicate incompatible extractions, not a small gap.
    if length < math.ceil(.9 * max(n, m)):
        return {}
    backward = [[0] * (m + 1) for _ in range(n + 1)]
    for i in range(n - 1, -1, -1):
        for j in range(m - 1, -1, -1):
            backward[i][j] = backward[i + 1][j + 1] + 1 if extracted[i] == expected[j] else max(backward[i + 1][j], backward[i][j + 1])
    result = {}
    for i, name in enumerate(extracted):
        candidates = [j for j, other in enumerate(expected) if name == other and forward[i][j] + 1 + backward[i + 1][j + 1] == length]
        can_skip = any(forward[i][j] + backward[i + 1][j] == length for j in range(m + 1))
        if len(candidates) == 1 and not can_skip:
            result[i] = candidates[0]
    return result


def ordered_hints(hints):
    """Discard entire lyric lines implicated in backwards time/PDF matches.

    Sorting would conceal a bad word-to-chord placement. Both ends of each
    conflict remain untrusted, while unrelated lines keep their original order.
    """
    bad=set();index=-1;time=-1
    for hint in hints:
        if hint['pdfChordIndex']<index or hint['time']<time:bad.add(hint['lyricLine'])
        index=max(index,hint['pdfChordIndex']);time=max(time,hint['time'])
    index=float('inf');time=float('inf')
    for hint in reversed(hints):
        if hint['pdfChordIndex']>index or hint['time']>time:bad.add(hint['lyricLine'])
        index=min(index,hint['pdfChordIndex']);time=min(time,hint['time'])
    return [h for h in hints if h['lyricLine'] not in bad],sorted(bad)
