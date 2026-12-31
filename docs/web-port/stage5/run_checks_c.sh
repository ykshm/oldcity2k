#!/bin/bash
# Repeats the checks of the page of stage 5b: the turn of the map, the moving
# pictures, the signs and the names. Refer to ../stage5b.md.
# Usage: run_checks_c.sh <output folder> [measure]. It needs the release build of
# sc2k_web and web/dist. With measure it also measures the frames, about 13 minutes.
set -eo pipefail
D=$(cd "$(dirname "$0")" && pwd)
R=$(cd "$D/../../.." && pwd)
C=$R/game/tests/fixtures/cities/generated-128.SC2
B=$R/native/target/release
O=$(mkdir -p "$1" && cd "$1" && pwd)

"$B/simulate_city" "$R/packs/standalone-graphics/graphics" "$C" 0 4 "$O/start-fire.sc2" --events > "$O/fire.log"
"$B/build_city" prepare "$C" "$O/prepared.sc2" > "$O/prepare.log"
node "$D/check_screen.cjs" "$R/web/dist" "$O" "$O/prepared.sc2" "$O/start-fire.sc2"
if [ "$2" = measure ]; then node "$D/check_screen.cjs" "$R/web/dist" "$O" "$O/prepared.sc2" "$O/start-fire.sc2" measure | tee "$O/frames.txt"; fi
