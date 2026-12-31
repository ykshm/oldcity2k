#!/bin/bash
# Repeats the checks of the values that stage 6 shows. Refer to ../stage6.md.
# Usage: run_checks.sh <output folder>. It needs the release build of sc2k_web
# and web/dist. With GODOT, the program, and UPSTREAM, a tree of the upstream
# game that was opened in Godot once, it also compares the land use with the
# scripts.
set -eo pipefail
D=$(cd "$(dirname "$0")" && pwd)
R=$(cd "$D/../../.." && pwd)
B=$R/native/target/release
CITY=$R/game/tests/fixtures/cities/generated-128.SC2
O=$(mkdir -p "$1" && cd "$1" && pwd)

(cd "$R/native" && cargo test --release --locked -p sc2k_web --test values) | grep "^test "

"$B/manage_city" values "$CITY" > "$O/values.txt"
node "$D/check_values.cjs" "$R/web/dist" "$O/page" "$O/values.txt"

if [ -n "$GODOT" ] && [ -n "$UPSTREAM" ]; then
  "$B/manage_city" prepare "$CITY" "$O/start.sc2"

  for city in "$CITY" "$O/start.sc2"; do
    "$B/manage_city" land "$city" > "$O/land.txt"
    rm -f "$O/godot.txt"
    "$GODOT" --headless --path "$UPSTREAM/game" --script "$D/godot_land.gd" -- "$city" "$O/godot.txt" > "$O/godot.log" 2>&1
    cmp "$O/land.txt" "$O/godot.txt"
    echo "as Godot: $(basename "$city") $(cat "$O/land.txt")"
  done
fi
