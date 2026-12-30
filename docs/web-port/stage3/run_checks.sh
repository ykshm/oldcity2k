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
for name in edits turns; do
  echo "== $name"
  "$B" run "$O/prepared.sc2" "$D/$name.txt" "$O/$name.sc2" > "$O/$name.log"
  node "$D/check_build.cjs" "$R/web/dist" "$O/prepared.sc2" "$D/$name.txt" "$O/$name.sc2" "$O/$name.log"
done

echo "== underground"
node "$D/check_underground.cjs" "$R/web/dist" "$O/turns.sc2" "$O"

echo "== page"
mkdir -p "$O/page"
node "$D/check_page.cjs" "$R/web/dist" "$O/page" quick
