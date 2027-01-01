#!/bin/bash
# Repeats the checks of the screen for a mouse. Refer to ../pc.md.
# Usage: run_checks.sh <output folder>. It needs web/dist, and takes about three minutes.
set -eo pipefail
D=$(cd "$(dirname "$0")" && pwd)
R=$(cd "$D/../../.." && pwd)
O=$(mkdir -p "$1" && cd "$1" && pwd)

node "$D/check_pc.cjs" "$R/web/dist" "$O"
