#!/bin/bash
# Repeats the checks of stage 5a (sounds). Refer to ../stage5.md.
# Usage: run_checks.sh <output folder> [quick]. It needs the release build of
# sc2k_web and web/dist. `quick` leaves out the frame times.
set -eo pipefail
D=$(cd "$(dirname "$0")" && pwd)
R=$(cd "$D/../../.." && pwd)
C=$R/game/tests/fixtures/cities/generated-128.SC2
B=$R/native/target/release
O=$1
mkdir -p "$O"

"$B/simulate_city" "$R/packs/standalone-graphics/graphics" "$C" 0 4 "$O/start-fire.sc2" --events > "$O/fire.log"
"$B/build_city" prepare "$C" "$O/prepared.sc2" > "$O/prepare.log"
echo "== files"
node "$D/check_files.mjs" "$R"
echo "== page"
node "$D/check_page.cjs" "$R/web/dist" "$O" "$O/prepared.sc2" "$O/start-fire.sc2" ${2:+"$2"}
