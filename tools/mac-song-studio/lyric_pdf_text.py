"""Shared chord-row recognition for lyric text and PDF word placement."""
import re

# Recognize chord-only rows even when some qualities are absent from the Pi's
# supported sequence. Otherwise one such symbol turns its entire row into lyrics
# and drops every neighboring supported chord from occurrence matching.
CHORD = re.compile(r'^[A-G][#b]?(?:maj|min|m|M|dim|aug|sus|add|madd)?(?:2|4|5|6|7|9|11|13)?(?:maj7|add9|add11|sus2|sus4|b5|#5|b9|#9)?(?:/[A-G][#b]?)?$')

def chord_row(text):
    tokens=text.split()
    return bool(tokens) and all(CHORD.fullmatch(token) for token in tokens)

def printed_lyric_lines(text):
    lines=[];section=''
    for index,line in enumerate(text.splitlines()):
        line=line.strip()
        if not line:continue
        if line.startswith('['):section=line.strip('[]');continue
        if chord_row(line):continue
        words=re.findall(r"[A-Z]+(?:'[A-Z]+)*",line.upper().replace('’',"'"))
        if words:lines.append(dict(pdfLine=index,section=section,text=line,words=words))
    return lines
