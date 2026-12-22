#!/bin/bash
set -eo pipefail
cd "$(dirname "$0")"
dest=${1:-../App/Resources/Raw/wwwroot/loops}
mkdir -p "$dest"
synth=$(mktemp)
trap 'rm -f "$synth"' EXIT
clang++ -std=c++17 -O3 -ffast-math -march=native porch.cpp -o "$synth"
export synth dest
seq 0 23 | xargs -P 3 -n 1 bash -ec '
key=$(($1%12))
mode=major
if (( $1>=12 )); then mode=minor; fi
names=(C Db D Eb E F Gb G Ab A Bb B)
set -o pipefail
"$synth" "$key" "$(($1/12))" | ffmpeg -nostdin -loglevel error -y -f f32le -ar 44100 -ac 2 -i pipe:0 -af "highpass=f=30,acompressor=threshold=0.27:ratio=2:attack=16:release=105:makeup=1.3,alimiter=limit=0.92:level=0:latency=1,volume=-3.6dB,afade=t=in:ss=0:ns=240,afade=t=out:ss=3527760:ns=239" -metadata title="Porch Light - ${names[key]} $mode" -metadata artist="Guitar Lab by Bina" -b:a 192k "$dest/$mode-$key.mp3"
echo "$mode $key"
' render
