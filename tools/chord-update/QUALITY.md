# Practical analyzer review

The user has removed the fixed percentage target. The aim is a useful automatic draft with manageable final manual editing. A fully annotated reference is not required to continue improving the draft.

Review representative passages across songs for correct progression, plausible change times, missed changes, false short fragments and how much manual correction is needed. Preserve the original pre-lyrics result and existing manual edits. Use reliable lyric hints conservatively; disagreement, repeated text and instrumental sections must retain the original result or remain marked for review. Do not invent precision from model confidence.

Cross-track regression checks remain required for analyzer changes. Full timeline differences should be reviewed rather than hidden by rewriting snapshots. Brown Eyed Girl's known errors remain visible; dropping the numeric target does not mean they are fixed.

## Optional measurements

When an independently reviewed reference is available, `quality.py` compares time-weighted chord accuracy and one-to-one change precision/recall within ±0.5 seconds. Its default comparison checks for regressions without a fixed minimum percentage. A stricter `--target` can be requested explicitly for an experiment. Extra false fragments lower precision and missing changes lower recall.

A reference JSON uses `verifiedTimeline` (or `changes`) with `{time,name}` entries from zero through the recording, plus `reviewComplete: true`, `verifiedThrough` and `reviewSource`. A null name denotes no chord. Never create the reference from the candidate being evaluated. Missing references produce **not measured**; they do not block practical draft review.

```bash
python3 tools/chord-update/quality.py \
  --reference /path/to/reviewed-reference.json \
  --baseline /path/to/before-lyrics.json \
  --candidate /path/to/with-lyrics.json \
  --duration 184.285 --output /tmp/song-quality.json

python3 tools/chord-update/build-update.py /path/to/outputs \
  --analysis-report /tmp/song-analysis-audio-report.json
```

`--quality-report /tmp/song-quality.json` is optional. If supplied, the packager checks its validity, version, source hashes and no-regression result. It is not a prerequisite for an editable draft. Analysis inputs cannot be overwritten by the report output.
