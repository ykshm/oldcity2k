#!/bin/bash
# Repeats the edit comparison of stage 3. Refer to ../stage3.md.
# Usage: run_checks.sh <output folder>. It needs the release build of sc2k_web
# and web/dist.
set -e
D=$(cd "$(dirname "$0")" && pwd)
R=$(cd "$D/../../.." && pwd)
B=$R/native/target/release/build_city
O=$1
mkdir -p "$O"

"$B" prepare "$R/game/tests/fixtures/cities/generated-128.SC2" "$O/prepared.sc2"
"$B" run "$O/prepared.sc2" "$D/edits.txt" "$O/edited.sc2" > "$O/edits.log"
node "$D/check_build.cjs" "$R/web/dist" "$O/prepared.sc2" "$D/edits.txt" "$O/edited.sc2" "$O/edits.log"
