#!/bin/bash
# Repeats the checks of the Rust half of stage 5b. Refer to ../stage5b.md.
# Usage: run_checks_b.sh <output folder>. It needs the release build of
# sc2k_web and web/dist. With GODOT, the program, and UPSTREAM, a tree of the
# upstream game that was opened in Godot once, it also compares the pictures of
# the turned city with the painter of Godot.
set -eo pipefail
D=$(cd "$(dirname "$0")" && pwd)
R=$(cd "$D/../../.." && pwd)
B=$R/native/target/release
G=$R/packs/standalone-graphics/graphics
CITY=$R/game/tests/fixtures/cities/generated-128.SC2
O=$(mkdir -p "$1" && cd "$1" && pwd)

(cd "$R/native" && cargo test --release --locked -p sc2k_web --test animation --test turning --test names) | grep "^test "

"$B/turn_city" "$CITY" "$O/start.sc2"
"$B/turn_city" "$G" "$O/start.sc2" "$D/turn.txt" "$O/end.sc2" > "$O/turn.log"
node "$D/check_turn.cjs" "$O/start.sc2" "$D/turn.txt" "$O/turn.log" "$O/end.sc2" "$CITY" | tee "$O/timing.txt"

if [ -n "$GODOT" ] && [ -n "$UPSTREAM" ]; then
  # sc2k_web changes the colors of the mark without electricity (../nopower.md), so Godot
  # reads a copy of the pack in which that sprite, and no other file, has the same colors
  rm -rf "$O/graphics"
  cp -r "$G" "$O/graphics"
  python3 "$D/../nopower/mark_art.py" "$O/graphics" 1
  (diff -rq "$G" "$O/graphics" || true) | awk '!/\/(masters\/1386|animation\/1386\/[0-7])\.png differ$/ { print; bad = 1 } END { exit bad || NR != 9 }'

  city=$CITY

  for turns in 1 2 3; do
    echo "turn 1" > "$O/turn-one.txt"
    "$B/turn_city" "$G" "$city" "$O/turn-one.txt" "$O/turned-$turns.sc2" > /dev/null
    city=$O/turned-$turns.sc2
    mkdir -p "$O/godot-$turns"
    rm -f "$O/godot-$turns"/*
    "$GODOT" --headless --path "$UPSTREAM/game" --script "$D/../stage1/godot_reference.gd" -- "$O/graphics" "$city" "$O/godot-$turns" > "$O/godot-$turns.log" 2>&1

    for view in 0 1 2; do
      "$B/render_city" "$G" "$city" "$O/turned.rgba" "$view" > /dev/null
      echo "$turns turns, view $view"
      cmp "$O/godot-$turns/city-$view.rgba" "$O/turned.rgba"
    done
  done

  echo "the pictures of the turned city are as those of Godot"
fi
