#!/bin/bash
# Repeats the checks of stage 4a. Refer to ../stage4.md.
# Usage: run_checks.sh <output folder>. It needs the release build of sc2k_web
# and web/dist.
set -eo pipefail
D=$(cd "$(dirname "$0")" && pwd)
R=$(cd "$D/../../.." && pwd)
G=$R/packs/standalone-graphics/graphics
B=$R/native/target/release
O=$1
SEED=11
DAYS=900
FIRE_DAYS=400
mkdir -p "$O"

(cd "$R/native" && cargo test --release --locked -p sc2k_web --test saves -- --include-ignored) | grep "^test "

"$B/simulate_city" "$G" "$R/game/tests/fixtures/cities/generated-128.SC2" 0 4 "$O/start-fire.sc2" --events
"$B/play_city" new "$G" $SEED $DAYS "$O/town.sc2" > "$O/town.log"
"$B/play_city" run "$O/start-fire.sc2" $FIRE_DAYS "$O/fire.sc2" > "$O/fire.log"
node "$D/check_city.cjs" "$R/web/dist" "$O" "$O/start-fire.sc2" $SEED $DAYS $FIRE_DAYS

echo "== page"
node "$D/check_page.cjs" "$R/web/dist" "$O/page" "$O/start-fire.sc2"
