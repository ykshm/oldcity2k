#!/bin/bash
# Repeats the browser and native comparison of stage 2. Refer to ../stage2.md.
# Usage: run_checks.sh <output folder>. It needs the release build of sc2k_web
# and web/dist.
set -e
R=$(cd "$(dirname "$0")/../../.." && pwd)
G=$R/packs/standalone-graphics/graphics
C=$R/game/tests/fixtures/cities/generated-128.SC2
B=$R/native/target/release
O=$1
mkdir -p "$O"

"$B/render_city" "$G" "$C" "$O/city-2.rgba" 2
"$B/simulate_city" "$G" "$C" 0 4 "$O/events.sc2" --events

# name, city, days, speed
while read -r name city days speed; do
  echo "== $name: $days days, speed $speed"
  "$B/simulate_city" "$G" "$city" "$days" "$speed" "$O/$name.sc2" > "$O/$name.log"
  tail -1 "$O/$name.log"
  node "$R/docs/web-port/stage2/check_web.cjs" "$R/web/dist" simulate "$city" "$days" "$speed" "$O/$name.sc2" "$O/$name.log" < /dev/null
done << END
turtle $C 600 2
llama $C 600 3
cheetah $C 3000 4
swallow $C 3000 5
fire $O/events.sc2 1500 4
END

node "$R/docs/web-port/stage2/check_web.cjs" "$R/web/dist" page
node "$R/docs/web-port/stage1/check_web.cjs" "$R/web/dist" "$O/city-2.rgba" "$O/web-render.png" 3
