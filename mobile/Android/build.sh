#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
export DOTNET_ROOT="${DOTNET_ROOT:-$HOME/.guitarlab/dotnet}"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
export JAVA_HOME="${JAVA_HOME:-$HOME/.guitarlab/android/jdk/Contents/Home}"
export PATH="$DOTNET_ROOT:$JAVA_HOME/bin:$ANDROID_HOME/platform-tools:$PATH"
configuration=Debug
# Test on phones with the Play runtime. Debug Mono stalled during startup on the A17.
if [[ "${PhonePreview:-}" == true ]]; then configuration=Release; fi
dotnet build GuitarLab.Android.csproj -c "$configuration" -r "${1:-android-arm64}" \
    -p:EmbedAssembliesIntoApk=true -p:AndroidSdkDirectory="$ANDROID_HOME" -p:JavaSdkDirectory="$JAVA_HOME"
