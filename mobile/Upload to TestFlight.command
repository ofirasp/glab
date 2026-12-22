#!/bin/bash
set -eo pipefail
cd "$(dirname "$0")"
export PATH="/Library/Frameworks/Python.framework/Versions/Current/bin:/usr/local/bin:/opt/homebrew/bin:$PATH"
export DOTNET_ROOT="${GUITARLAB_SDK:-$HOME/.guitarlab/dotnet}"
export PATH="$DOTNET_ROOT:$PATH"
trap 'status=$?; if [ "$status" != 0 ]; then echo "Stopped. Check the messages above."; fi; if [ -t 0 ] && [ "$#" = 0 ]; then read -r -p "Press Return to close." || true; fi' EXIT
python3 -u testflight.py "$@"
