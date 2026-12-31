#!/bin/bash
# Repeats the checks of the view switches, the signs of the neighbor cities and the
# terrain editor on the page. Refer to ../stage6.md.
# Usage: run_checks_d.sh <output folder> [part 1|2|3]. It needs the release build of
# sc2k_web and web/dist.
set -eo pipefail
D=$(cd "$(dirname "$0")" && pwd)
R=$(cd "$D/../../.." && pwd)
B=$R/native/target/release
CITY=$R/game/tests/fixtures/cities/generated-128.SC2
O=$(mkdir -p "$1" && cd "$1" && pwd)

"$B/build_city" prepare "$CITY" "$O/start.sc2" > /dev/null
"$B/simulate_city" "$R/packs/standalone-graphics/graphics" "$CITY" 0 4 "$O/fire.sc2" --events > /dev/null
node "$D/check_screens.cjs" "$R/web/dist" "$O/page" "$O/start.sc2" "$O/fire.sc2" $2
