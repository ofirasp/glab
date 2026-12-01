Riff rendering and PDF draft regressions

- `fast-car-range.json`: numeric saved note events used to verify that a fixed 1–12 fret range includes simultaneous frets 2, 9 and 10 throughout the selected segment. This is a rendering fixture, not an audio-transcription accuracy baseline.
- `wanted-single-bar.bbox.xml` and `.pgm.gz`: Poppler text positions and compressed crop raster from the user-provided Wanted Dead Or Alive riff2 PDF. The ten string/fret pairs are checked against the visible crop in RiffChecks. The enlarged staff has 63-pixel string spacing, and its thick left barline must not create empty measures. Timing remains a spacing-based editable estimate.

- `wanted-two-bars-timing.json`: a read-only copy of the reported saved 28-note riff and fresh PDF timing. It reproduces the phantom opening bar and checks explicit timing refresh without changing tempo, selection, techniques or note identity.
