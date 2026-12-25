#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
stage=$(mktemp -d /private/tmp/glab-simulator.XXXXXX)
mkdir -p "$stage/mobile" "$stage/src/GuitarPracticeLab.Web/wwwroot"
cp src/GuitarPracticeLab.Web/{ChordDetector,TextTabDraft,SongRhythm,SongChordAnalysis}.cs "$stage/src/GuitarPracticeLab.Web/"
rsync -a --exclude bin --exclude obj mobile/App "$stage/mobile/"
python3 mobile/pack-practice.py "$stage/mobile/App/obj/practice-pack.js"
cp src/GuitarPracticeLab.Web/wwwroot/{scales.js,fretboard-notes.js,fretboard-map.js,fretboard-map.css,pi-microphone.js,guitar-neck-surface.js,tuner-neck.js,live-tuner.js,chord-shapes.js,chord-focus-neck.js,pdf-chord-alignment.js,clean-chord-bars.js} "$stage/src/GuitarPracticeLab.Web/wwwroot/"
mkdir -p "$stage/src/GuitarPracticeLab.Web/wwwroot/guitar-art"
cp src/GuitarPracticeLab.Web/wwwroot/guitar-art/{maple,rosewood,tuner}.webp "$stage/src/GuitarPracticeLab.Web/wwwroot/guitar-art/"
mkdir -p "$stage/src/GuitarPracticeLab.Web/wwwroot/guitar-backgrounds"
cp src/GuitarPracticeLab.Web/wwwroot/guitar-backgrounds/{acoustic-amber,electric-blue}.jpg "$stage/src/GuitarPracticeLab.Web/wwwroot/guitar-backgrounds/"
"${DOTNET:-dotnet}" build "$stage/mobile/App/GuitarLab.Mobile.csproj" -r iossimulator-x64
app="$stage/mobile/App/bin/Debug/net10.0-ios/iossimulator-x64/GuitarLab.Mobile.app"
test -x "$app/GuitarLab.Mobile"
codesign --verify "$app"
echo "$app"
