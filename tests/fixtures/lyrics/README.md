Lyric PDF row regression

`give-a-little-bit-chord-rows.json` contains only chord text events from the reported PDF and the Pi’s expected 166 supported occurrence names. It reproduces the 140/166 mismatch when an Emadd11/A token causes a complete chord row to be treated as lyric text. Unit tests add synthetic words and timings to exercise mapping; those are not recognized audio or accuracy references.
