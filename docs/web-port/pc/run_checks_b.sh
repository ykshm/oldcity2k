#!/bin/bash
# Repeats the checks of the windows on the screen for a mouse. Refer to ../pc.md.
# Usage: run_checks_b.sh <output folder>. It needs web/dist, and takes about two minutes.
set -eo pipefail
D=$(cd "$(dirname "$0")" && pwd)
R=$(cd "$D/../../.." && pwd)
O=$(mkdir -p "$1" && cd "$1" && pwd)

node "$D/check_windows.cjs" "$R/web/dist" "$O"
