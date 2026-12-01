# Chord analyzer changes

For changes to `SongChordAnalysis.cs`, chord parsing or the audio feature extractor:

- Do not add per-song/title/artist branches or thresholds. Express changes through chord structure and measurable audio evidence.
- Run `tests/ChordPracticeChecks` and `tests/SongAnalysisChecks` across the entire recording corpus, not just the latest failing song. See `tests/fixtures/song-analysis/README.md`.
- Treat complete-timeline differences as review items. Do not regenerate baselines just to make tests pass. Report remaining unverified passages honestly; snapshots are not ground truth.
- When the local recordings are available, run `SongAnalysisChecks --audio-map ...` to test decoding and feature extraction too. Package analyzer updates with `build-update.py --analysis-report ...` from that run. If audio replay cannot be run, state that limitation.
- Do not reanalyze or overwrite users' saved timelines and PDF corrections as part of testing. Use local copies and temporary output files.
- The user has dropped the fixed percentage/perfection requirement. Aim for a useful automatic draft with manageable final manual editing. Do not block progress on a numeric score or an unavailable full-track annotation. Judge changes by audible improvement, fewer false fragments/missed changes and practical edit effort across representative songs.
- Preserve the pre-lyrics result and manual corrections. Use reliable lyric hints conservatively; retain the original result or flag uncertainty when the evidence disagrees. Avoid known regressions. `quality.py` is an optional comparison tool when an independent reference exists, not a mandatory percentage gate. Never equate model confidence or PDF order with measured accuracy.
- Brown Eyed Girl still has known opening/progression problems. Keep those visible and fix/test them without claiming perfection or resetting tests to hide errors. Full timing references are useful for measurement but are not prerequisites for an editable draft.
