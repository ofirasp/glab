# Chord analysis regression corpus

Six recordings: The Drugs Don't Work, Fake Plastic Trees, Linger, Space Oddity, Brown Eyed Girl and HaKnafe Metuka. The compressed fixtures contain normalized pitch/bass evidence and PDF chord vocabulary, **not MP3 audio**. Five have both original and separated backing evidence. They cover sixteen original/backing combinations plus five PDF-guided drafts. HaKnafe Metuka also supplies its saved bar grid and sparse lyric hints: an abbreviated printed sequence must not erase the clear C around 11.3 seconds, its return to D, or the later C around 18.7 seconds. The pre-change audio-only timelines are retained as baselines; no existing baseline was regenerated.

**Known problem:** The older audio estimate reproduces Brown Eyed Girl’s wrong opening; the new guided mode is checked against the printed G opening. The full printed progression is a useful diagnostic, but not independent timing truth. Keep these errors visible. The user now wants a useful editable draft rather than a fixed percentage or perfection; full-track annotations are optional measurement aids, not a blocker to further practical review. Never claim that forced PDF-label agreement establishes correct chord timing.

Two different checks must not be confused:

- `checkpoints` assert 24 reported chord points: the missing Em, the A/Asus4/Dsus2 phrase, and Linger's intro embellishments. Ten additional `spans` check every analysis window through The Drugs Don't Work's intro and C/B → Am passage, including Gsus4 sections where false G fragments were reported. These do not form a complete hand-transcribed reference for all four songs.
- `baselines` record the current full output. A difference is a regression-review trigger, **not proof that either transcription is correct**. Known errors elsewhere remain in the baseline. Space Oddity currently has baseline coverage only.

Run from the repository root with .NET 10:

```bash
dotnet run --project tests/SongAnalysisChecks -- --report /tmp/song-analysis-report.json
dotnet run --project tests/ChordPracticeChecks
```

The corpus checks all twelve pitch shifts and synthetic slash/triad discrimination in both candidate orders. Shared production code performs the original/backing combination; the test does not duplicate that algorithm.

To check decoding and feature extraction too, use local recordings and FFmpeg. Supply a JSON file whose keys are `drugs`, `fake-plastic`, `linger`, `oddity`, `brown`, `knafe`; each value has an `original` absolute path, and `backing` except for Oddity. Keep that machine-specific map and the recordings outside Git.

```bash
dotnet run --project tests/SongAnalysisChecks -- \
  --audio-map /path/to/local-audio-map.json --report /tmp/song-analysis-audio-report.json
python3 tools/chord-update/build-update.py /path/to/outputs \
  --analysis-report /tmp/song-analysis-audio-report.json
```

For analyzer changes, use the audio replay report and [practical review criteria](../../../tools/chord-update/QUALITY.md) when packaging. An independent numerical comparison is optional. The packager rejects failed, missing or stale reports and reports that established a new baseline. Full PDF-order similarity is only a diagnostic; it is not audio accuracy.

Do not tune against just the latest failing song. Run the full corpus and synthetic checks, inspect changes across **all** input combinations, and listen to changed passages before accepting baseline differences. Add separately confirmed points when a user reports another error. `--establish-baseline` rewrites snapshots deliberately; it must never be part of a normal check or used to make a failed check appear successful. Re-run normally afterward. No per-title or per-recording thresholds belong in the production analyzer.

These checks prevent repeatable regressions in this small corpus. They do not establish accuracy on other recordings, dense arrangements, alternate mixes or live microphone input.

The pitch-compensation/PDF-guidance revision intentionally changes earlier snapshots: The Drugs Don't Work was about 31 cents flat, and uncorrected pitch features are unsuitable as its new extraction reference. Its feature fixture is recaptured from the original and backing recordings. The change review is kept separately in the update outputs; whole-song accuracy outside the reported passages is still unverified. The full intro spans must pass before accepting the new snapshot.

The `pdf-guided` mode intentionally has no inherited snapshot: its full output is included for before/after review, while existing raw-mode snapshots remain intact. Reported combined-input passage expectations now test the new guided default; raw results are still replayed and compared separately. All twelve transpositions are checked in both paths.
