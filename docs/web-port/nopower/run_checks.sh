#!/bin/bash
# Repeats the checks of the mark of the buildings without electricity. Refer to ../nopower.md.
# Usage: run_checks.sh <output folder>. It needs web/dist, and takes about five minutes.
set -eo pipefail
D=$(cd "$(dirname "$0")" && pwd)
R=$(cd "$D/../../.." && pwd)
O=$(mkdir -p "$1" && cd "$1" && pwd)

(cd "$R/native" && cargo test --release --locked -p sc2k_web --test animation) | grep "^test "
node "$D/check_mark.cjs" "$R/web/dist" "$O"
