#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
root=$(mktemp -d)
mkdir -p "$root/Songs" "$root/Import/גיטרה" "$root/Import/Bad"
printf '{"version":1,"songs":[]}' > "$root/library.json"
song="$root/Import/גיטרה"
ffmpeg -loglevel error -f lavfi -i sine=frequency=440:duration=1 "$song/song.mp3"
cp "$song/song.mp3" "$song/backing.mp3"
printf 'שלום' > "$song/lyrics.txt"
mkdir "$root/Import/Test"
ffmpeg -loglevel error -f lavfi -i 'aevalsrc=0.15*(sin(2*PI*261.63*t)+sin(2*PI*329.63*t)+sin(2*PI*392*t)):d=3' -f lavfi -i 'aevalsrc=0.15*(sin(2*PI*220*t)+sin(2*PI*261.63*t)+sin(2*PI*329.63*t)):d=3' -filter_complex '[0:a][1:a]concat=n=2:v=0:a=1' -ac 2 "$root/Import/Test/song.mp3"
printf 'First line\nSecond line\n' > "$root/Import/Test/lyrics.txt"
clang -O3 -fobjc-arc -c ../../mobile/App/SongProcessing.m -o "$root/song.o"
swiftc "$root/song.o" -framework Accelerate -framework AVFoundation -framework PDFKit folder-import.swift import-check/main.swift -o "$root/check"
cp cloud_package.py "$root/"
"$root/check" "$root"
clang -dynamiclib "$root/song.o" -framework CoreGraphics -framework Foundation -framework AVFoundation -framework PDFKit -framework Accelerate -o "$root/processor.dylib"
cd ../../mobile
../../work/dotnet10/dotnet run --project ImportChecks -- "$root"
backing=$(find "$root/cache" -name backing.m4a -print -quit)
python3 - "$root/Import/Test/song.mp3" "$backing" <<'PY'
import array, math, subprocess, sys
def measure(path):
    samples=array.array('f',subprocess.check_output(['ffmpeg','-v','error','-i',path,'-ac','1','-ar','16000','-f','f32le','-']))
    return len(samples)/16000, math.sqrt(sum(x*x for x in samples)/len(samples))
seconds,level=measure(sys.argv[1])
duration,reduced=measure(sys.argv[2])
print('Backing seconds',duration,'center change (dB)',20*math.log10(reduced/level))
assert abs(seconds-duration)<.1 and .02*level<reduced<.5*level
PY
