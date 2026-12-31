#!/bin/bash
# Repeats the checks of the maps, graphs, population, industries and neighbors
# of stage 4b, and of the button of the funds. Refer to ../stage4.md.
# Usage: run_checks_d.sh <output folder> [quick]. It needs web/dist. With quick
# it does not measure the frames.
set -eo pipefail
D=$(cd "$(dirname "$0")" && pwd)
R=$(cd "$D/../../.." && pwd)
O=$(mkdir -p "$1" && cd "$1" && pwd)

node "$D/check_stats.cjs" "$R/web/dist" "$O/page" $2
